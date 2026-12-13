import { channel } from 'node:diagnostics_channel';
import { getAiProviderSpec } from './ai.mjs';
import {
  CYCLES,
  normalizeAiSnapshot,
  normalizeBalanceThresholdsInput,
  normalizeQuotaThresholdsInput,
  normalizeRemindDaysInput,
  normalizeSubscriptionSnapshot,
  normalizeTrafficThresholdsInput,
  parseCalendarDate,
  safeHttpUrl,
  validateNotifyProfilesInput,
  validateQuotaAlertWindowsInput,
} from './core.mjs';

export const MONITOR_REPORT_CHANNEL = 'startpage.ext-monitor.report.v1';
export const MONITOR_SOURCES_CHANNEL = 'startpage.ext-monitor.sources.v1';
export const MONITOR_ENABLED_CHANNEL = 'startpage.ext-monitor.enabled.v1';
export const MONITOR_READY_CHANNEL = 'startpage.ext-monitor.ready.v1';
export const EXTERNAL_ID_PREFIX = 'ext:';
export const MAX_ITEMS_PER_SOURCE = 100;
export const MAX_TOTAL_EXTERNAL_ITEMS = 500;

const SOURCE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const EXTERNAL_ITEM_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/;
const KIND_SLUG_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const AI_PROVIDER_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/;
const METRIC_KEY_RE = /^[a-zA-Z0-9._-]{1,40}$/;

const VALID_CUSTOM_STATUSES = new Set(['normal', 'warning', 'critical', 'expired']);
const VALID_METRIC_STATUSES = new Set(['normal', 'warning', 'critical', 'exhausted']);
const VALID_ALERT_LEVELS = new Set(['warning', 'critical', 'expired']);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function trimStr(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function isExternalItemId(id) {
  return typeof id === 'string' && id.startsWith(EXTERNAL_ID_PREFIX);
}

export function normalizeSourceMeta(rawSource) {
  if (typeof rawSource === 'string') {
    const id = rawSource.trim();
    if (!SOURCE_ID_RE.test(id)) return null;
    return { id, name: id.slice(0, 60), pluginId: '' };
  }
  if (!isObject(rawSource)) return null;
  const rawId = typeof rawSource.id === 'string' ? rawSource.id.trim() : '';
  if (!SOURCE_ID_RE.test(rawId)) return null;
  const name = trimStr(rawSource.name, 60) || rawId.slice(0, 60);
  const rawPluginId = typeof rawSource.pluginId === 'string' ? rawSource.pluginId.trim() : '';
  const pluginId = rawPluginId && SOURCE_ID_RE.test(rawPluginId) ? rawPluginId : '';
  return { id: rawId, name, pluginId };
}

export function makeExternalItemId(sourceId, externalId) {
  const src = typeof sourceId === 'string' ? sourceId.trim() : '';
  const ext = typeof externalId === 'string' ? externalId.trim() : '';
  if (!SOURCE_ID_RE.test(src) || !EXTERNAL_ITEM_ID_RE.test(ext)) return '';
  return `${EXTERNAL_ID_PREFIX}${src}:${ext}`;
}

export function parseExternalItemId(fullId) {
  if (!isExternalItemId(fullId)) return null;
  const rest = fullId.slice(EXTERNAL_ID_PREFIX.length);
  const colonIdx = rest.indexOf(':');
  if (colonIdx <= 0) return null;
  const sourceId = rest.slice(0, colonIdx);
  const externalId = rest.slice(colonIdx + 1);
  if (!SOURCE_ID_RE.test(sourceId) || !EXTERNAL_ITEM_ID_RE.test(externalId)) return null;
  return { sourceId, externalId };
}

function normalizeIsoTimestamp(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function normalizeHero(raw) {
  if (!isObject(raw)) return null;
  const value = trimStr(raw.value, 24);
  const unit = trimStr(raw.unit, 24);
  const compact = trimStr(raw.compact, 32);
  if (!value && !unit && !compact) return null;
  return { value, unit, compact };
}

function normalizeMetrics(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const entry of rawList) {
    if (out.length >= 8) break;
    if (!isObject(entry)) continue;
    const label = trimStr(entry.label, 40);
    if (!label) continue;
    const rawKey = typeof entry.key === 'string' ? entry.key.trim() : '';
    const key = rawKey && METRIC_KEY_RE.test(rawKey) ? rawKey : `m-${out.length + 1}`;
    const value = trimStr(entry.value, 60);
    const sub = trimStr(entry.sub, 60);
    const percent =
      typeof entry.percent === 'number' && Number.isFinite(entry.percent)
        ? Math.round(clamp(entry.percent, 0, 100) * 10) / 10
        : null;
    const rawStatus = typeof entry.status === 'string' ? entry.status.trim().toLowerCase() : '';
    const status = VALID_METRIC_STATUSES.has(rawStatus) ? rawStatus : 'normal';
    out.push({ key, label, value, sub, percent, status });
  }
  return out;
}

function normalizeFields(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const entry of rawList) {
    if (out.length >= 8) break;
    if (!isObject(entry)) continue;
    const label = trimStr(entry.label, 32);
    const value = trimStr(entry.value, 200);
    if (!label || !value) continue;
    const copyValue = trimStr(entry.copyValue, 512);
    out.push({
      label,
      value,
      full: entry.full === true,
      mono: entry.mono === true,
      ...(copyValue ? { copyValue } : {}),
      warn: entry.warn === true,
    });
  }
  return out;
}

function normalizeSyncState(raw) {
  if (!isObject(raw)) return null;
  const lastSyncAt = normalizeIsoTimestamp(raw.lastSyncAt);
  const lastSyncOk = typeof raw.lastSyncOk === 'boolean' ? raw.lastSyncOk : null;
  const lastSyncError = trimStr(raw.lastSyncError, 300);
  const consecutiveFailures =
    typeof raw.consecutiveFailures === 'number' && Number.isFinite(raw.consecutiveFailures) && raw.consecutiveFailures >= 0
      ? Math.trunc(raw.consecutiveFailures)
      : 0;
  if (lastSyncAt === null && lastSyncOk === null && !lastSyncError && consecutiveFailures === 0) {
    return null;
  }
  return { lastSyncAt, lastSyncOk, lastSyncError, consecutiveFailures };
}

function normalizeCustomAlerts(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const entry of rawList) {
    if (out.length >= 10) break;
    if (!isObject(entry)) continue;
    const key = trimStr(entry.key, 80);
    const message = trimStr(entry.message, 300);
    if (!key || !message || seen.has(key)) continue;
    seen.add(key);
    const rawLevel = typeof entry.level === 'string' ? entry.level.trim().toLowerCase() : '';
    const level = VALID_ALERT_LEVELS.has(rawLevel) ? rawLevel : 'warning';
    const tag = trimStr(entry.tag, 24);
    const title = trimStr(entry.title, 100);
    out.push({ key, level, tag, title, message });
  }
  return out;
}

/** Normalizes and validates a single externally reported monitor item. */
export function normalizeExternalReportedItem(
  raw,
  sourceMeta,
  { nowIso = new Date().toISOString(), canSync = false, persisted = false, stale = false } = {},
) {
  const source = normalizeSourceMeta(sourceMeta);
  if (!source) {
    return { ok: false, error: '外部监控来源标识无效。' };
  }
  if (!isObject(raw)) {
    return { ok: false, error: '外部监控项参数格式无效。' };
  }

  let externalId =
    typeof raw.externalId === 'string'
      ? raw.externalId.trim()
      : typeof raw.id === 'string'
        ? raw.id.trim()
        : '';
  const prefix = `${EXTERNAL_ID_PREFIX}${source.id}:`;
  if (externalId.startsWith(prefix)) {
    externalId = externalId.slice(prefix.length).trim();
  }
  if (!externalId || !EXTERNAL_ITEM_ID_RE.test(externalId)) {
    return { ok: false, error: '外部监控项 ID 无效。' };
  }
  const id = makeExternalItemId(source.id, externalId);

  const rawKind = typeof raw.kind === 'string' ? raw.kind.trim() : '';
  const kind = rawKind || 'manual';
  if (kind !== 'manual' && kind !== 'subscription' && kind !== 'ai' && !KIND_SLUG_RE.test(kind)) {
    return { ok: false, error: `监控种类标识无效：${kind}` };
  }
  const kindLabel = trimStr(raw.kindLabel, 40);
  const badge = trimStr(raw.badge, 24);

  const name = trimStr(raw.name, 120);
  if (!name) {
    return { ok: false, error: '外部监控项缺少名称。' };
  }

  const cycle = Object.hasOwn(CYCLES, raw.cycle) ? raw.cycle : 'none';

  let expireDate = '';
  const rawExpire = typeof raw.expireDate === 'string' ? raw.expireDate.trim() : '';
  if (rawExpire) {
    const parsedDate = parseCalendarDate(rawExpire);
    if (!parsedDate) {
      return { ok: false, error: '到期日期格式无效，应为 YYYY-MM-DD。' };
    }
    expireDate = parsedDate.key;
  }

  const price = trimStr(raw.price, 60);
  const remindResult = normalizeRemindDaysInput(raw.remindDays);
  if (!remindResult.ok) return remindResult;

  const notifyProfilesResult = validateNotifyProfilesInput(raw);
  if (!notifyProfilesResult.ok) return notifyProfilesResult;

  const rawRenew =
    typeof raw.renewUrl === 'string' && raw.renewUrl.trim()
      ? raw.renewUrl.trim()
      : typeof raw.actionUrl === 'string'
        ? raw.actionUrl.trim()
        : '';
  let renewUrl = '';
  if (rawRenew) {
    renewUrl = safeHttpUrl(rawRenew);
    if (!renewUrl) {
      return { ok: false, error: '续费/操作链接仅支持 http:// 或 https:// 地址。' };
    }
  }
  const actionLabel = trimStr(raw.actionLabel, 32);

  const note = trimStr(raw.note, 1000);
  const enabled = raw.enabled !== false;

  const item = {
    id,
    kind,
    ...(kindLabel ? { kindLabel } : {}),
    ...(badge ? { badge } : {}),
    name,
    expireDate,
    cycle,
    price,
    remindDays: remindResult.value,
    notifyProfiles: notifyProfilesResult.value,
    renewUrl,
    ...(actionLabel ? { actionLabel } : {}),
    note,
    enabled,
  };

  if (kind === 'subscription') {
    const rawSubUrl = typeof raw.subscriptionUrl === 'string' ? raw.subscriptionUrl.trim() : '';
    let subscriptionUrl = '';
    if (rawSubUrl) {
      if (rawSubUrl.length > 2048) {
        return { ok: false, error: '订阅链接长度不能超过 2048 个字符。' };
      }
      subscriptionUrl = safeHttpUrl(rawSubUrl);
      if (!subscriptionUrl) {
        return { ok: false, error: '订阅链接仅支持 http:// 或 https:// 地址。' };
      }
    }
    const rawUa = typeof raw.subscriptionUserAgent === 'string' ? raw.subscriptionUserAgent.trim() : '';
    if (rawUa.length > 200 || /[\r\n]/.test(rawUa)) {
      return { ok: false, error: '订阅 User-Agent 无效。' };
    }
    const trafficResult = normalizeTrafficThresholdsInput(raw.trafficRemindPercents);
    if (!trafficResult.ok) return trafficResult;

    const subscription = isObject(raw.subscription) ? normalizeSubscriptionSnapshot(raw.subscription) : null;
    if (!item.expireDate && subscription?.expireTimestamp > 0) {
      const d = new Date(subscription.expireTimestamp * 1000);
      if (!Number.isNaN(d.getTime())) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        item.expireDate = `${y}-${m}-${day}`;
      }
    }

    item.subscriptionUrl = subscriptionUrl;
    item.subscriptionUserAgent = rawUa;
    item.trafficRemindPercents = trafficResult.value;
    if (subscription) item.subscription = subscription;
  } else if (kind === 'ai') {
    const rawProvider =
      typeof raw.aiProvider === 'string' && raw.aiProvider.trim()
        ? raw.aiProvider.trim()
        : typeof raw.ai?.provider === 'string' && raw.ai.provider.trim()
          ? raw.ai.provider.trim()
          : 'custom-ai';
    if (!AI_PROVIDER_SLUG_RE.test(rawProvider)) {
      return { ok: false, error: 'AI 平台标识无效。' };
    }
    const knownSpec = getAiProviderSpec(rawProvider);
    const aiProviderLabel =
      trimStr(raw.aiProviderLabel, 40) ||
      trimStr(raw.ai?.providerLabel, 40) ||
      knownSpec?.label ||
      rawProvider;

    const rawKey = typeof raw.aiApiKey === 'string' ? raw.aiApiKey.trim() : '';
    if (rawKey.length > 512 || /[\r\n]/.test(rawKey)) {
      return { ok: false, error: 'API Key 格式无效。' };
    }

    const balResult = normalizeBalanceThresholdsInput(raw.aiBalanceRemindThresholds);
    if (!balResult.ok) return balResult;
    const quotaResult = normalizeQuotaThresholdsInput(raw.aiQuotaRemindPercents);
    if (!quotaResult.ok) return quotaResult;
    const winResult = validateQuotaAlertWindowsInput(raw.aiQuotaAlertWindows, { allowCustomWindows: true });
    if (!winResult.ok) return winResult;

    const ai = isObject(raw.ai)
      ? normalizeAiSnapshot({
          provider: rawProvider,
          providerLabel: aiProviderLabel,
          ...raw.ai,
        })
      : null;

    const aiMode =
      raw.aiMode === 'quota' || raw.aiMode === 'balance'
        ? raw.aiMode
        : ai?.mode || knownSpec?.mode || 'balance';

    item.aiProvider = rawProvider;
    item.aiProviderLabel = aiProviderLabel;
    item.aiMode = aiMode;
    item.aiApiKey = rawKey;
    item.aiBalanceRemindThresholds = balResult.value;
    item.aiQuotaRemindPercents = quotaResult.value;
    item.aiQuotaAlertWindows = winResult.value;
    if (ai) item.ai = ai;
  }

  const rawCustomStatus = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';
  const customStatus = VALID_CUSTOM_STATUSES.has(rawCustomStatus) ? rawCustomStatus : '';
  const customStatusText = trimStr(raw.statusText, 120);
  const hero = normalizeHero(raw.hero);
  const customProgress =
    typeof raw.progress === 'number' && Number.isFinite(raw.progress)
      ? clamp(raw.progress, 0, 1)
      : null;
  const progressLabel = trimStr(raw.progressLabel, 40);
  const progressValueText = trimStr(raw.progressValueText, 32);
  const customSortScore =
    typeof raw.sortScore === 'number' && Number.isFinite(raw.sortScore)
      ? clamp(raw.sortScore, 0, 1000)
      : null;
  const metrics = normalizeMetrics(raw.metrics);
  const fields = normalizeFields(raw.fields);
  const sync = normalizeSyncState(raw.sync);
  const customAlerts = normalizeCustomAlerts(raw.alerts);

  if (customStatus) item.customStatus = customStatus;
  if (customStatusText) item.customStatusText = customStatusText;
  if (hero) item.hero = hero;
  if (raw.cardData !== undefined) item.cardData = raw.cardData;
  if (customProgress !== null) item.customProgress = customProgress;
  if (progressLabel) item.progressLabel = progressLabel;
  if (progressValueText) item.progressValueText = progressValueText;
  if (customSortScore !== null) item.customSortScore = customSortScore;
  if (metrics.length > 0) item.metrics = metrics;
  if (fields.length > 0) item.fields = fields;
  if (sync) item.sync = sync;
  if (customAlerts.length > 0) item.customAlerts = customAlerts;

  item.external = {
    sourceId: source.id,
    sourceName: source.name,
    sourcePluginId: source.pluginId,
    externalId,
    canSync: Boolean(canSync),
    persisted: Boolean(persisted),
    stale: Boolean(stale),
    reportedAt: normalizeIsoTimestamp(nowIso) || new Date().toISOString(),
  };

  return { ok: true, item };
}

function normalizeSourceAdapter(rawAdapter) {
  if (!isObject(rawAdapter)) return null;
  if (rawAdapter.signal?.aborted) return null;
  const source = normalizeSourceMeta(rawAdapter.source ?? rawAdapter);
  if (!source) return null;
  const hasGetItems = typeof rawAdapter.getItems === 'function';
  const hasItems = Array.isArray(rawAdapter.items);
  if (!hasGetItems && !hasItems) return null;
  const sync = typeof rawAdapter.sync === 'function' ? rawAdapter.sync : null;
  const syncIntervalMinutes =
    typeof rawAdapter.syncIntervalMinutes === 'number' &&
    Number.isFinite(rawAdapter.syncIntervalMinutes) &&
    rawAdapter.syncIntervalMinutes > 0
      ? Math.min(1440, Math.max(1, Math.trunc(rawAdapter.syncIntervalMinutes)))
      : null;
  return {
    source,
    getItems: hasGetItems ? rawAdapter.getItems : () => rawAdapter.items,
    sync,
    syncIntervalMinutes,
    signal: rawAdapter.signal || null,
  };
}

/** Queries active pull-based external monitor source adapters via diagnostics_channel. */
export function queryExternalSources() {
  const ch = channel(MONITOR_SOURCES_CHANNEL);
  const map = new Map();
  if (!ch.hasSubscribers) return [];
  try {
    ch.publish({
      version: 1,
      provide(rawAdapter) {
        try {
          const adapter = normalizeSourceAdapter(rawAdapter);
          if (adapter && !map.has(adapter.source.id)) {
            map.set(adapter.source.id, adapter);
          }
        } catch {
          /* External source registration errors must not escape channel collection. */
        }
      },
    });
  } catch {
    /* Ignore source channel errors. */
  }
  return Array.from(map.values());
}
