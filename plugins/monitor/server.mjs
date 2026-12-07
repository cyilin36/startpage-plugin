import { randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import {
  AI_QUOTA_WINDOW_LABELS,
  AI_QUOTA_WINDOW_ORDER,
  fetchAiAccountInfo,
  getAiProviderSpec,
} from './ai.mjs';
import {
  NOTIFY_PRESET_LABELS,
  advanceExpireDate,
  collectDueAlerts,
  evaluateMonitorState,
  formatAlertNotification,
  formatBytes,
  formatCurrencyAmount,
  formatResetCountdown,
  formatSummaryNotification,
  normalizeAiSnapshot,
  normalizeMonitorItem,
  normalizeStoredItem,
  normalizeSubscriptionSnapshot,
  shouldSendDigest,
} from './core.mjs';
import { manifest, readLegacyItems, readMonitorConfig } from './settings.mjs';
import { DEFAULT_SUBSCRIPTION_USER_AGENT, fetchSubscriptionInfo } from './subscription.mjs';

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

function applySubscriptionFetchResult(item, fetchResult, nowIso, notifiedMap) {
  const prevSnap = normalizeSubscriptionSnapshot(item.subscription);
  if (fetchResult?.ok && isObject(fetchResult.data)) {
    const d = fetchResult.data;
    const nextSnap = normalizeSubscriptionSnapshot({
      upload: d.upload ?? null,
      download: d.download ?? null,
      used: d.used ?? null,
      total: d.total ?? null,
      remaining: d.remaining ?? null,
      expireTimestamp: d.expireTimestamp ?? null,
      neverExpires: d.neverExpires === true || d.expireTimestamp === 0,
      profileWebPageUrl: d.profileWebPageUrl || prevSnap?.profileWebPageUrl || '',
      profileTitle: d.profileTitle || prevSnap?.profileTitle || '',
      updateIntervalHours: d.updateIntervalHours ?? prevSnap?.updateIntervalHours ?? null,
      source: d.source || prevSnap?.source || '',
      lastSyncAt: nowIso,
      lastSyncOk: true,
      lastSyncError: '',
      consecutiveFailures: 0,
    });

    const nextItem = {
      ...item,
      subscription: nextSnap,
      updatedAt: nowIso,
    };

    if (typeof d.expireDate === 'string' && d.expireDate) {
      if (d.expireDate !== item.expireDate && isObject(notifiedMap?.[item.id])) {
        notifiedMap[item.id] = {
          ...notifiedMap[item.id],
          expireDate: d.expireDate,
          thresholds: [],
        };
      }
      nextItem.expireDate = d.expireDate;
    } else if (d.expireTimestamp === 0 || d.neverExpires === true) {
      nextItem.expireDate = '';
    }

    if (!nextItem.renewUrl && d.profileWebPageUrl) {
      nextItem.renewUrl = d.profileWebPageUrl;
    }

    if (isObject(notifiedMap?.[item.id])) {
      notifiedMap[item.id] = {
        ...notifiedMap[item.id],
        syncFailureAlerted: false,
      };
    }

    return nextItem;
  }

  const nextFailures = (prevSnap?.consecutiveFailures || 0) + 1;
  const errMsg = typeof fetchResult?.error === 'string' && fetchResult.error.trim()
    ? fetchResult.error.trim().slice(0, 300)
    : '订阅同步失败';
  const nextSnap = normalizeSubscriptionSnapshot({
    ...(prevSnap || {}),
    lastSyncAt: nowIso,
    lastSyncOk: false,
    lastSyncError: errMsg,
    consecutiveFailures: nextFailures,
  });

  return {
    ...item,
    subscription: nextSnap,
    updatedAt: nowIso,
  };
}

function buildParsedPreview(data) {
  const used = data.used ?? null;
  const total = data.total ?? null;
  const remaining = data.remaining ?? null;
  let usedPercent = null;
  let remainingPercent = null;
  let trafficText = '';

  if (total !== null && total > 0 && used !== null) {
    usedPercent = Math.round(Math.min(100, Math.max(0, (used / total) * 100)) * 10) / 10;
    remainingPercent = Math.round(Math.max(0, 100 - usedPercent) * 10) / 10;
    trafficText = `已用 ${formatBytes(used)} / ${formatBytes(total)}（${Math.round(usedPercent)}%）`;
  } else if (remaining !== null) {
    trafficText = `剩余流量 ${formatBytes(remaining)}`;
  } else if (used !== null) {
    trafficText = `已用流量 ${formatBytes(used)}`;
  }

  return {
    upload: data.upload ?? null,
    download: data.download ?? null,
    used,
    total,
    remaining,
    usedPercent,
    remainingPercent,
    trafficText,
    expireTimestamp: data.expireTimestamp ?? null,
    expireDate: data.expireDate || '',
    neverExpires: data.neverExpires === true || data.expireTimestamp === 0,
    profileTitle: data.profileTitle || '',
    profileWebPageUrl: data.profileWebPageUrl || '',
    updateIntervalHours: data.updateIntervalHours ?? null,
    source: data.source || '',
  };
}

function applyAiFetchResult(item, fetchResult, nowIso, notifiedMap) {
  const prevSnap = normalizeAiSnapshot(item.ai);
  if (fetchResult?.ok && isObject(fetchResult.data)) {
    const d = fetchResult.data;
    const nextSnap = normalizeAiSnapshot({
      provider: d.provider || item.aiProvider,
      mode: d.mode || prevSnap?.mode || '',
      isAvailable: d.isAvailable ?? null,
      currency: d.currency || prevSnap?.currency || 'CNY',
      totalBalance: d.totalBalance ?? null,
      grantedBalance: d.grantedBalance ?? null,
      toppedUpBalance: d.toppedUpBalance ?? null,
      balances: Array.isArray(d.balances) ? d.balances : [],
      windows: d.windows || null,
      lastSyncAt: nowIso,
      lastSyncOk: true,
      lastSyncError: '',
      consecutiveFailures: 0,
    });

    const nextItem = {
      ...item,
      ai: nextSnap,
      updatedAt: nowIso,
    };

    if (!nextItem.renewUrl && typeof d.consoleUrl === 'string' && d.consoleUrl) {
      nextItem.renewUrl = d.consoleUrl;
    }

    if (isObject(notifiedMap?.[item.id])) {
      notifiedMap[item.id] = {
        ...notifiedMap[item.id],
        syncFailureAlerted: false,
      };
    }

    return nextItem;
  }

  const nextFailures = (prevSnap?.consecutiveFailures || 0) + 1;
  const errMsg =
    typeof fetchResult?.error === 'string' && fetchResult.error.trim()
      ? fetchResult.error.trim().slice(0, 300)
      : 'AI 状态同步失败';
  const nextSnap = normalizeAiSnapshot({
    ...(prevSnap || {}),
    provider: prevSnap?.provider || item.aiProvider,
    mode: prevSnap?.mode || getAiProviderSpec(item.aiProvider)?.mode || '',
    lastSyncAt: nowIso,
    lastSyncOk: false,
    lastSyncError: errMsg,
    consecutiveFailures: nextFailures,
  });

  return {
    ...item,
    ai: nextSnap,
    updatedAt: nowIso,
  };
}

function buildAiParsedPreview(data, nowMs = Date.now()) {
  const spec = getAiProviderSpec(data.provider);
  const providerLabel = spec?.label || data.provider;
  const summaryLines = [];

  if (data.mode === 'balance') {
    const availText = data.isAvailable === false ? '余额不可用' : '余额可用';
    summaryLines.push(`平台：${providerLabel}（${availText}）`);
    const fmt = formatCurrencyAmount(data.totalBalance ?? 0, data.currency || 'CNY');
    const detail = [];
    if ((data.toppedUpBalance ?? 0) > 0 || (data.grantedBalance ?? 0) > 0) {
      detail.push(`充值 ${formatCurrencyAmount(data.toppedUpBalance ?? 0, data.currency || 'CNY')}`);
      detail.push(`赠金 ${formatCurrencyAmount(data.grantedBalance ?? 0, data.currency || 'CNY')}`);
    }
    summaryLines.push(detail.length > 0 ? `总余额：${fmt}（${detail.join(' · ')}）` : `总余额：${fmt}`);
    if (Array.isArray(data.balances) && data.balances.length > 1) {
      for (const bal of data.balances) {
        if (bal.currency === data.currency) continue;
        summaryLines.push(`其他币种（${bal.currency}）：${formatCurrencyAmount(bal.totalBalance, bal.currency)}`);
      }
    }
    return {
      provider: data.provider,
      providerLabel,
      mode: 'balance',
      defaultName: data.defaultName || spec?.defaultName || providerLabel,
      consoleUrl: data.consoleUrl || spec?.consoleUrl || '',
      isAvailable: data.isAvailable !== false,
      currency: data.currency || 'CNY',
      totalBalance: data.totalBalance ?? 0,
      grantedBalance: data.grantedBalance ?? 0,
      toppedUpBalance: data.toppedUpBalance ?? 0,
      balances: Array.isArray(data.balances) ? data.balances : [],
      windows: null,
      summaryLines,
    };
  }

  summaryLines.push(`平台：${providerLabel}`);
  const windowsOut = {};
  for (const winKey of AI_QUOTA_WINDOW_ORDER) {
    const w = data.windows?.[winKey];
    if (!w) continue;
    const label = AI_QUOTA_WINDOW_LABELS[winKey] || winKey;
    const reset = formatResetCountdown(w.resetsAt, nowMs);
    windowsOut[winKey] = {
      ...w,
      label,
      resetText: reset.text,
      resetCompact: reset.compact,
    };
    const statusLabel = w.status && w.status !== 'ok' ? ` · ${w.status}` : '';
    const resetSuffix = reset.text ? `（${reset.text}）` : '';
    summaryLines.push(`${label}窗口：已用 ${Math.round(w.percent)}%${statusLabel}${resetSuffix}`);
  }

  return {
    provider: data.provider,
    providerLabel,
    mode: 'quota',
    defaultName: data.defaultName || spec?.defaultName || providerLabel,
    consoleUrl: data.consoleUrl || spec?.consoleUrl || '',
    isAvailable: null,
    currency: 'CNY',
    totalBalance: null,
    grantedBalance: null,
    toppedUpBalance: null,
    balances: [],
    windows: windowsOut,
    summaryLines,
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
  const fetchSubscription = dependencies.fetchSubscription ?? fetchSubscriptionInfo;
  const fetchAiAccount = dependencies.fetchAiAccount ?? fetchAiAccountInfo;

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
            subscription: {
              syncIntervalHours: config.subscription.syncIntervalHours,
              defaultTrafficRemindPercents: config.subscription.defaultTrafficRemindPercents,
              defaultUserAgent: config.subscription.defaultUserAgent,
              hasProxy: Boolean(config.subscription.proxyUrl),
            },
            ai: {
              syncIntervalMinutes: config.ai.syncIntervalMinutes,
              defaultBalanceRemindThresholds: config.ai.defaultBalanceRemindThresholds,
              defaultQuotaRemindPercents: config.ai.defaultQuotaRemindPercents,
            },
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

        async function syncSubscriptionItems(storage, config, { itemIds = null, force = false } = {}) {
          const nowMs = now();
          const nowIso = new Date(nowMs).toISOString();
          const intervalMs = (config.subscription.syncIntervalHours || 6) * 3_600_000;
          const idFilter = Array.isArray(itemIds) && itemIds.length > 0 ? new Set(itemIds) : null;

          const targets = [];
          for (let i = 0; i < storage.items.length; i++) {
            const item = storage.items[i];
            if (item.kind !== 'subscription' || !item.subscriptionUrl) continue;
            if (idFilter) {
              if (!idFilter.has(item.id)) continue;
            } else if (!item.enabled) {
              continue;
            }
            if (!force) {
              const lastMs = item.subscription?.lastSyncAt ? Date.parse(item.subscription.lastSyncAt) : Number.NaN;
              if (Number.isFinite(lastMs) && nowMs - lastMs < intervalMs) {
                continue;
              }
            }
            targets.push({ index: i, item });
          }

          if (targets.length === 0) {
            return { attempted: 0, synced: 0, failed: 0, changed: false, results: [] };
          }

          const nextItems = [...storage.items];
          const nextNotified = { ...storage.notified };
          const results = [];
          let synced = 0;
          let failed = 0;
          let cursor = 0;
          const concurrency = Math.min(3, targets.length);

          async function worker() {
            while (cursor < targets.length && active && !lifecycle.signal.aborted) {
              const current = targets[cursor++];
              const ua =
                current.item.subscriptionUserAgent ||
                config.subscription.defaultUserAgent ||
                DEFAULT_SUBSCRIPTION_USER_AGENT;
              let res;
              try {
                res = await fetchSubscription(current.item.subscriptionUrl, {
                  userAgent: ua,
                  proxyUrl: config.subscription.proxyUrl,
                  signal: lifecycle.signal,
                  nowMs: now(),
                });
              } catch (err) {
                res = {
                  ok: false,
                  code: 'network-error',
                  error: err instanceof Error ? err.message : '订阅请求失败',
                };
              }
              if (!active) return;

              const updatedItem = applySubscriptionFetchResult(
                current.item,
                res,
                new Date(now()).toISOString() || nowIso,
                nextNotified,
              );
              nextItems[current.index] = updatedItem;

              if (res?.ok) {
                synced++;
                results.push({ id: current.item.id, name: current.item.name, ok: true });
              } else {
                failed++;
                results.push({
                  id: current.item.id,
                  name: current.item.name,
                  ok: false,
                  error: res?.error || '订阅同步失败',
                });
              }
            }
          }

          await Promise.all(Array.from({ length: concurrency }, () => worker()));
          if (!active) {
            return { attempted: targets.length, synced, failed, changed: false, results };
          }

          storage.items = nextItems;
          storage.notified = nextNotified;
          return {
            attempted: targets.length,
            synced,
            failed,
            changed: targets.length > 0,
            results,
          };
        }

        async function syncAiItems(storage, config, { itemIds = null, force = false } = {}) {
          const nowMs = now();
          const nowIso = new Date(nowMs).toISOString();
          const intervalMs = (config.ai.syncIntervalMinutes || 10) * 60_000;
          const toleranceMs = Math.min(15_000, Math.floor(intervalMs * 0.1));
          const idFilter = Array.isArray(itemIds) && itemIds.length > 0 ? new Set(itemIds) : null;

          const targets = [];
          for (let i = 0; i < storage.items.length; i++) {
            const item = storage.items[i];
            if (item.kind !== 'ai' || !item.aiProvider || !item.aiApiKey) continue;
            if (idFilter) {
              if (!idFilter.has(item.id)) continue;
            } else if (!item.enabled) {
              continue;
            }
            if (!force) {
              const lastMs = item.ai?.lastSyncAt ? Date.parse(item.ai.lastSyncAt) : Number.NaN;
              if (Number.isFinite(lastMs) && nowMs - lastMs < intervalMs - toleranceMs) {
                continue;
              }
            }
            targets.push({ index: i, item });
          }

          if (targets.length === 0) {
            return { attempted: 0, synced: 0, failed: 0, changed: false, results: [] };
          }

          const nextItems = [...storage.items];
          const nextNotified = { ...storage.notified };
          const results = [];
          let synced = 0;
          let failed = 0;
          let cursor = 0;
          const concurrency = Math.min(3, targets.length);

          async function worker() {
            while (cursor < targets.length && active && !lifecycle.signal.aborted) {
              const current = targets[cursor++];
              let res;
              try {
                res = await fetchAiAccount(current.item.aiProvider, current.item.aiApiKey, {
                  signal: lifecycle.signal,
                  nowMs: now(),
                });
              } catch (err) {
                res = {
                  ok: false,
                  code: 'network-error',
                  error: err instanceof Error ? err.message : 'AI 状态请求失败',
                };
              }
              if (!active) return;

              const updatedItem = applyAiFetchResult(
                current.item,
                res,
                new Date(now()).toISOString() || nowIso,
                nextNotified,
              );
              nextItems[current.index] = updatedItem;

              if (res?.ok) {
                synced++;
                results.push({ id: current.item.id, name: current.item.name, ok: true });
              } else {
                failed++;
                results.push({
                  id: current.item.id,
                  name: current.item.name,
                  ok: false,
                  error: res?.error || 'AI 同步失败',
                });
              }
            }
          }

          await Promise.all(Array.from({ length: concurrency }, () => worker()));
          if (!active) {
            return { attempted: targets.length, synced, failed, changed: false, results };
          }

          storage.items = nextItems;
          storage.notified = nextNotified;
          return {
            attempted: targets.length,
            synced,
            failed,
            changed: targets.length > 0,
            results,
          };
        }

        async function runCheck({ draftConfig, isDraft = false, forceAlerts = true } = {}) {
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }
          const config = readMonitorConfig(draftConfig ?? getSavedConfig());
          const storage = await readStorage();

          let syncReport = { attempted: 0, synced: 0, failed: 0, changed: false, results: [] };
          let aiSyncReport = { attempted: 0, synced: 0, failed: 0, changed: false, results: [] };
          if (!isDraft) {
            syncReport = await syncSubscriptionItems(storage, config, { force: false });
            if (!active) {
              return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
            }
            aiSyncReport = await syncAiItems(storage, config, { force: false });
            if (!active) {
              return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
            }
          }

          const nowMs = now();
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
              message: `巡检完成（共 ${evaluated.counts.enabled} 项启用，${due.alerts.length} 条触发告警），但通知发送失败：${errorMsg}`,
              alertsPending: due.alerts.length,
              alertsSent,
              digestSent,
              syncReport,
              counts: evaluated.counts,
            };
          }

          let message;
          let tone = 'success';
          const syncParts = [];
          if (syncReport.attempted > 0) {
            syncParts.push(`订阅 ${syncReport.synced}/${syncReport.attempted}${syncReport.failed > 0 ? `，失败 ${syncReport.failed}` : ''}`);
          }
          if (aiSyncReport.attempted > 0) {
            syncParts.push(`AI ${aiSyncReport.synced}/${aiSyncReport.attempted}${aiSyncReport.failed > 0 ? `，失败 ${aiSyncReport.failed}` : ''}`);
          }
          const syncSuffix = syncParts.length > 0 ? `（已同步 ${syncParts.join('；')}）` : '';
          if (!config.notify.enabled) {
            tone = 'info';
            message = `巡检完成：共 ${evaluated.counts.enabled} 项启用，${evaluated.counts.urgent} 项需关注${syncSuffix}（后台通知当前已关闭）。`;
          } else if (alertsSent > 0 && digestSent) {
            message = `巡检完成：已发送 ${alertsSent} 条告警与今日汇总简报${syncSuffix}。`;
          } else if (alertsSent > 0) {
            message = `巡检完成：已发送 ${alertsSent} 条告警${isDraft ? '（草稿预览未写入去重记录）' : ''}${syncSuffix}。`;
          } else if (digestSent) {
            message = `巡检完成：无新增阈值告警，已发送定时汇总简报${syncSuffix}。`;
          } else if (due.alerts.length === 0) {
            tone = 'info';
            message = `巡检完成：共 ${evaluated.counts.enabled} 项启用，暂无需要新推送的告警${syncSuffix}。`;
          } else {
            tone = 'info';
            message = `巡检完成${syncSuffix}。`;
          }

          return {
            ok: true,
            tone,
            message,
            alertsPending: due.alerts.length,
            alertsSent,
            digestSent,
            syncReport,
            aiSyncReport,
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

        async function handleParseSubscription(payload) {
          if (!active) {
            return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          }
          if (!isObject(payload)) {
            return { status: 400, body: { ok: false, error: '请求参数无效。' } };
          }

          let targetUrl = typeof payload.url === 'string' ? payload.url.trim() : '';
          const itemId = typeof payload.itemId === 'string' ? payload.itemId.trim() : '';
          let savedUa = '';

          if (!targetUrl && itemId) {
            const storage = await readStorage();
            const found = storage.items.find(it => it.id === itemId);
            if (!found || found.kind !== 'subscription' || !found.subscriptionUrl) {
              return { status: 404, body: { ok: false, error: '未找到已保存的订阅链接。' } };
            }
            targetUrl = found.subscriptionUrl;
            savedUa = found.subscriptionUserAgent || '';
          }

          if (!targetUrl) {
            return { status: 400, body: { ok: false, error: '请输入要读取的订阅链接。' } };
          }

          const config = readMonitorConfig(getSavedConfig());
          const rawUa = typeof payload.userAgent === 'string' ? payload.userAgent.trim() : '';
          if (rawUa && /[\r\n]/.test(rawUa)) {
            return { status: 400, body: { ok: false, error: 'User-Agent 不能包含换行符。' } };
          }
          const userAgent = rawUa || savedUa || config.subscription.defaultUserAgent || DEFAULT_SUBSCRIPTION_USER_AGENT;

          const res = await fetchSubscription(targetUrl, {
            userAgent,
            proxyUrl: config.subscription.proxyUrl,
            signal: lifecycle.signal,
            nowMs: now(),
          });
          if (!active) {
            return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          }
          if (!res?.ok) {
            const status = res?.code === 'invalid-url' || res?.code === 'invalid-proxy' ? 400 : 502;
            return {
              status,
              body: {
                ok: false,
                code: res?.code || 'fetch-failed',
                error: res?.error || '读取订阅失败',
                ...(res?.partial ? { partial: res.partial } : {}),
              },
            };
          }

          return {
            status: 200,
            body: {
              ok: true,
              parsed: buildParsedPreview(res.data),
              message: res.data.source === 'body' ? '已从节点列表识别订阅信息' : '已从订阅响应头读取信息',
            },
          };
        }

        async function handleSyncSubscriptions(payload) {
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }
          if (payload !== undefined && !isObject(payload)) {
            return { ok: false, code: 'invalid-request', tone: 'error', error: '请求参数无效。', message: '请求参数无效。' };
          }
          const { draftConfig, isDraft } = resolveDraftFlag(payload);
          const config = readMonitorConfig(draftConfig ?? getSavedConfig());
          const storage = await readStorage();
          const targetId = typeof payload?.id === 'string' && payload.id.trim() ? payload.id.trim() : '';

          if (targetId) {
            const found = storage.items.find(it => it.id === targetId);
            if (!found) {
              return { ok: false, code: 'not-found', tone: 'error', error: '未找到对应的监控项。', message: '未找到对应的监控项。' };
            }
            if (found.kind !== 'subscription' || !found.subscriptionUrl) {
              return { ok: false, code: 'invalid-request', tone: 'error', error: '该监控项未配置订阅链接。', message: '该监控项未配置订阅链接。' };
            }
          }

          const report = await syncSubscriptionItems(storage, config, {
            itemIds: targetId ? [targetId] : null,
            force: true,
          });
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }

          if (report.attempted === 0) {
            const evaluated = evaluateMonitorState(config, now(), storage.items);
            return {
              ok: true,
              tone: 'info',
              attempted: 0,
              synced: 0,
              failed: 0,
              message: '当前没有已启用的节点订阅监控项。',
              summary: buildSummaryPayload(config, evaluated, storage),
            };
          }

          if (!isDraft && report.changed) {
            try {
              await writeStorageOrThrow(storage);
            } catch (error) {
              const errRes = storageErrorResponse(error);
              return {
                ok: false,
                code: 'storage-error',
                tone: 'error',
                error: errRes.body.error,
                message: errRes.body.error,
              };
            }
          }

          const evaluated = evaluateMonitorState(config, now(), storage.items);
          const summary = buildSummaryPayload(config, evaluated, storage);

          if (targetId && report.failed > 0) {
            const errText = report.results[0]?.error || '订阅同步失败';
            return {
              ok: false,
              code: 'sync-failed',
              tone: 'error',
              attempted: report.attempted,
              synced: report.synced,
              failed: report.failed,
              results: report.results,
              error: errText,
              message: `同步失败：${errText}`,
              summary,
            };
          }

          const tone = report.failed === 0 ? 'success' : report.synced > 0 ? 'warn' : 'error';
          const ok = report.synced > 0;
          const message = targetId
            ? `已同步「${report.results[0]?.name || targetId}」最新订阅信息`
            : report.failed === 0
              ? `已同步 ${report.synced} 个节点订阅${isDraft ? '（草稿预览未写入）' : ''}`
              : `订阅同步完成：成功 ${report.synced}，失败 ${report.failed}`;

          return {
            ok,
            tone,
            attempted: report.attempted,
            synced: report.synced,
            failed: report.failed,
            results: report.results,
            ...(ok ? {} : { error: message }),
            message,
            summary,
          };
        }

        async function handleParseAi(payload) {
          if (!active) {
            return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          }
          if (!isObject(payload)) {
            return { status: 400, body: { ok: false, error: '请求参数无效。' } };
          }

          let provider = typeof payload.provider === 'string' ? payload.provider.trim() : '';
          let apiKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : '';
          const itemId = typeof payload.itemId === 'string' ? payload.itemId.trim() : '';

          if (!apiKey && itemId) {
            const storage = await readStorage();
            const found = storage.items.find(it => it.id === itemId);
            if (!found || found.kind !== 'ai' || !found.aiApiKey) {
              return { status: 404, body: { ok: false, error: '未找到已保存的 API Key。' } };
            }
            apiKey = found.aiApiKey;
            if (!provider) provider = found.aiProvider || '';
          }

          const spec = getAiProviderSpec(provider);
          if (!spec) {
            return { status: 400, body: { ok: false, error: '请选择有效的 AI 平台（DeepSeek 或 OpenCode Go）。' } };
          }
          if (!apiKey) {
            return { status: 400, body: { ok: false, error: `请输入 ${spec.label} API Key。` } };
          }

          const res = await fetchAiAccount(spec.id, apiKey, {
            signal: lifecycle.signal,
            nowMs: now(),
          });
          if (!active) {
            return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          }
          if (!res?.ok) {
            const status = res?.code === 'invalid-provider' || res?.code === 'invalid-key' ? 400 : 502;
            return {
              status,
              body: {
                ok: false,
                code: res?.code || 'fetch-failed',
                error: res?.error || `读取 ${spec.label} 状态失败`,
              },
            };
          }

          return {
            status: 200,
            body: {
              ok: true,
              parsed: buildAiParsedPreview(res.data, now()),
              message: `已成功读取 ${spec.label} 账号状态`,
            },
          };
        }

        async function handleSyncAi(payload) {
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }
          if (payload !== undefined && !isObject(payload)) {
            return { ok: false, code: 'invalid-request', tone: 'error', error: '请求参数无效。', message: '请求参数无效。' };
          }
          const { draftConfig, isDraft } = resolveDraftFlag(payload);
          const config = readMonitorConfig(draftConfig ?? getSavedConfig());
          const storage = await readStorage();
          const targetId = typeof payload?.id === 'string' && payload.id.trim() ? payload.id.trim() : '';

          if (targetId) {
            const found = storage.items.find(it => it.id === targetId);
            if (!found) {
              return { ok: false, code: 'not-found', tone: 'error', error: '未找到对应的监控项。', message: '未找到对应的监控项。' };
            }
            if (found.kind !== 'ai' || !found.aiProvider || !found.aiApiKey) {
              return { ok: false, code: 'invalid-request', tone: 'error', error: '该监控项未配置 AI 平台或 API Key。', message: '该监控项未配置 AI 平台或 API Key。' };
            }
          }

          const report = await syncAiItems(storage, config, {
            itemIds: targetId ? [targetId] : null,
            force: true,
          });
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }

          if (report.attempted === 0) {
            const evaluated = evaluateMonitorState(config, now(), storage.items);
            return {
              ok: true,
              tone: 'info',
              attempted: 0,
              synced: 0,
              failed: 0,
              message: '当前没有已启用的 AI 订阅监控项。',
              summary: buildSummaryPayload(config, evaluated, storage),
            };
          }

          if (!isDraft && report.changed) {
            try {
              await writeStorageOrThrow(storage);
            } catch (error) {
              const errRes = storageErrorResponse(error);
              return {
                ok: false,
                code: 'storage-error',
                tone: 'error',
                error: errRes.body.error,
                message: errRes.body.error,
              };
            }
          }

          const evaluated = evaluateMonitorState(config, now(), storage.items);
          const summary = buildSummaryPayload(config, evaluated, storage);

          if (targetId && report.failed > 0) {
            const errText = report.results[0]?.error || 'AI 监控同步失败';
            return {
              ok: false,
              code: 'sync-failed',
              tone: 'error',
              attempted: report.attempted,
              synced: report.synced,
              failed: report.failed,
              results: report.results,
              error: errText,
              message: `同步失败：${errText}`,
              summary,
            };
          }

          const tone = report.failed === 0 ? 'success' : report.synced > 0 ? 'warn' : 'error';
          const ok = report.synced > 0;
          const message = targetId
            ? `已同步「${report.results[0]?.name || targetId}」最新 AI 状态`
            : report.failed === 0
              ? `已同步 ${report.synced} 个 AI 监控项${isDraft ? '（草稿预览未写入）' : ''}`
              : `AI 同步完成：成功 ${report.synced}，失败 ${report.failed}`;

          return {
            ok,
            tone,
            attempted: report.attempted,
            synced: report.synced,
            failed: report.failed,
            results: report.results,
            ...(ok ? {} : { error: message }),
            message,
            summary,
          };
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
          let existing = null;

          if (targetId) {
            const index = storage.items.findIndex(item => item.id === targetId);
            if (index < 0) {
              return { status: 404, body: { ok: false, error: '未找到对应的监控项。' } };
            }
            existing = storage.items[index];
            const norm = normalizeMonitorItem(payload, { existingId: targetId, existingItem: existing });
            if (!norm.ok) {
              return { status: 400, body: { ok: false, error: norm.error } };
            }
            savedItem = {
              ...norm.item,
              createdAt: existing.createdAt || timestamp,
              updatedAt: timestamp,
            };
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
          }

          const nextNotified = { ...storage.notified };
          if (targetId && existing && existing.expireDate !== savedItem.expireDate && Object.hasOwn(nextNotified, targetId)) {
            nextNotified[targetId] = {
              ...nextNotified[targetId],
              expireDate: savedItem.expireDate,
              thresholds: [],
            };
          }

          const config = readMonitorConfig(getSavedConfig());
          const subUrlChanged = Boolean(
            savedItem.kind === 'subscription' &&
            (!existing || existing.kind !== 'subscription' || existing.subscriptionUrl !== savedItem.subscriptionUrl),
          );
          const aiKeyOrProviderChanged = Boolean(
            savedItem.kind === 'ai' &&
            (!existing ||
              existing.kind !== 'ai' ||
              existing.aiProvider !== savedItem.aiProvider ||
              existing.aiApiKey !== savedItem.aiApiKey),
          );
          if (targetId && aiKeyOrProviderChanged && Object.hasOwn(nextNotified, targetId)) {
            nextNotified[targetId] = {
              ...nextNotified[targetId],
              aiBalanceThresholds: [],
              lastAiBalance: null,
              aiQuotaWindows: {},
              syncFailureAlerted: false,
            };
          }

          let syncNotice = '';
          let syncNoticePrefix = '订阅同步失败';
          if (
            savedItem.kind === 'subscription' &&
            savedItem.subscriptionUrl &&
            (subUrlChanged || !savedItem.subscription) &&
            !isObject(payload.subscription)
          ) {
            const ua =
              savedItem.subscriptionUserAgent ||
              config.subscription.defaultUserAgent ||
              DEFAULT_SUBSCRIPTION_USER_AGENT;
            const fetchRes = await fetchSubscription(savedItem.subscriptionUrl, {
              userAgent: ua,
              proxyUrl: config.subscription.proxyUrl,
              signal: lifecycle.signal,
              nowMs: now(),
            });
            if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
            savedItem = applySubscriptionFetchResult(
              savedItem,
              fetchRes,
              new Date(now()).toISOString(),
              nextNotified,
            );
            if (!fetchRes?.ok) {
              syncNotice = fetchRes?.error || '初次同步失败';
            }
          } else if (
            savedItem.kind === 'ai' &&
            savedItem.aiProvider &&
            savedItem.aiApiKey &&
            (aiKeyOrProviderChanged || !savedItem.ai) &&
            !isObject(payload.ai)
          ) {
            syncNoticePrefix = 'AI 同步失败';
            const fetchRes = await fetchAiAccount(savedItem.aiProvider, savedItem.aiApiKey, {
              signal: lifecycle.signal,
              nowMs: now(),
            });
            if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
            savedItem = applyAiFetchResult(
              savedItem,
              fetchRes,
              new Date(now()).toISOString(),
              nextNotified,
            );
            if (!fetchRes?.ok) {
              syncNotice = fetchRes?.error || '初次同步失败';
            }
          }

          if (targetId) {
            const index = storage.items.findIndex(item => item.id === targetId);
            storage.items = storage.items.map((item, idx) => (idx === index ? savedItem : item));
          } else {
            storage.items = [...storage.items, savedItem];
          }
          storage.notified = nextNotified;
          storage.itemsInitialized = true;

          try {
            await writeStorageOrThrow(storage);
          } catch (error) {
            return storageErrorResponse(error);
          }

          const evaluated = evaluateMonitorState(config, now(), storage.items);
          const evaluatedItem = evaluated.items.find(item => item.id === savedItem.id) || null;
          const baseMsg = targetId ? `已保存「${savedItem.name}」` : `已添加「${savedItem.name}」`;
          return {
            status: 200,
            body: {
              ok: true,
              item: evaluatedItem,
              message: syncNotice ? `${baseMsg}（${syncNoticePrefix}：${syncNotice}）` : baseMsg,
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
            storage.notified[targetId] = {
              ...storage.notified[targetId],
              expireDate: nextExpireDate,
              thresholds: [],
            };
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
          const baseInterval = config.notify.enabled
            ? config.notify.checkIntervalMinutes
            : Math.min(60, config.subscription.syncIntervalHours * 60);
          const intervalMinutes = Math.min(baseInterval, config.ai.syncIntervalMinutes || 10);
          const intervalMs = Math.max(1, intervalMinutes) * 60_000;
          timer = setInterval(() => {
            if (!active) return;
            void enqueue(() => runCheck({ forceAlerts: config.notify.enabled }));
          }, intervalMs);
          timer.unref?.();
        }

        function statusCodeForAction(result) {
          if (result.ok) return 200;
          if (result.code === 'invalid-request') return 400;
          if (result.code === 'not-found') return 404;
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
          ctx.route('POST', 'subscriptions/parse', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleParseSubscription(payload));
            reply(res, outcome.status, outcome.body);
          }),
        );

        unregister.push(
          ctx.route('POST', 'subscriptions/sync', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: true });
            } catch {
              reply(res, 400, { ok: false, tone: 'error', error: '请求参数无效。', message: '请求参数无效。' });
              return;
            }
            const result = await enqueue(() => handleSyncSubscriptions(payload));
            reply(res, statusCodeForAction(result), result);
          }),
        );

        unregister.push(
          ctx.route('POST', 'ai/parse', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleParseAi(payload));
            reply(res, outcome.status, outcome.body);
          }),
        );

        unregister.push(
          ctx.route('POST', 'ai/sync', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: true });
            } catch {
              reply(res, 400, { ok: false, tone: 'error', error: '请求参数无效。', message: '请求参数无效。' });
              return;
            }
            const result = await enqueue(() => handleSyncAi(payload));
            reply(res, statusCodeForAction(result), result);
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
          unregister.push(
            ctx.action('sync-subscriptions', invocation => enqueue(() => handleSyncSubscriptions(invocation))),
          );
          unregister.push(
            ctx.action('sync-ai', invocation => enqueue(() => handleSyncAi(invocation))),
          );
        }

        // Mount-time migration, check & schedule
        scheduleTimer();
        void enqueue(() => readStorage({ migrateLegacy: true }));
        if (dependencies.autoCheckOnMount !== false) {
          const initialCfg = readMonitorConfig(getSavedConfig());
          void enqueue(() => runCheck({ forceAlerts: initialCfg.notify.enabled }));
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
          if (dependencies.autoCheckOnMount !== false) {
            const nextCfg = readMonitorConfig(getSavedConfig());
            void enqueue(() => runCheck({ forceAlerts: nextCfg.notify.enabled }));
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
