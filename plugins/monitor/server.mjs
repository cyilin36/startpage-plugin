import { randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import {
  NOTIFY_PRESET_LABELS,
  advanceExpireDate,
  collectDueAlerts,
  evaluateMonitorState,
  formatAlertNotification,
  formatSummaryNotification,
  normalizeMonitorItem,
  normalizeStoredItem,
  shouldSendDigest,
} from './core.mjs';
import { manifest, readLegacyItems, readMonitorConfig } from './settings.mjs';

export const NOTIFY_CHANNEL = 'startpage.ext-notify.send';
export const NOTIFY_STATUS_CHANNEL = 'startpage.ext-notify.status';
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

function normalizeChannelStatusPayload(rawStatus, availableFallback) {
  const available =
    typeof rawStatus?.available === 'boolean' ? rawStatus.available : Boolean(availableFallback);
  const raw = isObject(rawStatus) ? rawStatus : null;
  const defaultProfile = typeof raw?.defaultProfile === 'string' ? raw.defaultProfile.trim() : '';
  const rawProfiles = Array.isArray(raw?.profiles) ? raw.profiles : [];
  const profiles = [];
  const seen = new Set();
  for (const entry of rawProfiles) {
    if (!isObject(entry) || typeof entry.id !== 'string') continue;
    const id = entry.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const preset = typeof entry.preset === 'string' ? entry.preset.trim() : '';
    const label = typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : id;
    profiles.push({
      id,
      label,
      preset,
      presetLabel: NOTIFY_PRESET_LABELS[preset] || preset || '自定义渠道',
      isExtDefault: Boolean(defaultProfile && id === defaultProfile),
      available: entry.available !== false,
    });
  }
  const readable = typeof raw?.readable === 'boolean' ? raw.readable : Boolean(raw && raw.ok === true);
  return {
    available,
    readable,
    configured: profiles.length > 0,
    defaultProfile,
    profiles,
  };
}

function createChannelNotifier(timeoutMs) {
  return {
    isAvailable() {
      return channel(NOTIFY_CHANNEL).hasSubscribers;
    },
    getStatus() {
      const available = channel(NOTIFY_CHANNEL).hasSubscribers;
      const statusCh = channel(NOTIFY_STATUS_CHANNEL);
      if (!available || !statusCh.hasSubscribers) {
        return {
          available,
          readable: false,
          configured: false,
          defaultProfile: '',
          profiles: [],
        };
      }
      let captured = null;
      try {
        statusCh.publish({
          respond(payload) {
            if (isObject(payload)) {
              captured = payload;
            }
          },
        });
      } catch {
        captured = null;
      }
      return normalizeChannelStatusPayload(captured, available);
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
  const items = Array.isArray(raw.items)
    ? raw.items.filter(isObject).map((it, idx) => normalizeStoredItem(it, `item-${idx + 1}`))
    : [];
  return {
    itemsInitialized: raw.itemsInitialized === true,
    items,
    defaultNotifyProfile: typeof raw.defaultNotifyProfile === 'string' ? raw.defaultNotifyProfile.trim() : '',
    defaultNotifyProfileInitialized: raw.defaultNotifyProfileInitialized === true,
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
  const getNotifyStatus = dependencies.getNotifyStatus;

  function readNotifyChannelInfo() {
    if (typeof getNotifyStatus === 'function') {
      try {
        return normalizeChannelStatusPayload(getNotifyStatus(), isNotifyAvailable());
      } catch {
        return normalizeChannelStatusPayload(null, isNotifyAvailable());
      }
    }
    if (typeof dependencies.isNotifyAvailable === 'function') {
      const available = Boolean(isNotifyAvailable());
      if (!available) {
        return normalizeChannelStatusPayload(null, false);
      }
      const live = defaultNotifier.getStatus();
      return live.readable
        ? { ...live, available: true }
        : normalizeChannelStatusPayload(null, true);
    }
    return defaultNotifier.getStatus();
  }

  let cleanup;
  let updateHandler;

  return {
    manifest,
    server: {
      async mount(ctx) {
        cleanup?.();

        let currentCtx = ctx;
        let active = true;
        let lifecycle = new AbortController();
        let timer = null;
        let checkQueue = Promise.resolve();
        const unregister = [];

        function getSavedConfig() {
          return currentCtx.config;
        }

        async function writeStorage(data) {
          if (!currentCtx.storage || typeof currentCtx.storage.write !== 'function') return;
          try {
            await currentCtx.storage.write(data);
          } catch (error) {
            currentCtx.log?.('保存监控状态失败', error);
          }
        }

        async function writeStorageOrThrow(data) {
          if (!currentCtx.storage || typeof currentCtx.storage.write !== 'function') {
            const err = new Error('当前环境未提供持久化存储服务。');
            err.code = 'storage-unavailable';
            throw err;
          }
          await currentCtx.storage.write(data);
        }

        async function readStorage({ migrateLegacy = true } = {}) {
          let storage;
          if (!currentCtx.storage || typeof currentCtx.storage.read !== 'function') {
            storage = normalizeStorage(null);
          } else {
            try {
              const doc = await currentCtx.storage.read();
              storage = normalizeStorage(doc);
            } catch {
              storage = normalizeStorage(null);
            }
          }

          let shouldPersistMigration = false;
          if (!storage.itemsInitialized && migrateLegacy) {
            const legacy = readLegacyItems(getSavedConfig());
            if (legacy.length > 0) {
              storage.items = legacy.map((it, idx) => normalizeStoredItem(it, `item-${idx + 1}`));
              storage.itemsInitialized = true;
              shouldPersistMigration = true;
            }
          }
          if (!storage.defaultNotifyProfileInitialized && migrateLegacy) {
            const legacyProfile = readMonitorConfig(getSavedConfig()).notify.profile;
            if (legacyProfile) {
              storage.defaultNotifyProfile = legacyProfile;
              storage.defaultNotifyProfileInitialized = true;
              shouldPersistMigration = true;
            }
          }
          if (shouldPersistMigration) {
            await writeStorage(storage);
          }

          return storage;
        }

        function resolveDefaultProfile(config, storage) {
          if (storage.defaultNotifyProfileInitialized) {
            return storage.defaultNotifyProfile;
          }
          return storage.defaultNotifyProfile || config.notify.profile || '';
        }

        function enqueue(task) {
          const next = checkQueue.then(task);
          checkQueue = next.catch(() => {});
          return next;
        }

        function buildSummaryPayload(config, evaluated, storage) {
          const channelInfo = readNotifyChannelInfo();
          const defaultProfile = resolveDefaultProfile(config, storage);
          return {
            ok: true,
            ...evaluated,
            display: config.display,
            notify: {
              enabled: config.notify.enabled,
              defaultProfile,
              profile: defaultProfile,
              defaultRemindDays: config.notify.defaultRemindDays,
              checkIntervalMinutes: config.notify.checkIntervalMinutes,
              digestMode: config.notify.digestMode,
              digestHour: config.notify.digestHour,
              extNotifyAvailable: channelInfo.available,
              extNotifyChannelsReadable: channelInfo.readable,
              extNotifyConfigured: channelInfo.configured,
              extNotifyDefaultProfile: channelInfo.defaultProfile,
              channels: channelInfo.profiles,
              lastCheckAt: storage.lastCheckAt,
              lastNotifyAt: storage.lastNotifyAt,
              lastNotifyResult: storage.lastNotifyResult,
            },
          };
        }

        function storageErrorResponse(error) {
          if (error && error.code === 'storage-unavailable') {
            return { status: 503, body: { ok: false, error: error.message || '持久化存储不可用。' } };
          }
          return {
            status: 500,
            body: { ok: false, error: error instanceof Error ? error.message : '保存监控数据失败。' },
          };
        }

        async function runCheck({ draftConfig, isDraft = false, forceAlerts = true } = {}) {
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }
          const config = readMonitorConfig(draftConfig ?? getSavedConfig());
          const nowMs = now();
          const storage = await readStorage();
          const evaluated = evaluateMonitorState(config, nowMs, storage.items);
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
            const channelInfo = readNotifyChannelInfo();
            const effectiveDefault = resolveDefaultProfile(config, storage);
            const extDefault = channelInfo.defaultProfile || '';

            if (due.alerts.length > 0) {
              const groups = new Map();
              for (const alert of due.alerts) {
                const explicit = Array.isArray(alert.item.notifyProfiles)
                  ? alert.item.notifyProfiles.map(p => (typeof p === 'string' ? p.trim() : '')).filter(Boolean)
                  : [];
                const rawTargets = explicit.length > 0 ? explicit : [effectiveDefault || extDefault || ''];
                const itemTargets = new Set();
                for (const rawTarget of rawTargets) {
                  const normalizedTarget = rawTarget || extDefault || '';
                  if (itemTargets.has(normalizedTarget)) continue;
                  itemTargets.add(normalizedTarget);
                  if (!groups.has(normalizedTarget)) {
                    groups.set(normalizedTarget, []);
                  }
                  groups.get(normalizedTarget).push(alert);
                }
              }

              const failedItemIds = new Set();
              const succeededChannels = new Set();
              let anySuccess = false;

              for (const [targetProfile, groupAlerts] of groups.entries()) {
                const notification = formatAlertNotification(groupAlerts, evaluated.today.key);
                const res = await sendNotification(
                  {
                    ...(targetProfile ? { profile: targetProfile } : {}),
                    title: notification.title,
                    message: notification.message,
                  },
                  lifecycle.signal,
                );
                if (!active) {
                  return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
                }
                if (res?.ok) {
                  anySuccess = true;
                  const resolved = res.profile || targetProfile || effectiveDefault || extDefault || '';
                  if (resolved) succeededChannels.add(resolved);
                } else {
                  const detail = res?.error || '告警通知发送失败。';
                  lastErrorCode = lastErrorCode || res?.code || 'delivery-failed';
                  notifyErrors.push(targetProfile ? `渠道「${targetProfile}」：${detail}` : detail);
                  for (const { item } of groupAlerts) {
                    failedItemIds.add(item.id);
                  }
                }
              }

              alertsSent = anySuccess
                ? due.alerts.filter(({ item }) => !failedItemIds.has(item.id)).length
                : 0;
              const profilesList = [...succeededChannels];
              if (anySuccess) {
                const sentAt = new Date(now()).toISOString();
                nextStorage.lastNotifyAt = sentAt;
                nextStorage.lastNotifyResult = {
                  ok: notifyErrors.length === 0,
                  kind: 'alert',
                  count: alertsSent,
                  profile: profilesList[profilesList.length - 1] || undefined,
                  ...(profilesList.length > 0 ? { profiles: profilesList } : {}),
                  ...(notifyErrors.length > 0 ? { error: notifyErrors.join('；') } : {}),
                  at: sentAt,
                };
              } else if (notifyErrors.length > 0) {
                nextStorage.lastNotifyResult = {
                  ok: false,
                  kind: 'alert',
                  error: notifyErrors.join('；'),
                  at: new Date(now()).toISOString(),
                };
              }

              if (shouldPersist && (anySuccess || due.changed)) {
                const persistedNotified = { ...due.nextNotified };
                for (const failedId of failedItemIds) {
                  if (Object.hasOwn(storage.notified, failedId)) {
                    persistedNotified[failedId] = storage.notified[failedId];
                  } else {
                    delete persistedNotified[failedId];
                  }
                }
                nextStorage.notified = persistedNotified;
              }
            }

            if (!isDraft && shouldSendDigest(config.notify, evaluated.today, nextStorage)) {
              const digest = formatSummaryNotification(evaluated);
              const digestTarget = effectiveDefault || extDefault || '';
              const res = await sendNotification(
                {
                  ...(digestTarget ? { profile: digestTarget } : {}),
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
                  profile: res.profile || digestTarget || undefined,
                  at: sentAt,
                };
              } else {
                const detail = res?.error || '汇总简报发送失败。';
                lastErrorCode = lastErrorCode || res?.code || 'delivery-failed';
                notifyErrors.push(digestTarget ? `汇总渠道「${digestTarget}」：${detail}` : detail);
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
          const storage = await readStorage();
          const evaluated = evaluateMonitorState(config, now(), storage.items);
          const summary = formatSummaryNotification(evaluated);
          const requestedProfile = typeof payload?.profile === 'string' ? payload.profile.trim() : '';
          const targetProfile = requestedProfile || resolveDefaultProfile(config, storage) || '';
          const res = await sendNotification(
            {
              ...(targetProfile ? { profile: targetProfile } : {}),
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

        async function handleSaveItem(payload) {
          if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          if (!isObject(payload)) {
            return { status: 400, body: { ok: false, error: '请求参数无效。' } };
          }

          const storage = await readStorage();
          const targetId = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim() : '';
          const timestamp = new Date(now()).toISOString();
          let savedItem;

          if (targetId) {
            const index = storage.items.findIndex(item => item.id === targetId);
            if (index < 0) {
              return { status: 404, body: { ok: false, error: '未找到对应的监控项。' } };
            }
            const existing = storage.items[index];
            const norm = normalizeMonitorItem(payload, { existingId: targetId });
            if (!norm.ok) {
              return { status: 400, body: { ok: false, error: norm.error } };
            }
            savedItem = {
              ...norm.item,
              createdAt: existing.createdAt || timestamp,
              updatedAt: timestamp,
            };
            storage.items = storage.items.map((item, idx) => (idx === index ? savedItem : item));
            if (existing.expireDate !== savedItem.expireDate && Object.hasOwn(storage.notified, targetId)) {
              delete storage.notified[targetId];
            }
          } else {
            const existingIds = new Set(storage.items.map(item => item.id));
            const generateId = () => {
              let id = `mon-${randomUUID().slice(0, 8)}`;
              while (existingIds.has(id)) {
                id = `mon-${randomUUID().slice(0, 8)}`;
              }
              return id;
            };
            const norm = normalizeMonitorItem(payload, { generateId });
            if (!norm.ok) {
              return { status: 400, body: { ok: false, error: norm.error } };
            }
            savedItem = {
              ...norm.item,
              createdAt: timestamp,
              updatedAt: timestamp,
            };
            storage.items = [...storage.items, savedItem];
          }

          storage.itemsInitialized = true;
          try {
            await writeStorageOrThrow(storage);
          } catch (error) {
            return storageErrorResponse(error);
          }

          const config = readMonitorConfig(getSavedConfig());
          const evaluated = evaluateMonitorState(config, now(), storage.items);
          const evaluatedItem = evaluated.items.find(item => item.id === savedItem.id) || null;
          return {
            status: 200,
            body: {
              ok: true,
              item: evaluatedItem,
              message: targetId ? `已保存「${savedItem.name}」` : `已添加「${savedItem.name}」`,
              summary: buildSummaryPayload(config, evaluated, storage),
            },
          };
        }

        async function handleDeleteItem(payload) {
          if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          if (!isObject(payload) || typeof payload.id !== 'string' || !payload.id.trim()) {
            return { status: 400, body: { ok: false, error: '缺少监控项 ID。' } };
          }
          const targetId = payload.id.trim();
          const storage = await readStorage();
          const index = storage.items.findIndex(item => item.id === targetId);
          if (index < 0) {
            return { status: 404, body: { ok: false, error: '未找到对应的监控项。' } };
          }
          const removed = storage.items[index];
          storage.items = storage.items.filter((_, idx) => idx !== index);
          if (Object.hasOwn(storage.notified, targetId)) {
            delete storage.notified[targetId];
          }
          storage.itemsInitialized = true;

          try {
            await writeStorageOrThrow(storage);
          } catch (error) {
            return storageErrorResponse(error);
          }

          const config = readMonitorConfig(getSavedConfig());
          const evaluated = evaluateMonitorState(config, now(), storage.items);
          return {
            status: 200,
            body: {
              ok: true,
              id: targetId,
              message: `已删除「${removed.name || targetId}」`,
              summary: buildSummaryPayload(config, evaluated, storage),
            },
          };
        }

        async function handleToggleItem(payload) {
          if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          if (
            !isObject(payload) ||
            typeof payload.id !== 'string' ||
            !payload.id.trim() ||
            typeof payload.enabled !== 'boolean'
          ) {
            return { status: 400, body: { ok: false, error: '请求参数无效。' } };
          }
          const targetId = payload.id.trim();
          const storage = await readStorage();
          const index = storage.items.findIndex(item => item.id === targetId);
          if (index < 0) {
            return { status: 404, body: { ok: false, error: '未找到对应的监控项。' } };
          }
          const currentItem = storage.items[index];
          const updatedItem = {
            ...currentItem,
            enabled: payload.enabled,
            updatedAt: new Date(now()).toISOString(),
          };
          storage.items = storage.items.map((item, idx) => (idx === index ? updatedItem : item));
          storage.itemsInitialized = true;

          try {
            await writeStorageOrThrow(storage);
          } catch (error) {
            return storageErrorResponse(error);
          }

          const config = readMonitorConfig(getSavedConfig());
          const evaluated = evaluateMonitorState(config, now(), storage.items);
          return {
            status: 200,
            body: {
              ok: true,
              id: targetId,
              enabled: payload.enabled,
              message: `已${payload.enabled ? '启用' : '停用'}「${updatedItem.name || targetId}」`,
              summary: buildSummaryPayload(config, evaluated, storage),
            },
          };
        }

        async function handleRenew(payload) {
          if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          if (!isObject(payload) || typeof payload.id !== 'string' || !payload.id.trim()) {
            return { status: 400, body: { ok: false, error: '缺少监控项 ID。' } };
          }
          const targetId = payload.id.trim();
          const storage = await readStorage();
          const index = storage.items.findIndex(item => item.id === targetId);
          if (index < 0) {
            return { status: 404, body: { ok: false, error: '未找到对应的监控项。' } };
          }

          const currentItem = storage.items[index];
          const previousExpireDate = typeof currentItem.expireDate === 'string' ? currentItem.expireDate.trim() : '';
          const nextExpireDate = advanceExpireDate(previousExpireDate, currentItem.cycle);
          if (!nextExpireDate) {
            return {
              status: 400,
              body: { ok: false, error: '该监控项为一次性或到期日期格式无效，无法自动顺延。' },
            };
          }

          const updatedItem = {
            ...currentItem,
            expireDate: nextExpireDate,
            updatedAt: new Date(now()).toISOString(),
          };
          storage.items = storage.items.map((item, idx) => (idx === index ? updatedItem : item));
          storage.itemsInitialized = true;
          if (Object.hasOwn(storage.notified, targetId)) {
            delete storage.notified[targetId];
          }

          try {
            await writeStorageOrThrow(storage);
          } catch (error) {
            return storageErrorResponse(error);
          }

          const config = readMonitorConfig(getSavedConfig());
          const evaluated = evaluateMonitorState(config, now(), storage.items);
          return {
            status: 200,
            body: {
              ok: true,
              id: targetId,
              previousExpireDate,
              expireDate: nextExpireDate,
              message: `已顺延「${currentItem.name || targetId}」至 ${nextExpireDate}`,
              summary: buildSummaryPayload(config, evaluated, storage),
            },
          };
        }

        async function handleSetDefaultNotifyProfile(payload) {
          if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          if (!isObject(payload) || (payload.profile !== undefined && payload.profile !== null && typeof payload.profile !== 'string')) {
            return { status: 400, body: { ok: false, error: '通知渠道参数无效。' } };
          }
          const profile = typeof payload.profile === 'string' ? payload.profile.trim() : '';
          if (profile.length > 120) {
            return { status: 400, body: { ok: false, error: '通知渠道名称不能超过 120 个字符。' } };
          }
          const storage = await readStorage();
          storage.defaultNotifyProfile = profile;
          storage.defaultNotifyProfileInitialized = true;
          try {
            await writeStorageOrThrow(storage);
          } catch (error) {
            return storageErrorResponse(error);
          }
          const config = readMonitorConfig(getSavedConfig());
          const evaluated = evaluateMonitorState(config, now(), storage.items);
          return {
            status: 200,
            body: {
              ok: true,
              defaultProfile: profile,
              message: profile ? `已将默认通知渠道设为「${profile}」` : '已设为跟随通知插件默认渠道',
              summary: buildSummaryPayload(config, evaluated, storage),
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
            const storage = await enqueue(() => readStorage());
            const evaluated = evaluateMonitorState(config, now(), storage.items);
            reply(res, 200, buildSummaryPayload(config, evaluated, storage));
          }),
        );

        unregister.push(
          ctx.route('GET', 'notify/channels', async (_req, res) => {
            if (!active) {
              reply(res, 503, { ok: false, error: '监控插件已停止。' });
              return;
            }
            const config = readMonitorConfig(getSavedConfig());
            const storage = await enqueue(() => readStorage());
            const channelInfo = readNotifyChannelInfo();
            reply(res, 200, {
              ok: true,
              ...channelInfo,
              defaultProfile: resolveDefaultProfile(config, storage),
            });
          }),
        );

        unregister.push(
          ctx.route('POST', 'notify/default-profile', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleSetDefaultNotifyProfile(payload));
            reply(res, outcome.status, outcome.body);
          }),
        );

        unregister.push(
          ctx.route('POST', 'items/save', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleSaveItem(payload));
            reply(res, outcome.status, outcome.body);
          }),
        );

        unregister.push(
          ctx.route('POST', 'items/delete', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleDeleteItem(payload));
            reply(res, outcome.status, outcome.body);
          }),
        );

        unregister.push(
          ctx.route('POST', 'items/toggle', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleToggleItem(payload));
            reply(res, outcome.status, outcome.body);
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

        // Mount-time migration, check & schedule
        scheduleTimer();
        void enqueue(() => readStorage({ migrateLegacy: true }));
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
