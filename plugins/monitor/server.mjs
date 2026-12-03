import { channel } from 'node:diagnostics_channel';
import {
  advanceExpireDate,
  collectDueAlerts,
  evaluateMonitorState,
  formatAlertNotification,
  formatSummaryNotification,
  shouldSendDigest,
} from './core.mjs';
import { manifest, readMonitorConfig } from './settings.mjs';

export const NOTIFY_CHANNEL = 'startpage.ext-notify.send';
export { manifest };

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function reply(res, status, data) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

export async function readPayload(req, { allowEmpty = true } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    function finish(error, value) {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('aborted', onError);
      req.off('error', onError);
      if (error) reject(error);
      else resolve(value);
    }
    function onData(chunk) {
      chunks.push(Buffer.from(chunk));
    }
    function onError() {
      finish(new Error('invalid-request'));
    }
    function onEnd() {
      try {
        const content = Buffer.concat(chunks).toString('utf8');
        if (allowEmpty && !content.trim()) {
          finish(null, {});
          return;
        }
        finish(null, JSON.parse(content));
      } catch {
        finish(new Error('invalid-request'));
      }
    }
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('aborted', onError);
    req.once('error', onError);
  });
}

function createChannelNotifier(timeoutMs) {
  return {
    isAvailable() {
      return channel(NOTIFY_CHANNEL).hasSubscribers;
    },
    async send(request, signal) {
      const ch = channel(NOTIFY_CHANNEL);
      if (!ch.hasSubscribers) {
        return {
          ok: false,
          code: 'notify-unavailable',
          error: '通知插件（ext-notify）未安装、未启用，或未开启「允许其他后端插件发送」。',
        };
      }
      if (signal?.aborted) {
        return { ok: false, code: 'stopped', error: '监控插件已停止。' };
      }

      return new Promise(resolve => {
        let settled = false;
        let timer;
        const finish = result => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          resolve(result && isObject(result) ? result : { ok: false, error: '通知插件返回格式无效。' });
        };
        const onAbort = () => {
          finish({ ok: false, code: 'stopped', error: '监控插件已停止。' });
        };

        signal?.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => {
          finish({ ok: false, code: 'timeout', error: '通知插件响应超时。' });
        }, timeoutMs);

        const payload = {
          title: request.title,
          message: request.message,
          ...(request.profile ? { profile: request.profile } : {}),
        };

        try {
          ch.publish({
            request: payload,
            respond(result) {
              finish(result);
            },
          });
        } catch (error) {
          finish({
            ok: false,
            code: 'delivery-failed',
            error: error instanceof Error ? error.message : '调用通知插件失败。',
          });
        }
      });
    },
  };
}

function normalizeStorage(rawDoc) {
  const raw = isObject(rawDoc?.data) ? rawDoc.data : isObject(rawDoc) ? rawDoc : {};
  return {
    notified: isObject(raw.notified) ? { ...raw.notified } : {},
    lastDigestDate: typeof raw.lastDigestDate === 'string' ? raw.lastDigestDate : '',
    lastCheckAt: typeof raw.lastCheckAt === 'string' ? raw.lastCheckAt : null,
    lastNotifyAt: typeof raw.lastNotifyAt === 'string' ? raw.lastNotifyAt : null,
    lastNotifyResult: isObject(raw.lastNotifyResult) ? raw.lastNotifyResult : null,
  };
}

export function createMonitorBackend(dependencies = {}) {
  const now = dependencies.now ?? Date.now;
  const notifyTimeoutMs =
    typeof dependencies.notifyTimeoutMs === 'number' &&
    Number.isFinite(dependencies.notifyTimeoutMs) &&
    dependencies.notifyTimeoutMs > 0
      ? Math.round(dependencies.notifyTimeoutMs)
      : 35_000;
  const defaultNotifier = createChannelNotifier(notifyTimeoutMs);
  const sendNotification = dependencies.sendNotification ?? defaultNotifier.send;
  const isNotifyAvailable = dependencies.isNotifyAvailable ?? defaultNotifier.isAvailable;

  let cleanup;
  let updateHandler;

  return {
    manifest,
    server: {
      async mount(ctx) {
        cleanup?.();

        let currentCtx = ctx;
        let configOverride = null;
        let active = true;
        let lifecycle = new AbortController();
        let timer = null;
        let checkQueue = Promise.resolve();
        const unregister = [];

        function getSavedConfig() {
          return configOverride ?? currentCtx.config;
        }

        async function readStorage() {
          if (!currentCtx.storage || typeof currentCtx.storage.read !== 'function') {
            return normalizeStorage(null);
          }
          try {
            const doc = await currentCtx.storage.read();
            return normalizeStorage(doc);
          } catch {
            return normalizeStorage(null);
          }
        }

        async function writeStorage(data) {
          if (!currentCtx.storage || typeof currentCtx.storage.write !== 'function') return;
          try {
            await currentCtx.storage.write(data);
          } catch (error) {
            currentCtx.log?.('保存监控状态失败', error);
          }
        }

        function enqueue(task) {
          const next = checkQueue.then(task);
          checkQueue = next.catch(() => {});
          return next;
        }

        async function runCheck({ draftConfig, isDraft = false, forceAlerts = true } = {}) {
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }
          const config = readMonitorConfig(draftConfig ?? getSavedConfig());
          const nowMs = now();
          const evaluated = evaluateMonitorState(config, nowMs);
          const storage = await readStorage();
          const due = collectDueAlerts(evaluated, storage);
          const shouldPersist = !isDraft;

          let alertsSent = 0;
          let digestSent = false;
          const notifyErrors = [];
          let lastErrorCode = '';
          const nextStorage = {
            ...storage,
            lastCheckAt: new Date(nowMs).toISOString(),
          };

          if (shouldPersist && due.changed && due.alerts.length === 0) {
            nextStorage.notified = due.nextNotified;
          }

          if (forceAlerts && config.notify.enabled) {
            if (due.alerts.length > 0) {
              const notification = formatAlertNotification(due.alerts, evaluated.today.key);
              const res = await sendNotification(
                {
                  profile: config.notify.profile,
                  title: notification.title,
                  message: notification.message,
                },
                lifecycle.signal,
              );
              if (!active) {
                return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
              }
              if (res?.ok) {
                alertsSent = due.alerts.length;
                const sentAt = new Date(now()).toISOString();
                nextStorage.lastNotifyAt = sentAt;
                nextStorage.lastNotifyResult = {
                  ok: true,
                  kind: 'alert',
                  count: alertsSent,
                  profile: res.profile || config.notify.profile || undefined,
                  at: sentAt,
                };
                if (shouldPersist) {
                  nextStorage.notified = due.nextNotified;
                }
              } else {
                const detail = res?.error || '告警通知发送失败。';
                lastErrorCode = res?.code || 'delivery-failed';
                notifyErrors.push(detail);
                nextStorage.lastNotifyResult = {
                  ok: false,
                  kind: 'alert',
                  error: detail,
                  at: new Date(now()).toISOString(),
                };
              }
            }

            if (!isDraft && shouldSendDigest(config.notify, evaluated.today, nextStorage)) {
              const digest = formatSummaryNotification(evaluated);
              const res = await sendNotification(
                {
                  profile: config.notify.profile,
                  title: digest.title,
                  message: digest.message,
                },
                lifecycle.signal,
              );
              if (!active) {
                return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
              }
              if (res?.ok) {
                digestSent = true;
                const sentAt = new Date(now()).toISOString();
                nextStorage.lastDigestDate = evaluated.today.key;
                nextStorage.lastNotifyAt = sentAt;
                nextStorage.lastNotifyResult = {
                  ok: true,
                  kind: 'digest',
                  profile: res.profile || config.notify.profile || undefined,
                  at: sentAt,
                };
              } else {
                const detail = res?.error || '汇总简报发送失败。';
                lastErrorCode = lastErrorCode || res?.code || 'delivery-failed';
                notifyErrors.push(detail);
                nextStorage.lastNotifyResult = {
                  ok: false,
                  kind: 'digest',
                  error: detail,
                  at: new Date(now()).toISOString(),
                };
              }
            }
          }

          if (shouldPersist) {
            await writeStorage(nextStorage);
          }

          if (notifyErrors.length > 0) {
            const errorMsg = notifyErrors.join('；');
            return {
              ok: false,
              code: lastErrorCode || 'delivery-failed',
              tone: lastErrorCode === 'notify-unavailable' ? 'warn' : 'error',
              error: errorMsg,
              message: `巡检完成（共 ${evaluated.counts.enabled} 项启用，${due.alerts.length} 项触发告警），但通知发送失败：${errorMsg}`,
              alertsPending: due.alerts.length,
              alertsSent,
              digestSent,
              counts: evaluated.counts,
            };
          }

          let message;
          let tone = 'success';
          if (!config.notify.enabled) {
            tone = 'info';
            message = `巡检完成：共 ${evaluated.counts.enabled} 项启用，${evaluated.counts.urgent} 项需关注（后台通知当前已关闭）。`;
          } else if (alertsSent > 0 && digestSent) {
            message = `巡检完成：已发送 ${alertsSent} 项到期告警与今日汇总简报。`;
          } else if (alertsSent > 0) {
            message = `巡检完成：已发送 ${alertsSent} 项到期告警${isDraft ? '（草稿预览未写入去重记录）' : ''}。`;
          } else if (digestSent) {
            message = '巡检完成：无新增阈值告警，已发送定时汇总简报。';
          } else if (due.alerts.length === 0) {
            tone = 'info';
            message = `巡检完成：共 ${evaluated.counts.enabled} 项启用，暂无需要新推送的告警。`;
          } else {
            tone = 'info';
            message = '巡检完成。';
          }

          return {
            ok: true,
            tone,
            message,
            alertsPending: due.alerts.length,
            alertsSent,
            digestSent,
            counts: evaluated.counts,
          };
        }

        async function runTestSummary(payload) {
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }
          if (payload !== undefined && !isObject(payload)) {
            return { ok: false, code: 'invalid-request', tone: 'error', error: '请求参数无效。', message: '请求参数无效。' };
          }
          const draftConfig = isObject(payload?.draft) ? payload.draft : undefined;
          const config = readMonitorConfig(draftConfig ?? getSavedConfig());
          const evaluated = evaluateMonitorState(config, now());
          const summary = formatSummaryNotification(evaluated);
          const res = await sendNotification(
            {
              profile: config.notify.profile,
              title: summary.title,
              message: summary.message,
            },
            lifecycle.signal,
          );
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }
          if (res?.ok) {
            return {
              ok: true,
              tone: 'success',
              message: `监控汇总已发送${res.profile ? `到「${res.profile}」` : ''}（共 ${evaluated.counts.enabled} 项启用）。`,
            };
          }
          const detail = res?.error || '监控汇总发送失败。';
          return {
            ok: false,
            code: res?.code || 'delivery-failed',
            tone: res?.code === 'notify-unavailable' ? 'warn' : 'error',
            error: detail,
            message: detail,
          };
        }

        function resolveDraftFlag(payload) {
          if (!isObject(payload?.draft)) return { draftConfig: undefined, isDraft: false };
          const savedNorm = JSON.stringify(readMonitorConfig(getSavedConfig()));
          const draftNorm = JSON.stringify(readMonitorConfig(payload.draft));
          return {
            draftConfig: payload.draft,
            isDraft: savedNorm !== draftNorm,
          };
        }

        async function handleCheckRequest(payload) {
          if (payload !== undefined && !isObject(payload)) {
            return { ok: false, code: 'invalid-request', tone: 'error', error: '请求参数无效。', message: '请求参数无效。' };
          }
          const { draftConfig, isDraft } = resolveDraftFlag(payload);
          return enqueue(() => runCheck({ draftConfig, isDraft, forceAlerts: true }));
        }

        async function handleRenew(payload) {
          if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          if (!isObject(payload) || typeof payload.id !== 'string' || !payload.id.trim()) {
            return { status: 400, body: { ok: false, error: '缺少监控项 ID。' } };
          }
          const targetId = payload.id.trim();
          const saved = getSavedConfig();
          const rawItems = isObject(saved?.items) ? saved.items : {};
          const rawList = Array.isArray(rawItems.list) ? rawItems.list : [];
          const index = rawList.findIndex((item, idx) => {
            if (!isObject(item)) return false;
            const itemId = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `item-${idx + 1}`;
            return itemId === targetId;
          });
          if (index < 0) {
            return { status: 404, body: { ok: false, error: '未找到对应的监控项。' } };
          }

          const currentItem = rawList[index];
          const previousExpireDate = typeof currentItem.expireDate === 'string' ? currentItem.expireDate.trim() : '';
          const nextExpireDate = advanceExpireDate(previousExpireDate, currentItem.cycle);
          if (!nextExpireDate) {
            return {
              status: 400,
              body: { ok: false, error: '该监控项为一次性或到期日期格式无效，无法自动顺延。' },
            };
          }

          const nextList = rawList.map((item, idx) =>
            idx === index ? { ...item, expireDate: nextExpireDate } : item,
          );
          const nextItems = { ...rawItems, list: nextList };
          const nextFull = { ...saved, items: nextItems };
          configOverride = nextFull;
          await currentCtx.setConfig({ items: nextItems });

          const storage = await readStorage();
          if (Object.hasOwn(storage.notified, targetId)) {
            delete storage.notified[targetId];
            await writeStorage(storage);
          }

          const nextFullConfig = readMonitorConfig(nextFull);
          const evaluated = evaluateMonitorState(nextFullConfig, now());
          return {
            status: 200,
            body: {
              ok: true,
              id: targetId,
              previousExpireDate,
              expireDate: nextExpireDate,
              message: `已顺延「${currentItem.name || targetId}」至 ${nextExpireDate}`,
              summary: evaluated,
            },
          };
        }

        function scheduleTimer() {
          if (timer) {
            clearInterval(timer);
            timer = null;
          }
          if (!active) return;
          const config = readMonitorConfig(getSavedConfig());
          if (!config.notify.enabled) return;
          const intervalMs = config.notify.checkIntervalMinutes * 60_000;
          timer = setInterval(() => {
            if (!active) return;
            void enqueue(() => runCheck({ forceAlerts: true }));
          }, intervalMs);
          timer.unref?.();
        }

        function statusCodeForAction(result) {
          if (result.ok) return 200;
          if (result.code === 'invalid-request') return 400;
          if (result.code === 'notify-unavailable' || result.code === 'stopped') return 503;
          if (result.code === 'timeout') return 504;
          return 502;
        }

        unregister.push(
          ctx.route('GET', 'summary', async (_req, res) => {
            if (!active) {
              reply(res, 503, { ok: false, error: '监控插件已停止。' });
              return;
            }
            const config = readMonitorConfig(getSavedConfig());
            const evaluated = evaluateMonitorState(config, now());
            const storage = await readStorage();
            reply(res, 200, {
              ok: true,
              ...evaluated,
              display: config.display,
              notify: {
                enabled: config.notify.enabled,
                profile: config.notify.profile,
                extNotifyAvailable: Boolean(isNotifyAvailable()),
                lastCheckAt: storage.lastCheckAt,
                lastNotifyAt: storage.lastNotifyAt,
                lastNotifyResult: storage.lastNotifyResult,
              },
            });
          }),
        );

        unregister.push(
          ctx.route('POST', 'check', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: true });
            } catch {
              reply(res, 400, { ok: false, tone: 'error', error: '请求参数无效。', message: '请求参数无效。' });
              return;
            }
            const result = await handleCheckRequest(payload);
            reply(res, statusCodeForAction(result), result);
          }),
        );

        unregister.push(
          ctx.route('POST', 'test-summary', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: true });
            } catch {
              reply(res, 400, { ok: false, tone: 'error', error: '请求参数无效。', message: '请求参数无效。' });
              return;
            }
            const result = await runTestSummary(payload);
            reply(res, statusCodeForAction(result), result);
          }),
        );

        unregister.push(
          ctx.route('POST', 'renew', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleRenew(payload));
            reply(res, outcome.status, outcome.body);
          }),
        );

        if (typeof ctx.action === 'function') {
          unregister.push(ctx.action('check-now', invocation => handleCheckRequest(invocation)));
          unregister.push(ctx.action('send-summary', invocation => runTestSummary(invocation)));
        }

        // Mount-time check & schedule
        scheduleTimer();
        if (readMonitorConfig(getSavedConfig()).notify.enabled && dependencies.autoCheckOnMount !== false) {
          void enqueue(() => runCheck({ forceAlerts: true }));
        }

        let cleaned = false;
        cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          active = false;
          if (timer) {
            clearInterval(timer);
            timer = null;
          }
          lifecycle.abort();
          for (const off of unregister) off();
          unregister.length = 0;
        };
        ctx.onCleanup(cleanup);

        updateHandler = nextCtx => {
          if (!active) return;
          currentCtx = nextCtx;
          configOverride = null;
          scheduleTimer();
          if (readMonitorConfig(getSavedConfig()).notify.enabled && dependencies.autoCheckOnMount !== false) {
            void enqueue(() => runCheck({ forceAlerts: true }));
          }
        };
      },
      async update(ctx) {
        updateHandler?.(ctx);
      },
      unmount() {
        updateHandler = undefined;
        cleanup?.();
        cleanup = undefined;
      },
    },
  };
}

export default createMonitorBackend();
