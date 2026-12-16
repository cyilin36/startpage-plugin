import { randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import {
  EXTERNAL_ID_PREFIX,
  MAX_ITEMS_PER_SOURCE,
  MAX_TOTAL_EXTERNAL_ITEMS,
  MONITOR_ENABLED_CHANNEL,
  MONITOR_READY_CHANNEL,
  MONITOR_REPORT_CHANNEL,
  MONITOR_SOURCES_CHANNEL,
  isExternalItemId,
  makeExternalItemId,
  normalizeExternalReportedItem,
  normalizeSourceMeta,
  parseExternalItemId,
  queryExternalSources,
} from './adapters.mjs';
import {
  AI_QUOTA_WINDOW_LABELS,
  AI_QUOTA_WINDOW_ORDER,
  MONITOR_AI_PROVIDERS_CHANNEL,
  fetchAiAccountInfo,
  getAiProviderSpec,
  listAiProviderSpecs,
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
  normalizeRemindDaysInput,
  normalizeStoredItem,
  normalizeSubscriptionSnapshot,
  shouldSendDigest,
  validateNotifyProfilesInput,
} from './core.mjs';
import { manifest, readLegacyItems, readMonitorConfig } from './settings.mjs';
import { DEFAULT_SUBSCRIPTION_USER_AGENT, fetchSubscriptionInfo } from './subscription.mjs';

export const NOTIFY_CHANNEL = 'startpage.ext-notify.send';
export const NOTIFY_STATUS_CHANNEL = 'startpage.ext-notify.status';
export {
  MONITOR_REPORT_CHANNEL,
  MONITOR_SOURCES_CHANNEL,
  MONITOR_ENABLED_CHANNEL,
  MONITOR_READY_CHANNEL,
  MONITOR_AI_PROVIDERS_CHANNEL,
};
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

function normalizeExternalOverrides(rawOverrides) {
  if (!isObject(rawOverrides)) return {};
  const out = {};
  for (const [itemId, ov] of Object.entries(rawOverrides)) {
    if (!isExternalItemId(itemId) || !isObject(ov)) continue;
    const entry = {};
    if (typeof ov.enabled === 'boolean') entry.enabled = ov.enabled;
    if (Array.isArray(ov.notifyProfiles)) {
      entry.notifyProfiles = ov.notifyProfiles
        .filter(p => typeof p === 'string' && p.trim())
        .map(p => p.trim())
        .slice(0, 20);
    }
    if (typeof ov.remindDays === 'string') {
      entry.remindDays = ov.remindDays.trim();
    }
    if (Object.keys(entry).length > 0) {
      out[itemId] = entry;
    }
  }
  return out;
}

function normalizeExternalItemsStore(rawExternalItems) {
  if (!isObject(rawExternalItems)) return {};
  const out = {};
  for (const [rawSourceId, bucket] of Object.entries(rawExternalItems)) {
    if (!isObject(bucket)) continue;
    const source = normalizeSourceMeta(bucket.source ?? rawSourceId);
    if (!source) continue;
    const items = Array.isArray(bucket.items)
      ? bucket.items.filter(isObject).slice(0, MAX_ITEMS_PER_SOURCE)
      : [];
    if (items.length === 0) continue;
    out[source.id] = {
      source,
      updatedAt: typeof bucket.updatedAt === 'string' ? bucket.updatedAt : '',
      items,
    };
  }
  return out;
}

function removeStagePreferences(storage, matches) {
  const before = storage.itemOrder.length + storage.hiddenStageIds.length;
  storage.itemOrder = storage.itemOrder.filter(id => !matches(id));
  storage.hiddenStageIds = storage.hiddenStageIds.filter(id => !matches(id));
  return before !== storage.itemOrder.length + storage.hiddenStageIds.length;
}

function normalizeStorage(rawDoc) {
  const raw = isObject(rawDoc?.data) ? rawDoc.data : isObject(rawDoc) ? rawDoc : {};
  const items = Array.isArray(raw.items)
    ? raw.items.filter(isObject).map((it, idx) => normalizeStoredItem(it, `item-${idx + 1}`))
    : [];
  return {
    itemsInitialized: raw.itemsInitialized === true,
    hiddenStageIds: Array.isArray(raw.hiddenStageIds) ? raw.hiddenStageIds.filter(id => typeof id === 'string') : [],
    itemOrder: Array.isArray(raw.itemOrder) ? raw.itemOrder.filter(id => typeof id === 'string') : [],
    items,
    externalItems: normalizeExternalItemsStore(raw.externalItems),
    externalOverrides: normalizeExternalOverrides(raw.externalOverrides),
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
  const rawWinKeys = isObject(data.windows) ? Object.keys(data.windows) : [];
  const winKeys = [
    ...AI_QUOTA_WINDOW_ORDER.filter(k => rawWinKeys.includes(k)),
    ...rawWinKeys.filter(k => !AI_QUOTA_WINDOW_ORDER.includes(k)),
  ];
  for (const winKey of winKeys) {
    const w = data.windows?.[winKey];
    if (!w) continue;
    const label = (typeof w.label === 'string' && w.label.trim()) || AI_QUOTA_WINDOW_LABELS[winKey] || winKey;
    const reset = formatResetCountdown(w.resetsAt, nowMs);
    windowsOut[winKey] = {
      ...w,
      label,
      resetText: reset.text,
      resetCompact: reset.compact,
    };
    const statusLabel = w.status && w.status !== 'ok' ? ` · ${w.status}` : '';
    const resetSuffix = reset.text ? `（${reset.text}）` : '';
    const prefix = AI_QUOTA_WINDOW_LABELS[winKey] ? `${label}窗口` : label;
    summaryLines.push(`${prefix}：已用 ${Math.round(w.percent)}%${statusLabel}${resetSuffix}`);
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
        const pushedSources = new Map();
        const sourceLastAutoSyncMs = new Map();
        const reportChannel = channel(MONITOR_REPORT_CHANNEL);
        let externalState;

        function clearPushedSource(sourceId) {
          const entry = pushedSources.get(sourceId);
          if (!entry) return;
          try {
            entry.abortCleanup?.();
          } catch {
            /* ignore */
          }
          pushedSources.delete(sourceId);
        }

        function attachPushedSignal(sourceId, entry, signal) {
          if (!signal || typeof signal.addEventListener !== 'function') return true;
          if (signal.aborted) return false;
          const onAbort = () => {
            if (pushedSources.get(sourceId) === entry) {
              clearPushedSource(sourceId);
            }
          };
          signal.addEventListener('abort', onAbort, { once: true });
          entry.abortCleanup = () => {
            try {
              signal.removeEventListener('abort', onAbort);
            } catch {
              /* ignore */
            }
          };
          return true;
        }

        function applyExternalOverride(item, overrides) {
          const ov = isObject(overrides?.[item.id]) ? overrides[item.id] : null;
          if (!ov) return item;
          return {
            ...item,
            ...(typeof ov.enabled === 'boolean' ? { enabled: ov.enabled } : {}),
            ...(Array.isArray(ov.notifyProfiles) ? { notifyProfiles: [...ov.notifyProfiles] } : {}),
            ...(typeof ov.remindDays === 'string' ? { remindDays: ov.remindDays } : {}),
          };
        }

        function enabledLookup(storage, sourceId) {
          return (externalId, defaultEnabled = true) =>
            storage.externalOverrides[makeExternalItemId(sourceId, externalId)]?.enabled ?? defaultEnabled;
        }

        function publishEnabled(item, enabled) {
          if (item.enabled === enabled) return;
          const { sourceId, externalId } = item.external;
          channel(MONITOR_ENABLED_CHANNEL).publish({ version: 1, sourceId, externalId, enabled });
        }

        function collectExternalItemsAndSources(storage, liveAdapters = queryExternalSources(), sourceIds) {
          const nowIso = new Date(now()).toISOString();
          const bySource = new Map();
          for (const adapter of liveAdapters) {
            const srcId = adapter.source.id;
            if (sourceIds && !sourceIds.has(srcId)) continue;
            let rawList = [];
            try {
              const fetched = adapter.getItems({ isEnabled: enabledLookup(storage, srcId) });
              if (Array.isArray(fetched)) rawList = fetched;
            } catch {
              rawList = [];
            }
            const itemsMap = new Map();
            for (const rawItem of rawList) {
              if (itemsMap.size >= MAX_ITEMS_PER_SOURCE) break;
              const norm = normalizeExternalReportedItem(rawItem, adapter.source, {
                nowIso,
                canSync: typeof adapter.sync === 'function',
                persisted: false,
                stale: false,
              });
              if (norm.ok) {
                itemsMap.set(norm.item.id, norm.item);
              }
            }
            bySource.set(srcId, {
              source: adapter.source,
              mode: 'source',
              canSync: typeof adapter.sync === 'function',
              syncIntervalMinutes: adapter.syncIntervalMinutes,
              stale: false,
              persisted: false,
              updatedAt: nowIso,
              itemsMap,
            });
          }

          for (const [srcId, pushed] of [...pushedSources.entries()]) {
            if (sourceIds && !sourceIds.has(srcId)) continue;
            if (pushed.signal?.aborted) {
              clearPushedSource(srcId);
              continue;
            }
            const existing = bySource.get(srcId);
            if (existing) {
              for (const [id, pushedItem] of pushed.itemsMap.entries()) {
                if (existing.itemsMap.size >= MAX_ITEMS_PER_SOURCE && !existing.itemsMap.has(id)) break;
                existing.itemsMap.set(id, {
                  ...pushedItem,
                  external: {
                    ...pushedItem.external,
                    canSync: existing.canSync || Boolean(pushed.sync),
                    persisted: Boolean(pushed.persist),
                    stale: false,
                  },
                });
              }
              if (pushed.sync) existing.canSync = true;
              if (pushed.persist) existing.persisted = true;
              if (pushed.syncIntervalMinutes && !existing.syncIntervalMinutes) {
                existing.syncIntervalMinutes = pushed.syncIntervalMinutes;
              }
            } else {
              const itemsMap = new Map();
              for (const [id, pushedItem] of pushed.itemsMap.entries()) {
                itemsMap.set(id, {
                  ...pushedItem,
                  external: {
                    ...pushedItem.external,
                    canSync: Boolean(pushed.sync),
                    persisted: Boolean(pushed.persist),
                    stale: false,
                  },
                });
              }
              bySource.set(srcId, {
                source: pushed.source,
                mode: 'push',
                canSync: Boolean(pushed.sync),
                syncIntervalMinutes: pushed.syncIntervalMinutes,
                stale: false,
                persisted: Boolean(pushed.persist),
                updatedAt: pushed.updatedAt || nowIso,
                itemsMap,
              });
            }
          }

          for (const [srcId, bucket] of Object.entries(storage.externalItems || {})) {
            if (sourceIds && !sourceIds.has(srcId)) continue;
            if (bySource.has(srcId)) continue;
            const itemsMap = new Map();
            for (const rawItem of bucket.items || []) {
              if (itemsMap.size >= MAX_ITEMS_PER_SOURCE) break;
              const norm = normalizeExternalReportedItem(rawItem, bucket.source, {
                nowIso: bucket.updatedAt || nowIso,
                canSync: false,
                persisted: true,
                stale: true,
              });
              if (norm.ok) {
                itemsMap.set(norm.item.id, norm.item);
              }
            }
            if (itemsMap.size > 0) {
              bySource.set(srcId, {
                source: bucket.source,
                mode: 'persisted',
                canSync: false,
                syncIntervalMinutes: null,
                stale: true,
                persisted: true,
                updatedAt: bucket.updatedAt || nowIso,
                itemsMap,
              });
            }
          }

          const externalItems = [];
          const externalSources = [];
          for (const entry of bySource.values()) {
            let sourceCount = 0;
            for (const item of entry.itemsMap.values()) {
              if (externalItems.length >= MAX_TOTAL_EXTERNAL_ITEMS) break;
              externalItems.push(applyExternalOverride(item, storage.externalOverrides));
              sourceCount++;
            }
            externalSources.push({
              id: entry.source.id,
              name: entry.source.name,
              pluginId: entry.source.pluginId,
              mode: entry.mode,
              count: sourceCount,
              canSync: entry.canSync,
              syncIntervalMinutes: entry.syncIntervalMinutes,
              persisted: entry.persisted,
              stale: entry.stale,
              updatedAt: entry.updatedAt,
            });
          }

          return {
            mergedItems: [...storage.items, ...externalItems],
            externalSources,
          };
        }

        function evaluateCurrentMonitorState(config, storage) {
          const { mergedItems, externalSources } = collectExternalItemsAndSources(storage);
          const evaluated = evaluateMonitorState(config, now(), mergedItems);
          return { evaluated, externalSources, mergedItems };
        }

        function getSavedConfig() {
          return currentCtx.config;
        }

        async function writeStorage(data) {
          if (!currentCtx.storage || typeof currentCtx.storage.write !== 'function') return;
          try {
            await writeStorageOrThrow(data);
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
          externalState = { items: [], externalOverrides: data.externalOverrides, externalItems: data.externalItems };
        }

        async function readStorage({ migrateLegacy = true, strict = false } = {}) {
          let storage;
          if (!currentCtx.storage || typeof currentCtx.storage.read !== 'function') {
            storage = normalizeStorage(null);
          } else {
            try {
              const doc = await currentCtx.storage.read();
              storage = normalizeStorage(doc);
            } catch (error) {
              if (strict) throw error;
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

        function buildSummaryPayload(config, evaluated, storage, externalSources = []) {
          const channelInfo = readNotifyChannelInfo();
          const defaultProfile = resolveDefaultProfile(config, storage);
          const hidden = new Set(storage.hiddenStageIds);
          return {
            ok: true,
            ...evaluated,
            items: evaluated.items.map(item => ({ ...item, showOnStage: !hidden.has(item.id) })),
            itemOrder: storage.itemOrder,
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
              providers: listAiProviderSpecs(),
            },
            externalSources,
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
            if (!item.enabled || (idFilter && !idFilter.has(item.id))) continue;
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
            if (!item.enabled || (idFilter && !idFilter.has(item.id))) continue;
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

        async function syncExternalSources(storage, { itemIds = null, sourceId = '', force = false } = {}) {
          const nowMs = now();
          const nowIso = new Date(nowMs).toISOString();
          const liveAdapters = queryExternalSources();
          const syncable = new Map();

          for (const adapter of liveAdapters) {
            if (typeof adapter.sync === 'function') {
              syncable.set(adapter.source.id, {
                source: adapter.source,
                sync: adapter.sync,
                syncIntervalMinutes: adapter.syncIntervalMinutes,
                isPullAdapter: true,
              });
            }
          }
          for (const [srcId, pushed] of pushedSources.entries()) {
            if (pushed.signal?.aborted) continue;
            if (typeof pushed.sync === 'function') {
              const existing = syncable.get(srcId);
              syncable.set(srcId, {
                source: pushed.source,
                sync: pushed.sync,
                syncIntervalMinutes: pushed.syncIntervalMinutes || existing?.syncIntervalMinutes || null,
                isPullAdapter: existing?.isPullAdapter || false,
              });
            }
          }

          if (syncable.size === 0) {
            return { attempted: 0, synced: 0, failed: 0, changed: false, results: [] };
          }

          const targets = [];
          if (sourceId) {
            const entry = syncable.get(sourceId);
            if (entry) {
              targets.push({ srcId: sourceId, entry, externalIds: [null] });
            }
          } else if (Array.isArray(itemIds) && itemIds.length > 0) {
            const bySrc = new Map();
            for (const fullId of itemIds) {
              const parsed = parseExternalItemId(fullId);
              if (!parsed) continue;
              if (!syncable.has(parsed.sourceId)) continue;
              if (!bySrc.has(parsed.sourceId)) bySrc.set(parsed.sourceId, []);
              bySrc.get(parsed.sourceId).push(parsed.externalId);
            }
            for (const [srcId, extIds] of bySrc.entries()) {
              targets.push({ srcId, entry: syncable.get(srcId), externalIds: extIds });
            }
          } else {
            for (const [srcId, entry] of syncable.entries()) {
              if (!force) {
                if (!entry.syncIntervalMinutes) continue;
                const lastMs = sourceLastAutoSyncMs.get(srcId) || 0;
                if (nowMs - lastMs < entry.syncIntervalMinutes * 60_000) continue;
              }
              targets.push({ srcId, entry, externalIds: [null] });
            }
          }

          if (targets.length === 0) {
            return { attempted: 0, synced: 0, failed: 0, changed: false, results: [] };
          }

          let synced = 0;
          let failed = 0;
          let changed = false;
          const results = [];

          const sourceIds = new Set(targets.map(target => target.srcId));
          const { mergedItems } = collectExternalItemsAndSources(storage, liveAdapters, sourceIds);
          for (const { srcId, entry, externalIds } of targets) {
            const items = mergedItems.filter(it => it.external?.sourceId === srcId);
            const states = new Map(items.map(it => [it.external.externalId, it.enabled]));
            const lookup = enabledLookup(storage, srcId);
            const isEnabled = id => states.get(id) ?? lookup(id);
            // Keep batch sync for fully enabled sources, including initial discovery.
            const ids = externalIds[0] === null && items.some(it => !it.enabled)
              ? items.filter(it => it.enabled).map(it => it.external.externalId)
              : externalIds;
            for (const extId of ids) {
              if (extId !== null && !isEnabled(extId)) continue;
              if (!active || lifecycle.signal.aborted) break;
              const ctrl = new AbortController();
              let timedOut = false;
              const onAbort = () => ctrl.abort();
              lifecycle.signal.addEventListener('abort', onAbort, { once: true });
              const syncTimer = setTimeout(() => {
                timedOut = true;
                ctrl.abort();
              }, 30_000);

              let res;
              try {
                res = await entry.sync(extId, { signal: ctrl.signal, nowMs: now(), isEnabled });
              } catch (err) {
                res = {
                  ok: false,
                  error: timedOut
                    ? '外部监控同步超时'
                    : err instanceof Error
                      ? err.message
                      : '外部监控同步失败',
                };
              } finally {
                clearTimeout(syncTimer);
                lifecycle.signal.removeEventListener('abort', onAbort);
              }
              if (!active) {
                return { attempted: targets.length, synced, failed, changed: false, results };
              }

              sourceLastAutoSyncMs.set(srcId, now());

              if (isObject(res) && res.ok === false) {
                failed++;
                results.push({
                  sourceId: srcId,
                  ...(extId ? { externalId: extId } : {}),
                  name: entry.source.name,
                  ok: false,
                  error: typeof res.error === 'string' && res.error.trim() ? res.error.trim().slice(0, 300) : '同步失败',
                });
                continue;
              }

              const returnedItems = Array.isArray(res) ? res : isObject(res) && Array.isArray(res.items) ? res.items : null;
              if (returnedItems) {
                const pushed = pushedSources.get(srcId);
                if (pushed || !entry.isPullAdapter) {
                  const syncIso = new Date(now()).toISOString() || nowIso;
                  const nextMap = extId && pushed ? new Map(pushed.itemsMap) : new Map();
                  for (const rawItem of returnedItems) {
                    if (nextMap.size >= MAX_ITEMS_PER_SOURCE && !extId) break;
                    const norm = normalizeExternalReportedItem(rawItem, entry.source, {
                      nowIso: syncIso,
                      canSync: true,
                      persisted: Boolean(pushed?.persist),
                      stale: false,
                    });
                    if (norm.ok) {
                      nextMap.set(norm.item.id, norm.item);
                    }
                  }
                  const nextPushed = pushed
                    ? { ...pushed, itemsMap: nextMap, updatedAt: syncIso }
                    : {
                        source: entry.source,
                        itemsMap: nextMap,
                        sync: entry.sync,
                        syncIntervalMinutes: entry.syncIntervalMinutes,
                        signal: null,
                        abortCleanup: null,
                        persist: Object.hasOwn(storage.externalItems, srcId),
                        updatedAt: syncIso,
                      };
                  pushedSources.set(srcId, nextPushed);
                  if (nextPushed.persist || Object.hasOwn(storage.externalItems, srcId)) {
                    storage.externalItems[srcId] = {
                      source: entry.source,
                      updatedAt: syncIso,
                      items: Array.from(nextMap.values()),
                    };
                    changed = true;
                  }
                }
              }

              synced++;
              results.push({
                sourceId: srcId,
                ...(extId ? { externalId: extId } : {}),
                name: entry.source.name,
                ok: true,
              });
            }
          }

          return {
            attempted: synced + failed,
            synced,
            failed,
            changed,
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
          let extSyncReport = { attempted: 0, synced: 0, failed: 0, changed: false, results: [] };
          if (!isDraft) {
            syncReport = await syncSubscriptionItems(storage, config, { force: false });
            if (!active) {
              return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
            }
            aiSyncReport = await syncAiItems(storage, config, { force: false });
            if (!active) {
              return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
            }
            extSyncReport = await syncExternalSources(storage, { force: false });
            if (!active) {
              return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
            }
          }

          const nowMs = now();
          const { mergedItems } = collectExternalItemsAndSources(storage);
          const evaluated = evaluateMonitorState(config, nowMs, mergedItems);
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
          if (extSyncReport.attempted > 0) {
            syncParts.push(`外部来源 ${extSyncReport.synced}/${extSyncReport.attempted}${extSyncReport.failed > 0 ? `，失败 ${extSyncReport.failed}` : ''}`);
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
            extSyncReport,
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
          const { evaluated } = evaluateCurrentMonitorState(config, storage);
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
            const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
            return {
              ok: true,
              tone: 'info',
              attempted: 0,
              synced: 0,
              failed: 0,
              message: '当前没有已启用的节点订阅监控项。',
              summary: buildSummaryPayload(config, evaluated, storage, externalSources),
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

          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          const summary = buildSummaryPayload(config, evaluated, storage, externalSources);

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
            const availableLabels = listAiProviderSpecs().map(s => s.label).join('、');
            return { status: 400, body: { ok: false, error: `请选择有效的 AI 平台（${availableLabels}）。` } };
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
            const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
            return {
              ok: true,
              tone: 'info',
              attempted: 0,
              synced: 0,
              failed: 0,
              message: '当前没有已启用的 AI 订阅监控项。',
              summary: buildSummaryPayload(config, evaluated, storage, externalSources),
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

          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          const summary = buildSummaryPayload(config, evaluated, storage, externalSources);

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

        async function handleSyncExternal(payload) {
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }
          if (payload !== undefined && !isObject(payload)) {
            return { ok: false, code: 'invalid-request', tone: 'error', error: '请求参数无效。', message: '请求参数无效。' };
          }
          const config = readMonitorConfig(getSavedConfig());
          const storage = await readStorage();
          const targetId = typeof payload?.id === 'string' && payload.id.trim() ? payload.id.trim() : '';
          const sourceId = typeof payload?.sourceId === 'string' && payload.sourceId.trim() ? payload.sourceId.trim() : '';

          if (targetId) {
            const { mergedItems } = collectExternalItemsAndSources(storage);
            const found = mergedItems.find(it => it.id === targetId);
            if (!found) {
              return { ok: false, code: 'not-found', tone: 'error', error: '未找到对应的监控项。', message: '未找到对应的监控项。' };
            }
            if (!found.external?.canSync) {
              return { ok: false, code: 'invalid-request', tone: 'error', error: '该外部监控项不支持主动同步。', message: '该外部监控项不支持主动同步。' };
            }
          }

          const report = await syncExternalSources(storage, {
            itemIds: targetId ? [targetId] : null,
            sourceId,
            force: true,
          });
          if (!active) {
            return { ok: false, code: 'stopped', tone: 'error', error: '监控插件已停止。', message: '监控插件已停止。' };
          }

          if (report.changed) {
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

          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          const summary = buildSummaryPayload(config, evaluated, storage, externalSources);

          if (report.attempted === 0) {
            return {
              ok: true,
              tone: 'info',
              attempted: 0,
              synced: 0,
              failed: 0,
              message: '当前没有支持主动同步的外部监控来源。',
              summary,
            };
          }

          if (report.failed > 0 && report.synced === 0) {
            const errText = report.results[0]?.error || '外部监控同步失败';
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

          const tone = report.failed === 0 ? 'success' : 'warn';
          const message =
            report.failed === 0
              ? `已完成 ${report.synced} 次外部同步`
              : `外部监控同步完成：成功 ${report.synced}，失败 ${report.failed}`;

          return {
            ok: true,
            tone,
            attempted: report.attempted,
            synced: report.synced,
            failed: report.failed,
            results: report.results,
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

          if (targetId && isExternalItemId(targetId)) {
            const { mergedItems } = collectExternalItemsAndSources(storage);
            const found = mergedItems.find(it => it.id === targetId);
            if (!found) {
              return { status: 404, body: { ok: false, error: '未找到对应的外部监控项。' } };
            }
            const notifyRes = validateNotifyProfilesInput(payload);
            if (!notifyRes.ok) {
              return { status: 400, body: { ok: false, error: notifyRes.error } };
            }
            const remindRes = normalizeRemindDaysInput(payload.remindDays);
            if (!remindRes.ok) {
              return { status: 400, body: { ok: false, error: remindRes.error } };
            }
            const enabled = typeof payload.enabled === 'boolean' ? payload.enabled : found.enabled;
            storage.externalOverrides[targetId] = {
              enabled,
              notifyProfiles: notifyRes.value,
              remindDays: remindRes.value,
            };
            try {
              await writeStorageOrThrow(storage);
            } catch (error) {
              return storageErrorResponse(error);
            }
            publishEnabled(found, enabled);
            const config = readMonitorConfig(getSavedConfig());
            const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
            const evaluatedItem = evaluated.items.find(it => it.id === targetId) || null;
            return {
              status: 200,
              body: {
                ok: true,
                item: evaluatedItem,
                message: `已保存「${found.name || targetId}」通知配置`,
                summary: buildSummaryPayload(config, evaluated, storage, externalSources),
              },
            };
          }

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
            savedItem.enabled && savedItem.kind === 'subscription' &&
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
            savedItem.enabled && savedItem.kind === 'ai' &&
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

          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          const evaluatedItem = evaluated.items.find(item => item.id === savedItem.id) || null;
          const baseMsg = targetId ? `已保存「${savedItem.name}」` : `已添加「${savedItem.name}」`;
          return {
            status: 200,
            body: {
              ok: true,
              item: evaluatedItem,
              message: syncNotice ? `${baseMsg}（${syncNoticePrefix}：${syncNotice}）` : baseMsg,
              summary: buildSummaryPayload(config, evaluated, storage, externalSources),
            },
          };
        }

        async function updateStageSettings(update) {
          if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          let storage;
          try {
            storage = await readStorage({ strict: true });
          } catch (error) {
            return storageErrorResponse(error);
          }
          const config = readMonitorConfig(getSavedConfig());
          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          const error = update(storage, new Set(evaluated.items.map(item => item.id)));
          if (error) return error;
          try {
            await writeStorageOrThrow(storage);
          } catch (error) {
            return storageErrorResponse(error);
          }
          return {
            status: 200,
            body: { ok: true, summary: buildSummaryPayload(config, evaluated, storage, externalSources) },
          };
        }

        function handleReorderItems(payload) {
          const ids = payload?.ids;
          if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) {
            return { status: 400, body: { ok: false, error: '监控项排序参数无效。' } };
          }
          return updateStageSettings((storage, current) => {
            if (ids.length !== current.size || ids.some(id => !current.has(id))) {
              return { status: 409, body: { ok: false, error: '监控项已变化，请刷新后重新排序。' } };
            }
            storage.itemOrder = ids;
          });
        }

        function handleStageVisibility(payload) {
          const { id, showOnStage } = payload ?? {};
          if (typeof id !== 'string' || !id.trim() || typeof showOnStage !== 'boolean') {
            return { status: 400, body: { ok: false, error: '请指定监控项和台前调度显示状态。' } };
          }
          return updateStageSettings((storage, current) => {
            if (!current.has(id)) return { status: 404, body: { ok: false, error: '未找到对应的监控项。' } };
            const hidden = new Set(storage.hiddenStageIds);
            if (showOnStage) hidden.delete(id);
            else hidden.add(id);
            storage.hiddenStageIds = [...hidden];
          });
        }

        async function handleDeleteItem(payload) {
          if (!active) return { status: 503, body: { ok: false, error: '监控插件已停止。' } };
          if (!isObject(payload) || typeof payload.id !== 'string' || !payload.id.trim()) {
            return { status: 400, body: { ok: false, error: '缺少监控项 ID。' } };
          }
          const targetId = payload.id.trim();
          const storage = await readStorage();
          removeStagePreferences(storage, id => id === targetId);

          if (isExternalItemId(targetId)) {
            const { mergedItems } = collectExternalItemsAndSources(storage);
            const found = mergedItems.find(it => it.id === targetId);
            if (!found) {
              return { status: 404, body: { ok: false, error: '未找到对应的监控项。' } };
            }
            const parsedId = parseExternalItemId(targetId);
            const srcId = parsedId?.sourceId || found.external?.sourceId || '';
            const bucket = srcId ? storage.externalItems?.[srcId] : null;
            const inPersistedBucket = Boolean(
              bucket &&
                Array.isArray(bucket.items) &&
                bucket.items.some(rawIt => {
                  const extId =
                    typeof rawIt.external?.externalId === 'string'
                      ? rawIt.external.externalId
                      : typeof rawIt.externalId === 'string'
                        ? rawIt.externalId
                        : rawIt.id;
                  const full = rawIt.id === targetId ? rawIt.id : makeExternalItemId(srcId, extId);
                  return full === targetId;
                }),
            );
            if (!inPersistedBucket && !found.external?.stale) {
              return {
                status: 400,
                body: { ok: false, error: '该监控项由来源插件实时托管，请先停用或在来源插件中移除。' },
              };
            }
            if (bucket && Array.isArray(bucket.items)) {
              const remaining = bucket.items.filter(rawIt => {
                const extId =
                  typeof rawIt.external?.externalId === 'string'
                    ? rawIt.external.externalId
                    : typeof rawIt.externalId === 'string'
                      ? rawIt.externalId
                      : rawIt.id;
                const full = rawIt.id === targetId ? rawIt.id : makeExternalItemId(srcId, extId);
                return full !== targetId;
              });
              if (remaining.length > 0) {
                storage.externalItems[srcId] = { ...bucket, items: remaining };
              } else {
                delete storage.externalItems[srcId];
              }
            }
            const hasPullSource = queryExternalSources().some(s => s.source.id === srcId);
            if (!hasPullSource && pushedSources.has(srcId)) {
              const pushed = pushedSources.get(srcId);
              pushed.itemsMap.delete(targetId);
              if (pushed.itemsMap.size === 0) {
                clearPushedSource(srcId);
              }
            }
            if (Object.hasOwn(storage.externalOverrides, targetId)) {
              delete storage.externalOverrides[targetId];
            }
            if (Object.hasOwn(storage.notified, targetId)) {
              delete storage.notified[targetId];
            }
            try {
              await writeStorageOrThrow(storage);
            } catch (error) {
              return storageErrorResponse(error);
            }
            const config = readMonitorConfig(getSavedConfig());
            const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
            return {
              status: 200,
              body: {
                ok: true,
                id: targetId,
                message: `已删除「${found.name || targetId}」`,
                summary: buildSummaryPayload(config, evaluated, storage, externalSources),
              },
            };
          }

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
          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          return {
            status: 200,
            body: {
              ok: true,
              id: targetId,
              message: `已删除「${removed.name || targetId}」`,
              summary: buildSummaryPayload(config, evaluated, storage, externalSources),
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

          if (isExternalItemId(targetId)) {
            const { mergedItems } = collectExternalItemsAndSources(storage);
            const found = mergedItems.find(it => it.id === targetId);
            if (!found) {
              return { status: 404, body: { ok: false, error: '未找到对应的外部监控项。' } };
            }
            storage.externalOverrides[targetId] = {
              ...(storage.externalOverrides[targetId] || {}),
              enabled: payload.enabled,
            };
            try {
              await writeStorageOrThrow(storage);
            } catch (error) {
              return storageErrorResponse(error);
            }
            publishEnabled(found, payload.enabled);
            const config = readMonitorConfig(getSavedConfig());
            const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
            return {
              status: 200,
              body: {
                ok: true,
                id: targetId,
                enabled: payload.enabled,
                message: `已${payload.enabled ? '启用' : '停用'}「${found.name || targetId}」`,
                summary: buildSummaryPayload(config, evaluated, storage, externalSources),
              },
            };
          }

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
          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          return {
            status: 200,
            body: {
              ok: true,
              id: targetId,
              enabled: payload.enabled,
              message: `已${payload.enabled ? '启用' : '停用'}「${updatedItem.name || targetId}」`,
              summary: buildSummaryPayload(config, evaluated, storage, externalSources),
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
          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          return {
            status: 200,
            body: {
              ok: true,
              id: targetId,
              previousExpireDate,
              expireDate: nextExpireDate,
              message: `已顺延「${currentItem.name || targetId}」至 ${nextExpireDate}`,
              summary: buildSummaryPayload(config, evaluated, storage, externalSources),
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
          const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
          return {
            status: 200,
            body: {
              ok: true,
              defaultProfile: profile,
              message: profile ? `已将默认通知渠道设为「${profile}」` : '已设为跟随通知插件默认渠道',
              summary: buildSummaryPayload(config, evaluated, storage, externalSources),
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
            const { evaluated, externalSources } = evaluateCurrentMonitorState(config, storage);
            reply(res, 200, buildSummaryPayload(config, evaluated, storage, externalSources));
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
          ctx.route('POST', 'items/stage', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleStageVisibility(payload));
            reply(res, outcome.status, outcome.body);
          }),
        );

        unregister.push(
          ctx.route('POST', 'items/reorder', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, error: '请求参数无效。' });
              return;
            }
            const outcome = await enqueue(() => handleReorderItems(payload));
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
          ctx.route('POST', 'external/sync', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: true });
            } catch {
              reply(res, 400, { ok: false, tone: 'error', error: '请求参数无效。', message: '请求参数无效。' });
              return;
            }
            const result = await enqueue(() => handleSyncExternal(payload));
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

        function safeRespond(envelope, payload) {
          if (typeof envelope?.respond !== 'function') return;
          try {
            envelope.respond(payload);
          } catch {
            /* Caller errors must not escape diagnostics_channel. */
          }
        }

        function summarizeLiveSourcesSync() {
          const seen = new Set();
          const list = [];
          for (const adapter of queryExternalSources()) {
            seen.add(adapter.source.id);
            list.push({
              id: adapter.source.id,
              name: adapter.source.name,
              pluginId: adapter.source.pluginId,
              mode: 'source',
              canSync: typeof adapter.sync === 'function',
            });
          }
          for (const [srcId, pushed] of pushedSources.entries()) {
            if (pushed.signal?.aborted || seen.has(srcId)) continue;
            seen.add(srcId);
            list.push({
              id: srcId,
              name: pushed.source.name,
              pluginId: pushed.source.pluginId,
              mode: 'push',
              count: pushed.itemsMap.size,
              canSync: typeof pushed.sync === 'function',
              persisted: Boolean(pushed.persist),
            });
          }
          return list;
        }

        const handleReportEnvelope = envelope => {
          if (!active || !isObject(envelope) || envelope.version !== 1) return;
          const action = typeof envelope.action === 'string' ? envelope.action.trim() : '';

          if (action === 'status') {
            safeRespond(envelope, {
              ok: true,
              version: manifest.version,
              protocolVersion: 1,
              mounted: active,
              sources: summarizeLiveSourcesSync(),
              aiProviders: listAiProviderSpecs().map(p => p.id),
            });
            return;
          }

          const source = normalizeSourceMeta(envelope.source);
          if (!source) {
            safeRespond(envelope, { ok: false, code: 'invalid-request', error: '外部监控来源标识无效。' });
            return;
          }

          if (action === 'enabled') {
            const { mergedItems } = collectExternalItemsAndSources(
              externalState, queryExternalSources(), new Set([source.id]),
            );
            const states = new Map(mergedItems.map(item => [item.external.externalId, item.enabled]));
            const id = envelope.externalId;
            const enabled = states.get(id) ?? externalState.externalOverrides[makeExternalItemId(source.id, id)]?.enabled;
            safeRespond(envelope, { ok: true, sourceId: source.id, states: Object.fromEntries(states), enabled, signal: lifecycle.signal });
            return;
          }

          const nowIso = new Date(now()).toISOString();

          if (action === 'replace') {
            if (!Array.isArray(envelope.items)) {
              safeRespond(envelope, { ok: false, code: 'invalid-request', error: 'items 必须为数组。' });
              return;
            }
            if (envelope.signal?.aborted) {
              safeRespond(envelope, { ok: false, code: 'aborted', error: '上报通道信号已取消。' });
              return;
            }
            const prevEntry = pushedSources.get(source.id);
            const persist =
              typeof envelope.persist === 'boolean' ? envelope.persist : Boolean(prevEntry?.persist);
            const syncFn = typeof envelope.sync === 'function' ? envelope.sync : null;
            const syncIntervalMinutes =
              typeof envelope.syncIntervalMinutes === 'number' &&
              Number.isFinite(envelope.syncIntervalMinutes) &&
              envelope.syncIntervalMinutes > 0
                ? Math.min(1440, Math.max(1, Math.trunc(envelope.syncIntervalMinutes)))
                : null;

            const itemsMap = new Map();
            const skipped = [];
            for (let i = 0; i < envelope.items.length; i++) {
              if (itemsMap.size >= MAX_ITEMS_PER_SOURCE) {
                skipped.push({ index: i, error: `单来源最多上报 ${MAX_ITEMS_PER_SOURCE} 个监控项。` });
                continue;
              }
              const norm = normalizeExternalReportedItem(envelope.items[i], source, {
                nowIso,
                canSync: Boolean(syncFn),
                persisted: persist,
                stale: false,
              });
              if (norm.ok) {
                itemsMap.set(norm.item.id, norm.item);
              } else {
                skipped.push({ index: i, error: norm.error });
              }
            }

            clearPushedSource(source.id);
            const nextEntry = {
              source,
              itemsMap,
              sync: syncFn,
              syncIntervalMinutes,
              signal: envelope.signal || null,
              abortCleanup: null,
              persist,
              updatedAt: nowIso,
            };
            if (!attachPushedSignal(source.id, nextEntry, envelope.signal)) {
              safeRespond(envelope, { ok: false, code: 'aborted', error: '上报通道信号已取消。' });
              return;
            }
            pushedSources.set(source.id, nextEntry);

            const responsePayload = {
              ok: true,
              sourceId: source.id,
              count: itemsMap.size,
              ids: Array.from(itemsMap.keys()),
              skipped,
            };

            // Only a complete replacement can establish that an item was removed.
            const replaced = !skipped.length && prevEntry &&
              Array.from(prevEntry.itemsMap.keys()).some(id => !itemsMap.has(id));
            const needsStorageOrCheck = replaced || typeof envelope.persist === 'boolean' ||
              Boolean(prevEntry?.persist) || envelope.triggerCheck === true;
            if (!needsStorageOrCheck) {
              safeRespond(envelope, responsePayload);
              return;
            }

            void enqueue(async () => {
              if (!active) return;
              const storage = await readStorage();
              const prefix = `${EXTERNAL_ID_PREFIX}${source.id}:`;
              let storageChanged = !skipped.length && removeStagePreferences(
                storage, id => id.startsWith(prefix) && !itemsMap.has(id),
              );
              if (persist) {
                if (itemsMap.size > 0) {
                  storage.externalItems[source.id] = {
                    source,
                    updatedAt: nowIso,
                    items: Array.from(itemsMap.values()),
                  };
                } else {
                  delete storage.externalItems[source.id];
                }
                storageChanged = true;
              } else if (envelope.persist === false && Object.hasOwn(storage.externalItems, source.id)) {
                delete storage.externalItems[source.id];
                storageChanged = true;
              }
              if (storageChanged) {
                await writeStorage(storage);
              }
              if (envelope.triggerCheck === true) {
                const cfg = readMonitorConfig(getSavedConfig());
                await runCheck({ forceAlerts: cfg.notify.enabled });
              }
            }).then(
              () => safeRespond(envelope, responsePayload),
              err =>
                safeRespond(envelope, {
                  ok: false,
                  code: 'storage-error',
                  error: err instanceof Error ? err.message : '保存外部监控项失败。',
                }),
            );
            return;
          }

          if (action === 'upsert') {
            const rawList = Array.isArray(envelope.items)
              ? envelope.items
              : isObject(envelope.item)
                ? [envelope.item]
                : null;
            if (!rawList) {
              safeRespond(envelope, { ok: false, code: 'invalid-request', error: '缺少 item 或 items 参数。' });
              return;
            }
            if (envelope.signal?.aborted) {
              safeRespond(envelope, { ok: false, code: 'aborted', error: '上报通道信号已取消。' });
              return;
            }

            const prevEntry = pushedSources.get(source.id);
            const persist =
              typeof envelope.persist === 'boolean' ? envelope.persist : Boolean(prevEntry?.persist);
            const syncFn =
              typeof envelope.sync === 'function'
                ? envelope.sync
                : envelope.sync === null
                  ? null
                  : prevEntry?.sync || null;
            const syncIntervalMinutes =
              typeof envelope.syncIntervalMinutes === 'number' &&
              Number.isFinite(envelope.syncIntervalMinutes) &&
              envelope.syncIntervalMinutes > 0
                ? Math.min(1440, Math.max(1, Math.trunc(envelope.syncIntervalMinutes)))
                : prevEntry?.syncIntervalMinutes || null;

            const itemsMap = new Map(prevEntry?.itemsMap || []);
            const upsertedIds = [];
            const skipped = [];

            for (let i = 0; i < rawList.length; i++) {
              const norm = normalizeExternalReportedItem(rawList[i], source, {
                nowIso,
                canSync: Boolean(syncFn),
                persisted: persist,
                stale: false,
              });
              if (!norm.ok) {
                skipped.push({ index: i, error: norm.error });
                continue;
              }
              if (!itemsMap.has(norm.item.id) && itemsMap.size >= MAX_ITEMS_PER_SOURCE) {
                skipped.push({ index: i, error: `单来源最多上报 ${MAX_ITEMS_PER_SOURCE} 个监控项。` });
                continue;
              }
              itemsMap.set(norm.item.id, norm.item);
              upsertedIds.push(norm.item.id);
            }

            if (prevEntry && prevEntry.signal !== (envelope.signal ?? prevEntry.signal)) {
              clearPushedSource(source.id);
            }
            const nextEntry = {
              source,
              itemsMap,
              sync: syncFn,
              syncIntervalMinutes,
              signal: envelope.signal ?? prevEntry?.signal ?? null,
              abortCleanup: prevEntry?.abortCleanup || null,
              persist,
              updatedAt: nowIso,
            };
            if (envelope.signal && (!prevEntry || prevEntry.signal !== envelope.signal)) {
              if (!attachPushedSignal(source.id, nextEntry, envelope.signal)) {
                safeRespond(envelope, { ok: false, code: 'aborted', error: '上报通道信号已取消。' });
                return;
              }
            }
            pushedSources.set(source.id, nextEntry);

            const responsePayload = {
              ok: true,
              sourceId: source.id,
              count: itemsMap.size,
              ids: upsertedIds,
              skipped,
            };

            const needsStorageOrCheck = persist || envelope.persist === false || envelope.triggerCheck === true;
            if (!needsStorageOrCheck) {
              safeRespond(envelope, responsePayload);
              return;
            }

            void enqueue(async () => {
              if (!active) return;
              const storage = await readStorage();
              let storageChanged = false;
              if (persist) {
                storage.externalItems[source.id] = {
                  source,
                  updatedAt: nowIso,
                  items: Array.from(itemsMap.values()),
                };
                storageChanged = true;
              } else if (envelope.persist === false && Object.hasOwn(storage.externalItems, source.id)) {
                delete storage.externalItems[source.id];
                storageChanged = true;
              }
              if (storageChanged) {
                await writeStorage(storage);
              }
              if (envelope.triggerCheck === true) {
                const cfg = readMonitorConfig(getSavedConfig());
                await runCheck({ forceAlerts: cfg.notify.enabled });
              }
            }).then(
              () => safeRespond(envelope, responsePayload),
              err =>
                safeRespond(envelope, {
                  ok: false,
                  code: 'storage-error',
                  error: err instanceof Error ? err.message : '保存外部监控项失败。',
                }),
            );
            return;
          }

          if (action === 'remove') {
            const removeAll =
              envelope.all === true || (!Array.isArray(envelope.ids) && typeof envelope.id !== 'string');
            const targetIds = new Set();
            if (!removeAll) {
              const rawIds = Array.isArray(envelope.ids) ? envelope.ids : [envelope.id];
              for (const rawId of rawIds) {
                if (typeof rawId !== 'string' || !rawId.trim()) continue;
                const trimmed = rawId.trim();
                const prefix = `${EXTERNAL_ID_PREFIX}${source.id}:`;
                const full = trimmed.startsWith(prefix)
                  ? trimmed
                  : makeExternalItemId(source.id, trimmed);
                if (full) targetIds.add(full);
              }
            }

            const prevEntry = pushedSources.get(source.id);
            const removed = [];
            if (prevEntry) {
              if (removeAll) {
                removed.push(...prevEntry.itemsMap.keys());
                clearPushedSource(source.id);
              } else {
                for (const id of targetIds) {
                  if (prevEntry.itemsMap.delete(id)) {
                    removed.push(id);
                  }
                }
                if (prevEntry.itemsMap.size === 0) {
                  clearPushedSource(source.id);
                }
              }
            }

            void enqueue(async () => {
              if (!active) return;
              const storage = await readStorage();
              const prefix = `${EXTERNAL_ID_PREFIX}${source.id}:`;
              const preferencesChanged = removeStagePreferences(
                storage, id => removeAll ? id.startsWith(prefix) : targetIds.has(id),
              );
              let changed = false;
              const bucket = storage.externalItems?.[source.id];
              if (bucket) {
                if (removeAll) {
                  for (const rawIt of bucket.items || []) {
                    const extId =
                      typeof rawIt.external?.externalId === 'string'
                        ? rawIt.external.externalId
                        : typeof rawIt.externalId === 'string'
                          ? rawIt.externalId
                          : rawIt.id;
                    const full = rawIt.id && isExternalItemId(rawIt.id) ? rawIt.id : makeExternalItemId(source.id, extId);
                    if (full && !removed.includes(full)) removed.push(full);
                  }
                  delete storage.externalItems[source.id];
                  changed = true;
                } else {
                  const kept = [];
                  for (const rawIt of bucket.items || []) {
                    const extId =
                      typeof rawIt.external?.externalId === 'string'
                        ? rawIt.external.externalId
                        : typeof rawIt.externalId === 'string'
                          ? rawIt.externalId
                          : rawIt.id;
                    const full = rawIt.id && isExternalItemId(rawIt.id) ? rawIt.id : makeExternalItemId(source.id, extId);
                    if (targetIds.has(full)) {
                      if (!removed.includes(full)) removed.push(full);
                      changed = true;
                    } else {
                      kept.push(rawIt);
                    }
                  }
                  if (changed) {
                    if (kept.length > 0) {
                      storage.externalItems[source.id] = { ...bucket, updatedAt: nowIso, items: kept };
                    } else {
                      delete storage.externalItems[source.id];
                    }
                  }
                }
              }
              if (changed || preferencesChanged) {
                await writeStorage(storage);
              }
            }).then(
              () => safeRespond(envelope, { ok: true, sourceId: source.id, removed }),
              err =>
                safeRespond(envelope, {
                  ok: false,
                  code: 'storage-error',
                  error: err instanceof Error ? err.message : '移除外部监控项失败。',
                }),
            );
            return;
          }

          safeRespond(envelope, { ok: false, code: 'invalid-request', error: `不支持的操作类型：${action}` });
        };

        const { externalOverrides, externalItems } = await readStorage();
        externalState = { items: [], externalOverrides, externalItems };
        reportChannel.subscribe(handleReportEnvelope);

        try {
          channel(MONITOR_READY_CHANNEL).publish({
            version: 1,
            ready: true,
            pluginId: manifest.id,
            pluginVersion: manifest.version,
          });
        } catch {
          /* Ignore ready broadcast errors. */
        }

        scheduleTimer();
        if (dependencies.autoCheckOnMount !== false) {
          const initialCfg = readMonitorConfig(getSavedConfig());
          void enqueue(() => runCheck({ forceAlerts: initialCfg.notify.enabled }));
        }

        let cleaned = false;
        cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          active = false;
          reportChannel.unsubscribe(handleReportEnvelope);
          for (const srcId of [...pushedSources.keys()]) {
            clearPushedSource(srcId);
          }
          sourceLastAutoSyncMs.clear();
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
