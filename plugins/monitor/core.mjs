import { maskSubscriptionUrl } from './subscription.mjs';
import {
  AI_PROVIDERS,
  AI_QUOTA_WINDOW_LABELS,
  AI_QUOTA_WINDOW_ORDER,
  DEFAULT_AI_BALANCE_REMIND_THRESHOLDS,
  DEFAULT_AI_QUOTA_ALERT_WINDOWS,
  DEFAULT_AI_QUOTA_REMIND_PERCENTS,
  getAiProviderSpec,
  listAiProviderSpecs,
  maskApiKey,
} from './ai.mjs';

export const DEFAULT_REMIND_DAYS = Object.freeze([30, 7, 3, 1, 0]);
export const DEFAULT_TRAFFIC_REMIND_PERCENTS = Object.freeze([80, 90, 95]);
export const SYNC_FAILURE_ALERT_THRESHOLD = 3;

export const ITEM_KINDS = Object.freeze({
  manual: '手动到期',
  subscription: '节点订阅',
  ai: 'AI 订阅',
});

export const NOTIFY_PRESET_LABELS = Object.freeze({
  resend: '邮件 · Resend',
  brevo: '邮件 · Brevo',
  postmark: '邮件 · Postmark',
  feishu: '飞书机器人',
  dingtalk: '钉钉机器人',
  wecom: '企业微信机器人',
  slack: 'Slack',
  discord: 'Discord',
  'generic-json': '通用 Webhook · JSON',
  'generic-text': '通用 Webhook · 文本',
  'push-lite': 'AstrBot Push Lite',
});

export const CYCLES = Object.freeze({
  none: { label: '一次性', months: 0 },
  monthly: { label: '月付', months: 1 },
  quarterly: { label: '季付', months: 3 },
  semiannual: { label: '半年付', months: 6 },
  yearly: { label: '年付', months: 12 },
});

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function formatCalendarKey(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

/** Strictly parses YYYY-MM-DD calendar date without timezone shift. */
export function parseCalendarDate(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day, key: formatCalendarKey(year, month, day) };
}

export function formatLocalDate(nowMs = Date.now()) {
  const date = new Date(nowMs);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return {
    year,
    month,
    day,
    key: formatCalendarKey(year, month, day),
    hour: date.getHours(),
    dayOfWeek: date.getDay(),
  };
}

export function diffCalendarDays(fromDate, toDate) {
  const fromUtc = Date.UTC(fromDate.year, fromDate.month - 1, fromDate.day);
  const toUtc = Date.UTC(toDate.year, toDate.month - 1, toDate.day);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

/** Shifts calendar date by deltaMonths with end-of-month clamping. */
export function shiftCalendarMonths(date, deltaMonths) {
  const totalMonths = date.year * 12 + (date.month - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (((totalMonths % 12) + 12) % 12) + 1;
  const nextDay = Math.min(date.day, daysInMonth(nextYear, nextMonth));
  return {
    year: nextYear,
    month: nextMonth,
    day: nextDay,
    key: formatCalendarKey(nextYear, nextMonth, nextDay),
  };
}

export function advanceExpireDate(expireDateStr, cycle) {
  const parsed = parseCalendarDate(expireDateStr);
  if (!parsed) return null;
  const spec = CYCLES[cycle];
  if (!spec || spec.months <= 0) return null;
  return shiftCalendarMonths(parsed, spec.months).key;
}

export function parseRemindDays(raw, fallback = DEFAULT_REMIND_DAYS) {
  const fallbackCopy = [...fallback];
  if (raw === undefined || raw === null) return fallbackCopy;
  if (Array.isArray(raw)) {
    const parsed = raw
      .map(n => (typeof n === 'number' ? Math.trunc(n) : Number.parseInt(String(n), 10)))
      .filter(n => Number.isFinite(n) && n >= 0 && n <= 3650);
    if (parsed.length === 0) return fallbackCopy;
    return [...new Set(parsed)].sort((a, b) => b - a);
  }
  if (typeof raw !== 'string') return fallbackCopy;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackCopy;
  const tokens = trimmed.split(/[\s,，、;；]+/).filter(Boolean);
  const parsed = [];
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) continue;
    const value = Number.parseInt(token, 10);
    if (Number.isFinite(value) && value >= 0 && value <= 3650) {
      parsed.push(value);
    }
  }
  if (parsed.length === 0) return fallbackCopy;
  return [...new Set(parsed)].sort((a, b) => b - a);
}

export function parseTrafficThresholds(raw, fallback = DEFAULT_TRAFFIC_REMIND_PERCENTS) {
  const fallbackCopy = [...fallback];
  if (raw === undefined || raw === null) return fallbackCopy;
  if (Array.isArray(raw)) {
    const parsed = raw
      .map(n => (typeof n === 'number' ? Math.trunc(n) : Number.parseInt(String(n), 10)))
      .filter(n => Number.isFinite(n) && n >= 1 && n <= 100);
    if (parsed.length === 0) return fallbackCopy;
    return [...new Set(parsed)].sort((a, b) => a - b);
  }
  if (typeof raw !== 'string') return fallbackCopy;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackCopy;
  const tokens = trimmed.split(/[\s,，、;；%]+/).filter(Boolean);
  const parsed = [];
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) continue;
    const value = Number.parseInt(token, 10);
    if (Number.isFinite(value) && value >= 1 && value <= 100) {
      parsed.push(value);
    }
  }
  if (parsed.length === 0) return fallbackCopy;
  return [...new Set(parsed)].sort((a, b) => a - b);
}

export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '未知';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  const decimals = val >= 100 ? 0 : val >= 10 ? 1 : 2;
  return `${Number(val.toFixed(decimals))} ${units[idx]}`;
}

export function formatCurrencyAmount(amount, currency = 'CNY') {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '未知';
  const cur = typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : 'CNY';
  const numStr =
    amount > 0 && amount < 0.01
      ? Number(amount.toFixed(4)).toString()
      : amount.toFixed(2);
  if (cur === 'CNY' || cur === 'RMB') return `¥${numStr}`;
  if (cur === 'USD') return `$${numStr}`;
  if (cur === 'EUR') return `€${numStr}`;
  return `${numStr} ${cur}`;
}

export function formatResetCountdown(resetsAtIso, nowMs = Date.now()) {
  if (typeof resetsAtIso !== 'string' || !resetsAtIso.trim()) {
    return { text: '', compact: '' };
  }
  const targetMs = Date.parse(resetsAtIso.trim());
  if (!Number.isFinite(targetMs)) {
    return { text: '', compact: '' };
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 60_000) {
    return { text: '即将重置', compact: '即将重置' };
  }
  const totalMinutes = Math.ceil(diffMs / 60_000);
  if (totalMinutes < 60) {
    return { text: `${totalMinutes}分钟后重置`, compact: `${totalMinutes}m后重置` };
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return {
      text: remMinutes > 0 ? `${totalHours}小时${remMinutes}分后重置` : `${totalHours}小时后重置`,
      compact: `${totalHours}h后重置`,
    };
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return {
    text: remHours > 0 ? `${days}天${remHours}小时后重置` : `${days}天后重置`,
    compact: `${days}d后重置`,
  };
}

export function parseBalanceThresholds(raw, fallback = DEFAULT_AI_BALANCE_REMIND_THRESHOLDS) {
  const fallbackCopy = [...fallback];
  if (raw === undefined || raw === null) return fallbackCopy;
  if (Array.isArray(raw)) {
    const parsed = raw
      .map(n => (typeof n === 'number' ? n : Number.parseFloat(String(n))))
      .filter(n => Number.isFinite(n) && n >= 0 && n <= 1_000_000)
      .map(n => Math.round(n * 10_000) / 10_000);
    if (parsed.length === 0) return fallbackCopy;
    return [...new Set(parsed)].sort((a, b) => b - a);
  }
  if (typeof raw !== 'string') return fallbackCopy;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackCopy;
  const tokens = trimmed.split(/[\s,，、;；¥$]+/).filter(Boolean);
  const parsed = [];
  for (const token of tokens) {
    if (!/^\d+(?:\.\d{1,4})?$/.test(token)) continue;
    const value = Number.parseFloat(token);
    if (Number.isFinite(value) && value >= 0 && value <= 1_000_000) {
      parsed.push(Math.round(value * 10_000) / 10_000);
    }
  }
  if (parsed.length === 0) return fallbackCopy;
  return [...new Set(parsed)].sort((a, b) => b - a);
}

export function parseQuotaThresholds(raw, fallback = DEFAULT_AI_QUOTA_REMIND_PERCENTS) {
  return parseTrafficThresholds(raw, fallback);
}

export function normalizeQuotaAlertWindows(raw, fallback = DEFAULT_AI_QUOTA_ALERT_WINDOWS) {
  if (!Array.isArray(raw)) return [...fallback];
  const validSet = new Set();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const key = entry.trim();
    if (AI_QUOTA_WINDOW_ORDER.includes(key)) {
      validSet.add(key);
    }
  }
  const ordered = AI_QUOTA_WINDOW_ORDER.filter(w => validSet.has(w));
  return ordered.length > 0 ? ordered : [...fallback];
}

export function safeHttpUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

function normalizeIntListInput(raw, { min, max, sortDir, errMsg, stripPercent = false }) {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  const splitRegex = stripPercent ? /[\s,，、;；%]+/ : /[\s,，、;；]+/;
  let tokens;
  if (Array.isArray(raw)) {
    if (raw.length === 0) return { ok: true, value: '' };
    tokens = raw.map(t => String(t).trim()).filter(Boolean);
    if (tokens.length === 0) return { ok: true, value: '' };
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: '' };
    tokens = trimmed.split(splitRegex).filter(Boolean);
    if (tokens.length === 0) return { ok: true, value: '' };
  } else {
    return { ok: false, error: errMsg };
  }

  const parsed = [];
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) {
      return { ok: false, error: errMsg };
    }
    const value = Number.parseInt(token, 10);
    if (!Number.isFinite(value) || value < min || value > max) {
      return { ok: false, error: errMsg };
    }
    parsed.push(value);
  }
  const unique = [...new Set(parsed)].sort((a, b) => (sortDir === 'asc' ? a - b : b - a));
  return { ok: true, value: unique.join(',') };
}

export function normalizeRemindDaysInput(raw) {
  return normalizeIntListInput(raw, {
    min: 0,
    max: 3650,
    sortDir: 'desc',
    errMsg: '提前提醒天数格式无效，请输入逗号分隔的非负整数（如 30,7,3,1,0）。',
  });
}

export function normalizeTrafficThresholdsInput(raw) {
  return normalizeIntListInput(raw, {
    min: 1,
    max: 100,
    sortDir: 'asc',
    stripPercent: true,
    errMsg: '流量预警阈值格式无效，请输入逗号分隔的 1–100 整数百分比（如 80,90,95）。',
  });
}

export function normalizeQuotaThresholdsInput(raw) {
  return normalizeIntListInput(raw, {
    min: 1,
    max: 100,
    sortDir: 'asc',
    stripPercent: true,
    errMsg: '配额预警阈值格式无效，请输入逗号分隔的 1–100 整数百分比（如 80,90,95）。',
  });
}

export function normalizeBalanceThresholdsInput(raw) {
  const errMsg = '低余额预警阈值格式无效，请输入逗号分隔的非负数字（如 10,5,1）。';
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  let tokens;
  if (Array.isArray(raw)) {
    if (raw.length === 0) return { ok: true, value: '' };
    tokens = raw.map(t => String(t).trim()).filter(Boolean);
    if (tokens.length === 0) return { ok: true, value: '' };
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: '' };
    tokens = trimmed.split(/[\s,，、;；¥$]+/).filter(Boolean);
    if (tokens.length === 0) return { ok: true, value: '' };
  } else {
    return { ok: false, error: errMsg };
  }

  const parsed = [];
  for (const token of tokens) {
    if (!/^\d+(?:\.\d{1,4})?$/.test(token)) {
      return { ok: false, error: errMsg };
    }
    const value = Number.parseFloat(token);
    if (!Number.isFinite(value) || value < 0 || value > 1_000_000) {
      return { ok: false, error: errMsg };
    }
    parsed.push(Math.round(value * 10_000) / 10_000);
  }
  const unique = [...new Set(parsed)].sort((a, b) => b - a);
  return { ok: true, value: unique.join(',') };
}

const QUOTA_WINDOW_KEY_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const CUSTOM_KIND_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const AI_PROVIDER_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/;

export function validateQuotaAlertWindowsInput(raw, { allowCustomWindows = false } = {}) {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: '配额告警窗口参数格式无效。' };
  }
  const seen = new Set();
  const extra = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') {
      return { ok: false, error: '配额告警窗口必须为文本。' };
    }
    const key = entry.trim();
    if (!key) continue;
    const isBuiltin = AI_QUOTA_WINDOW_ORDER.includes(key);
    if (!isBuiltin && (!allowCustomWindows || !QUOTA_WINDOW_KEY_RE.test(key))) {
      return { ok: false, error: `不支持的配额窗口：${key}` };
    }
    if (!seen.has(key)) {
      seen.add(key);
      if (!isBuiltin) extra.push(key);
    }
  }
  return { ok: true, value: [...AI_QUOTA_WINDOW_ORDER.filter(w => seen.has(w)), ...extra] };
}

function nonNegativeIntOrNull(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

export function normalizeSubscriptionSnapshot(raw) {
  if (!isObject(raw)) return null;
  const upload = nonNegativeIntOrNull(raw.upload);
  const download = nonNegativeIntOrNull(raw.download);
  const used =
    nonNegativeIntOrNull(raw.used) ??
    (upload !== null || download !== null ? (upload ?? 0) + (download ?? 0) : null);
  const total = nonNegativeIntOrNull(raw.total);
  const remaining =
    nonNegativeIntOrNull(raw.remaining) ??
    (total !== null && total > 0 && used !== null ? Math.max(0, total - used) : null);
  const expireTimestamp = nonNegativeIntOrNull(raw.expireTimestamp);
  const neverExpires = raw.neverExpires === true || expireTimestamp === 0;
  const profileWebPageUrl = safeHttpUrl(raw.profileWebPageUrl);
  const profileTitle = typeof raw.profileTitle === 'string' ? raw.profileTitle.trim().slice(0, 120) : '';
  const updateIntervalHours =
    typeof raw.updateIntervalHours === 'number' && Number.isFinite(raw.updateIntervalHours) && raw.updateIntervalHours > 0
      ? Math.min(720, Math.max(1, Math.trunc(raw.updateIntervalHours)))
      : null;
  const source = raw.source === 'header' || raw.source === 'body' ? raw.source : '';
  const lastSyncAt = typeof raw.lastSyncAt === 'string' && raw.lastSyncAt.trim() ? raw.lastSyncAt.trim() : null;
  const lastSyncOk = typeof raw.lastSyncOk === 'boolean' ? raw.lastSyncOk : null;
  const lastSyncError = typeof raw.lastSyncError === 'string' ? raw.lastSyncError.trim().slice(0, 300) : '';
  const consecutiveFailures =
    typeof raw.consecutiveFailures === 'number' && Number.isFinite(raw.consecutiveFailures) && raw.consecutiveFailures >= 0
      ? Math.trunc(raw.consecutiveFailures)
      : 0;

  return {
    upload,
    download,
    used,
    total,
    remaining,
    expireTimestamp,
    neverExpires,
    profileWebPageUrl,
    profileTitle,
    updateIntervalHours,
    source,
    lastSyncAt,
    lastSyncOk,
    lastSyncError,
    consecutiveFailures,
  };
}

function nonNegativeNumberOrNull(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 10_000) / 10_000;
}

export function normalizeAiSnapshot(raw) {
  if (!isObject(raw)) return null;
  const spec = getAiProviderSpec(raw.provider);
  const provider = spec ? spec.id : typeof raw.provider === 'string' ? raw.provider.trim() : '';
  const providerLabel =
    typeof raw.providerLabel === 'string' && raw.providerLabel.trim()
      ? raw.providerLabel.trim().slice(0, 40)
      : spec?.label || '';
  const mode =
    raw.mode === 'balance' || raw.mode === 'quota'
      ? raw.mode
      : spec?.mode || '';

  const lastSyncAt = typeof raw.lastSyncAt === 'string' && raw.lastSyncAt.trim() ? raw.lastSyncAt.trim() : null;
  const lastSyncOk = typeof raw.lastSyncOk === 'boolean' ? raw.lastSyncOk : null;
  const lastSyncError = typeof raw.lastSyncError === 'string' ? raw.lastSyncError.trim().slice(0, 300) : '';
  const consecutiveFailures =
    typeof raw.consecutiveFailures === 'number' && Number.isFinite(raw.consecutiveFailures) && raw.consecutiveFailures >= 0
      ? Math.trunc(raw.consecutiveFailures)
      : 0;

  let balances = [];
  if (Array.isArray(raw.balances)) {
    for (const entry of raw.balances) {
      if (!isObject(entry)) continue;
      const currency = typeof entry.currency === 'string' && entry.currency.trim() ? entry.currency.trim().toUpperCase() : 'CNY';
      const totalBalance = nonNegativeNumberOrNull(entry.totalBalance);
      const grantedBalance = nonNegativeNumberOrNull(entry.grantedBalance) ?? 0;
      const toppedUpBalance = nonNegativeNumberOrNull(entry.toppedUpBalance) ?? 0;
      if (totalBalance === null) continue;
      balances.push({
        currency,
        totalBalance,
        grantedBalance,
        toppedUpBalance,
      });
    }
  }

  const totalBalance = nonNegativeNumberOrNull(raw.totalBalance);
  const grantedBalance = nonNegativeNumberOrNull(raw.grantedBalance);
  const toppedUpBalance = nonNegativeNumberOrNull(raw.toppedUpBalance);
  const currency =
    typeof raw.currency === 'string' && raw.currency.trim()
      ? raw.currency.trim().toUpperCase()
      : balances[0]?.currency || 'CNY';
  const isAvailable = typeof raw.isAvailable === 'boolean' ? raw.isAvailable : null;

  let windows = null;
  if (isObject(raw.windows)) {
    const normalizedWindows = {};
    const windowKeys = [
      ...AI_QUOTA_WINDOW_ORDER.filter(k => Object.hasOwn(raw.windows, k)),
      ...Object.keys(raw.windows).filter(k => !AI_QUOTA_WINDOW_ORDER.includes(k)),
    ];
    for (const rawKey of windowKeys) {
      if (Object.keys(normalizedWindows).length >= 6) break;
      const winKey = typeof rawKey === 'string' ? rawKey.trim() : '';
      if (!winKey || !QUOTA_WINDOW_KEY_RE.test(winKey)) continue;
      const w = raw.windows[rawKey];
      if (!isObject(w)) continue;
      const pct = typeof w.percent === 'number' && Number.isFinite(w.percent) ? Math.round(clamp(w.percent, 0, 100) * 10) / 10 : null;
      if (pct === null) continue;
      const status = typeof w.status === 'string' && w.status.trim() ? w.status.trim().toLowerCase() : 'ok';
      const label = typeof w.label === 'string' && w.label.trim() ? w.label.trim().slice(0, 24) : '';
      let resetsAt = null;
      if (typeof w.resetsAt === 'string' && w.resetsAt.trim()) {
        const ms = Date.parse(w.resetsAt.trim());
        if (Number.isFinite(ms)) resetsAt = new Date(ms).toISOString();
      }
      normalizedWindows[winKey] = { ...(label ? { label } : {}), status, percent: pct, resetsAt };
    }
    if (Object.keys(normalizedWindows).length > 0) {
      windows = normalizedWindows;
    }
  }

  if (!provider && !mode && totalBalance === null && !windows && lastSyncAt === null && lastSyncOk === null) {
    return null;
  }

  return {
    provider,
    ...(providerLabel ? { providerLabel } : {}),
    mode,
    isAvailable,
    currency,
    totalBalance,
    grantedBalance,
    toppedUpBalance,
    balances,
    windows,
    lastSyncAt,
    lastSyncOk,
    lastSyncError,
    consecutiveFailures,
  };
}

const MAX_NOTIFY_PROFILES = 20;
const MAX_NOTIFY_PROFILE_LEN = 120;

export function normalizeNotifyProfiles(raw) {
  let source = raw;
  if (isObject(raw)) {
    source = raw.notifyProfiles !== undefined && raw.notifyProfiles !== null ? raw.notifyProfiles : raw.notifyProfile;
  }
  const list = Array.isArray(source) ? source : typeof source === 'string' ? [source] : [];
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    if (typeof entry !== 'string') continue;
    const name = entry.trim();
    if (!name || name.length > MAX_NOTIFY_PROFILE_LEN || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
    if (out.length >= MAX_NOTIFY_PROFILES) break;
  }
  return out;
}

export function validateNotifyProfilesInput(raw) {
  const hasArrayField = raw.notifyProfiles !== undefined && raw.notifyProfiles !== null;
  const source = hasArrayField ? raw.notifyProfiles : raw.notifyProfile;
  if (source === undefined || source === null || source === '') {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(source) && typeof source !== 'string') {
    return { ok: false, error: '通知渠道参数格式无效。' };
  }
  const entries = Array.isArray(source) ? source : [source];
  const seen = new Set();
  const out = [];
  for (const entry of entries) {
    if (typeof entry !== 'string') {
      return { ok: false, error: '通知渠道名称必须为文本。' };
    }
    const name = entry.trim();
    if (!name) continue;
    if (name.length > MAX_NOTIFY_PROFILE_LEN) {
      return { ok: false, error: `单个通知渠道名称不能超过 ${MAX_NOTIFY_PROFILE_LEN} 个字符。` };
    }
    if (!seen.has(name)) {
      seen.add(name);
      out.push(name);
      if (out.length > MAX_NOTIFY_PROFILES) {
        return { ok: false, error: `单个监控项最多选择 ${MAX_NOTIFY_PROFILES} 个通知渠道。` };
      }
    }
  }
  return { ok: true, value: out };
}

export function normalizeMonitorItem(raw, { existingId, existingItem, generateId } = {}) {
  if (!isObject(raw)) {
    return { ok: false, error: '监控项参数格式无效。' };
  }

  const kind = raw.kind === 'subscription' ? 'subscription' : raw.kind === 'ai' ? 'ai' : 'manual';

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) {
    return { ok: false, error: '请输入监控项名称。' };
  }
  if (name.length > 120) {
    return { ok: false, error: '监控项名称不能超过 120 个字符。' };
  }

  const cycle = Object.hasOwn(CYCLES, raw.cycle) ? raw.cycle : 'none';

  const rawExpire = typeof raw.expireDate === 'string' ? raw.expireDate.trim() : '';
  let expireDate = '';
  if (rawExpire) {
    const parsedDate = parseCalendarDate(rawExpire);
    if (!parsedDate) {
      return { ok: false, error: '到期日期格式无效，请使用有效的 YYYY-MM-DD 日期。' };
    }
    expireDate = parsedDate.key;
  } else if (kind === 'manual') {
    return { ok: false, error: '到期日期格式无效，请使用有效的 YYYY-MM-DD 日期。' };
  }

  let subscriptionUrl = '';
  let subscriptionUserAgent = '';
  let trafficRemindPercents = '';
  let subscription = null;

  let aiProvider = '';
  let aiApiKey = '';
  let aiBalanceRemindThresholds = '';
  let aiQuotaRemindPercents = '';
  let aiQuotaAlertWindows = [];
  let ai = null;

  if (kind === 'subscription') {
    const rawSubUrl = typeof raw.subscriptionUrl === 'string' ? raw.subscriptionUrl.trim() : '';
    if (rawSubUrl) {
      if (rawSubUrl.length > 2048) {
        return { ok: false, error: '订阅链接长度不能超过 2048 个字符。' };
      }
      subscriptionUrl = safeHttpUrl(rawSubUrl);
      if (!subscriptionUrl) {
        return { ok: false, error: '订阅链接仅支持 http:// 或 https:// 开头的有效地址。' };
      }
    } else if (existingItem?.kind === 'subscription' && existingItem.subscriptionUrl) {
      subscriptionUrl = existingItem.subscriptionUrl;
    } else {
      return { ok: false, error: '请输入有效的订阅链接（http:// 或 https:// 开头）。' };
    }

    const rawUa = typeof raw.subscriptionUserAgent === 'string' ? raw.subscriptionUserAgent.trim() : '';
    if (rawUa.length > 200) {
      return { ok: false, error: 'User-Agent 长度不能超过 200 个字符。' };
    }
    if (/[\r\n]/.test(rawUa)) {
      return { ok: false, error: 'User-Agent 不能包含换行符。' };
    }
    subscriptionUserAgent = rawUa;

    const trafficResult = normalizeTrafficThresholdsInput(raw.trafficRemindPercents);
    if (!trafficResult.ok) {
      return trafficResult;
    }
    trafficRemindPercents = trafficResult.value;

    const urlChanged = Boolean(
      existingItem?.kind === 'subscription' &&
      existingItem.subscriptionUrl &&
      existingItem.subscriptionUrl !== subscriptionUrl,
    );
    if (isObject(raw.subscription)) {
      subscription = normalizeSubscriptionSnapshot(raw.subscription);
    } else if (!urlChanged && isObject(existingItem?.subscription)) {
      subscription = normalizeSubscriptionSnapshot(existingItem.subscription);
    }
  } else if (kind === 'ai') {
    const rawProvider = typeof raw.aiProvider === 'string' ? raw.aiProvider.trim() : '';
    const spec = getAiProviderSpec(rawProvider);
    if (!spec) {
      const availableLabels = listAiProviderSpecs().map(s => s.label).join('、');
      return { ok: false, error: `请选择有效的 AI 平台（${availableLabels}）。` };
    }
    aiProvider = spec.id;

    const rawKey = typeof raw.aiApiKey === 'string' ? raw.aiApiKey.trim() : '';
    if (rawKey) {
      if (rawKey.length > 512) {
        return { ok: false, error: 'API Key 长度不能超过 512 个字符。' };
      }
      if (/[\r\n]/.test(rawKey)) {
        return { ok: false, error: 'API Key 不能包含换行符。' };
      }
      aiApiKey = rawKey;
    } else if (existingItem?.kind === 'ai' && existingItem.aiApiKey) {
      aiApiKey = existingItem.aiApiKey;
    } else {
      return { ok: false, error: '请输入有效的 API Key。' };
    }

    const balResult = normalizeBalanceThresholdsInput(raw.aiBalanceRemindThresholds);
    if (!balResult.ok) return balResult;
    aiBalanceRemindThresholds = balResult.value;

    const quotaResult = normalizeQuotaThresholdsInput(raw.aiQuotaRemindPercents);
    if (!quotaResult.ok) return quotaResult;
    aiQuotaRemindPercents = quotaResult.value;

    const winResult = validateQuotaAlertWindowsInput(raw.aiQuotaAlertWindows, {
      allowCustomWindows: spec.builtin !== true,
    });
    if (!winResult.ok) return winResult;
    aiQuotaAlertWindows = winResult.value;

    const aiChanged = Boolean(
      existingItem?.kind === 'ai' &&
      (existingItem.aiProvider !== aiProvider || (existingItem.aiApiKey && existingItem.aiApiKey !== aiApiKey)),
    );
    if (isObject(raw.ai)) {
      ai = normalizeAiSnapshot(raw.ai);
    } else if (!aiChanged && isObject(existingItem?.ai)) {
      ai = normalizeAiSnapshot(existingItem.ai);
    }
  }

  const price = typeof raw.price === 'string' ? raw.price.trim() : '';
  if (price.length > 60) {
    return { ok: false, error: '费用说明不能超过 60 个字符。' };
  }

  const remindResult = normalizeRemindDaysInput(raw.remindDays);
  if (!remindResult.ok) {
    return remindResult;
  }

  const notifyProfilesResult = validateNotifyProfilesInput(raw);
  if (!notifyProfilesResult.ok) {
    return notifyProfilesResult;
  }

  const rawUrl = typeof raw.renewUrl === 'string' ? raw.renewUrl.trim() : '';
  let renewUrl = '';
  if (rawUrl) {
    renewUrl = safeHttpUrl(rawUrl);
    if (!renewUrl) {
      return { ok: false, error: '续费链接仅支持 http:// 或 https:// 开头的有效地址。' };
    }
  }

  const note = typeof raw.note === 'string' ? raw.note.trim() : '';
  if (note.length > 1000) {
    return { ok: false, error: '备注长度不能超过 1000 个字符。' };
  }

  const resolvedExisting = typeof existingId === 'string' && existingId.trim() ? existingId.trim() : '';
  const resolvedRawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
  const id = resolvedExisting || resolvedRawId || (typeof generateId === 'function' ? String(generateId()) : '') || `item-${Date.now()}`;

  const item = {
    id,
    kind,
    name,
    expireDate,
    cycle,
    price,
    remindDays: remindResult.value,
    notifyProfiles: notifyProfilesResult.value,
    renewUrl,
    note,
    enabled: raw.enabled !== false,
  };

  if (kind === 'subscription') {
    item.subscriptionUrl = subscriptionUrl;
    item.subscriptionUserAgent = subscriptionUserAgent;
    item.trafficRemindPercents = trafficRemindPercents;
    if (subscription) item.subscription = subscription;
  } else if (kind === 'ai') {
    item.aiProvider = aiProvider;
    item.aiApiKey = aiApiKey;
    item.aiBalanceRemindThresholds = aiBalanceRemindThresholds;
    item.aiQuotaRemindPercents = aiQuotaRemindPercents;
    item.aiQuotaAlertWindows = aiQuotaAlertWindows;
    if (ai) item.ai = ai;
  }

  return { ok: true, item };
}

export function normalizeStoredItem(raw, fallbackId = '') {
  const item = isObject(raw) ? raw : {};
  const id =
    typeof item.id === 'string' && item.id.trim()
      ? item.id.trim()
      : typeof fallbackId === 'string' && fallbackId.trim()
        ? fallbackId.trim()
        : 'item-1';
  const kind = item.kind === 'subscription' ? 'subscription' : item.kind === 'ai' ? 'ai' : 'manual';
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  const cycle = Object.hasOwn(CYCLES, item.cycle) ? item.cycle : 'none';
  const expireDate = typeof item.expireDate === 'string' ? item.expireDate.trim() : '';
  const price = typeof item.price === 'string' ? item.price.trim() : '';

  let remindDays = '';
  if (typeof item.remindDays === 'string') {
    remindDays = item.remindDays.trim();
  } else if (Array.isArray(item.remindDays) && item.remindDays.length > 0) {
    const parsed = parseRemindDays(item.remindDays, []);
    if (parsed.length > 0) remindDays = parsed.join(',');
  }

  const renewUrl = typeof item.renewUrl === 'string' ? item.renewUrl.trim() : '';
  const note = typeof item.note === 'string' ? item.note.trim() : '';
  const enabled = item.enabled !== false;
  const notifyProfiles = normalizeNotifyProfiles(item);

  const out = {
    id,
    kind,
    name,
    expireDate,
    cycle,
    price,
    remindDays,
    notifyProfiles,
    renewUrl,
    note,
    enabled,
  };

  if (kind === 'subscription') {
    out.subscriptionUrl = safeHttpUrl(item.subscriptionUrl);
    out.subscriptionUserAgent =
      typeof item.subscriptionUserAgent === 'string' ? item.subscriptionUserAgent.trim().slice(0, 200) : '';
    let trafficRaw = '';
    if (typeof item.trafficRemindPercents === 'string') {
      trafficRaw = item.trafficRemindPercents.trim();
    } else if (Array.isArray(item.trafficRemindPercents) && item.trafficRemindPercents.length > 0) {
      trafficRaw = parseTrafficThresholds(item.trafficRemindPercents, []).join(',');
    }
    out.trafficRemindPercents = trafficRaw;
    const snap = normalizeSubscriptionSnapshot(item.subscription);
    if (snap) out.subscription = snap;
  } else if (kind === 'ai') {
    const rawProvider = typeof item.aiProvider === 'string' ? item.aiProvider.trim() : '';
    const spec = getAiProviderSpec(rawProvider);
    out.aiProvider = spec
      ? spec.id
      : rawProvider && AI_PROVIDER_SLUG_RE.test(rawProvider)
        ? rawProvider
        : 'deepseek';
    if (typeof item.aiProviderLabel === 'string' && item.aiProviderLabel.trim()) {
      out.aiProviderLabel = item.aiProviderLabel.trim().slice(0, 40);
    }
    out.aiApiKey = typeof item.aiApiKey === 'string' ? item.aiApiKey.trim().slice(0, 512) : '';
    let balRaw = '';
    if (typeof item.aiBalanceRemindThresholds === 'string') {
      balRaw = item.aiBalanceRemindThresholds.trim();
    } else if (Array.isArray(item.aiBalanceRemindThresholds) && item.aiBalanceRemindThresholds.length > 0) {
      balRaw = parseBalanceThresholds(item.aiBalanceRemindThresholds, []).join(',');
    }
    out.aiBalanceRemindThresholds = balRaw;
    let quotaRaw = '';
    if (typeof item.aiQuotaRemindPercents === 'string') {
      quotaRaw = item.aiQuotaRemindPercents.trim();
    } else if (Array.isArray(item.aiQuotaRemindPercents) && item.aiQuotaRemindPercents.length > 0) {
      quotaRaw = parseQuotaThresholds(item.aiQuotaRemindPercents, []).join(',');
    }
    out.aiQuotaRemindPercents = quotaRaw;
    out.aiQuotaAlertWindows = Array.isArray(item.aiQuotaAlertWindows)
      ? item.aiQuotaAlertWindows
          .filter(w => typeof w === 'string' && QUOTA_WINDOW_KEY_RE.test(w.trim()))
          .map(w => w.trim())
      : [];
    const aiSnap = normalizeAiSnapshot(item.ai);
    if (aiSnap) out.ai = aiSnap;
  }

  if (typeof item.createdAt === 'string' && item.createdAt.trim()) out.createdAt = item.createdAt.trim();
  if (typeof item.updatedAt === 'string' && item.updatedAt.trim()) out.updatedAt = item.updatedAt.trim();
  return out;
}

function evaluateTraffic(snapshot, trafficThresholds) {
  if (!snapshot) return null;
  const upload = snapshot.upload;
  const download = snapshot.download;
  const used = snapshot.used;
  const total = snapshot.total;
  const remaining = snapshot.remaining;

  if (used === null && total === null && remaining === null) {
    return null;
  }

  let usedPercent = null;
  let remainingPercent = null;
  let status = 'unknown';
  let urgencyRank = 3;

  if (total !== null && total > 0 && used !== null) {
    usedPercent = Math.round(clamp((used / total) * 1000, 0, 1000)) / 10;
    remainingPercent = Math.round(clamp(100 - usedPercent, 0, 100) * 10) / 10;
    const warnPct = trafficThresholds.length > 0 ? trafficThresholds[0] : 80;
    const critPct =
      trafficThresholds.length > 1
        ? trafficThresholds[trafficThresholds.length - 1]
        : Math.max(95, warnPct);

    if (used >= total) {
      status = 'exhausted';
      urgencyRank = 1;
    } else if (usedPercent >= Math.min(95, critPct) || usedPercent >= 95) {
      status = 'critical';
      urgencyRank = 1;
    } else if (usedPercent >= warnPct) {
      status = 'warning';
      urgencyRank = 2;
    } else {
      status = 'normal';
      urgencyRank = 3;
    }
  }

  let text = '';
  let compactText = '';
  if (total !== null && total > 0 && used !== null) {
    const pctText = `${Math.round(usedPercent)}%`;
    text = `已用 ${formatBytes(used)} / ${formatBytes(total)}（${pctText}）`;
    compactText = used >= total ? '流量用尽' : `剩 ${formatBytes(remaining ?? Math.max(0, total - used))}`;
  } else if (remaining !== null) {
    text = `剩余流量 ${formatBytes(remaining)}`;
    compactText = `剩 ${formatBytes(remaining)}`;
  } else if (used !== null) {
    text = `已用流量 ${formatBytes(used)}`;
    compactText = `已用 ${formatBytes(used)}`;
  }

  return {
    upload,
    download,
    used,
    total,
    remaining,
    usedPercent,
    remainingPercent,
    status,
    urgencyRank,
    text,
    compactText,
  };
}

function evaluateAi(
  snapshot,
  {
    provider = 'deepseek',
    balanceThresholds = DEFAULT_AI_BALANCE_REMIND_THRESHOLDS,
    quotaThresholds = DEFAULT_AI_QUOTA_REMIND_PERCENTS,
    nowMs = Date.now(),
  } = {},
) {
  if (!snapshot) return null;
  const spec = getAiProviderSpec(provider);
  const mode = snapshot.mode === 'quota' || snapshot.mode === 'balance' ? snapshot.mode : spec?.mode || 'balance';

  if (mode === 'balance') {
    if (snapshot.totalBalance === null && snapshot.isAvailable === null) return null;
    const currency = snapshot.currency || 'CNY';
    const totalBalance = snapshot.totalBalance ?? 0;
    const grantedBalance = snapshot.grantedBalance ?? 0;
    const toppedUpBalance = snapshot.toppedUpBalance ?? 0;
    const isAvailable = snapshot.isAvailable !== false;
    const fmt = formatCurrencyAmount(totalBalance, currency);

    const warnThreshold = balanceThresholds.length > 0 ? balanceThresholds[0] : 10;
    const critThreshold =
      balanceThresholds.length > 1
        ? balanceThresholds[balanceThresholds.length - 1]
        : Math.min(1, warnThreshold);

    let status = 'normal';
    let urgencyRank = 3;
    let statusText = `余额 ${fmt}`;
    let compactText = fmt;
    let progress = 0.15;
    let sortScore = 0;

    if (!isAvailable || totalBalance <= 0) {
      status = 'exhausted';
      urgencyRank = 1;
      statusText = '余额不足';
      compactText = '余额不足';
      progress = 1;
      sortScore = 100;
    } else if (totalBalance <= critThreshold) {
      status = 'critical';
      urgencyRank = 1;
      statusText = `低余额 ${fmt}`;
      compactText = fmt;
      progress = 0.92;
      sortScore = 90;
    } else if (totalBalance <= warnThreshold) {
      status = 'warning';
      urgencyRank = 2;
      statusText = `低余额 ${fmt}`;
      compactText = fmt;
      progress = 0.72;
      sortScore = 70;
    } else {
      progress =
        warnThreshold > 0
          ? clamp(warnThreshold / Math.max(totalBalance, 0.01), 0.08, 0.55)
          : 0.15;
      sortScore = Math.max(0, 50 - Math.min(50, totalBalance));
    }

    const detailParts = [];
    if (toppedUpBalance > 0 || grantedBalance > 0) {
      detailParts.push(`充值 ${formatCurrencyAmount(toppedUpBalance, currency)}`);
      detailParts.push(`赠金 ${formatCurrencyAmount(grantedBalance, currency)}`);
    }
    const text = detailParts.length > 0 ? `余额 ${fmt}（${detailParts.join(' · ')}）` : `余额 ${fmt}`;

    return {
      provider: spec?.id || provider,
      mode: 'balance',
      isAvailable,
      currency,
      totalBalance,
      grantedBalance,
      toppedUpBalance,
      balances: Array.isArray(snapshot.balances) ? snapshot.balances : [],
      status,
      urgencyRank,
      statusText,
      text,
      compactText,
      progress,
      sortScore,
    };
  }

  // Quota mode (e.g. OpenCode Go)
  if (!isObject(snapshot.windows) || Object.keys(snapshot.windows).length === 0) {
    return null;
  }

  const warnPct = quotaThresholds.length > 0 ? quotaThresholds[0] : 80;
  const critPct =
    quotaThresholds.length > 1
      ? quotaThresholds[quotaThresholds.length - 1]
      : Math.max(95, warnPct);

  const evaluatedWindows = {};
  const windowList = [];

  const windowKeys = [
    ...AI_QUOTA_WINDOW_ORDER.filter(k => Object.hasOwn(snapshot.windows, k)),
    ...Object.keys(snapshot.windows).filter(k => !AI_QUOTA_WINDOW_ORDER.includes(k)),
  ];

  for (const winKey of windowKeys) {
    const rawWin = snapshot.windows[winKey];
    if (!rawWin || typeof rawWin.percent !== 'number') continue;
    const rawStatus = typeof rawWin.status === 'string' && rawWin.status.trim() ? rawWin.status.trim().toLowerCase() : 'ok';
    const percent = Math.round(clamp(rawWin.percent, 0, 100) * 10) / 10;
    const label =
      (typeof rawWin.label === 'string' && rawWin.label.trim()) ||
      AI_QUOTA_WINDOW_LABELS[winKey] ||
      winKey;

    let winStatus = 'normal';
    let winUrgencyRank = 3;
    if (rawStatus !== 'ok' || percent >= 100) {
      winStatus = 'exhausted';
      winUrgencyRank = 1;
    } else if (percent >= Math.min(95, critPct) || percent >= 95) {
      winStatus = 'critical';
      winUrgencyRank = 1;
    } else if (percent >= warnPct) {
      winStatus = 'warning';
      winUrgencyRank = 2;
    }

    const reset = formatResetCountdown(rawWin.resetsAt, nowMs);
    const evaluatedWin = {
      key: winKey,
      label,
      rawStatus,
      status: winStatus,
      urgencyRank: winUrgencyRank,
      percent,
      resetsAt: rawWin.resetsAt || null,
      resetText: reset.text,
      resetCompact: reset.compact,
    };
    evaluatedWindows[winKey] = evaluatedWin;
    windowList.push(evaluatedWin);
  }

  if (windowList.length === 0) return null;

  const tieBreakOrder = { monthly: 0, weekly: 1, rolling: 2 };
  const primaryWindow = [...windowList].sort((a, b) => {
    if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank;
    if (a.percent !== b.percent) return b.percent - a.percent;
    return (tieBreakOrder[a.key] ?? 9) - (tieBreakOrder[b.key] ?? 9);
  })[0];

  const text = windowList.map(w => `${w.label} ${Math.round(w.percent)}%`).join(' · ');
  const compactText =
    primaryWindow.status === 'exhausted' && primaryWindow.rawStatus !== 'ok'
      ? `${primaryWindow.label} 限流`
      : `${primaryWindow.label} ${Math.round(primaryWindow.percent)}%`;
  const statusText =
    primaryWindow.status === 'exhausted'
      ? primaryWindow.rawStatus !== 'ok'
        ? `${primaryWindow.label}限流`
        : `${primaryWindow.label}已用尽`
      : `${primaryWindow.label}已用 ${Math.round(primaryWindow.percent)}%`;

  return {
    provider: spec?.id || provider,
    providerLabel: snapshot.providerLabel || spec?.label || provider,
    mode: 'quota',
    windows: evaluatedWindows,
    primaryWindowKey: primaryWindow.key,
    primaryWindowLabel: primaryWindow.label,
    primaryPercent: primaryWindow.percent,
    status: primaryWindow.status,
    urgencyRank: primaryWindow.urgencyRank,
    statusText,
    text,
    compactText,
    progress: clamp(primaryWindow.percent / 100, 0, 1),
    sortScore: primaryWindow.percent,
  };
}

function rankForCustomStatus(rawStatus) {
  switch (rawStatus) {
    case 'expired':
      return { status: 'expired', urgencyRank: 0, defaultText: '已过期' };
    case 'critical':
      return { status: 'critical', urgencyRank: 1, defaultText: '紧急' };
    case 'warning':
      return { status: 'warning', urgencyRank: 2, defaultText: '临期' };
    case 'normal':
      return { status: 'normal', urgencyRank: 3, defaultText: '正常' };
    default:
      return null;
  }
}

export function evaluateItem(
  rawItem,
  today,
  defaultRemindDays = DEFAULT_REMIND_DAYS,
  defaultTrafficThresholds = DEFAULT_TRAFFIC_REMIND_PERCENTS,
  defaultAiOptions = {},
  nowMs = Date.now(),
) {
  const item = isObject(rawItem) ? rawItem : {};
  const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
  const rawKind = typeof item.kind === 'string' ? item.kind.trim() : '';
  const isBuiltinKind = rawKind === 'manual' || rawKind === 'subscription' || rawKind === 'ai';
  const isCustomKind = !isBuiltinKind && CUSTOM_KIND_RE.test(rawKind);
  const kind = isBuiltinKind ? rawKind : isCustomKind ? rawKind : 'manual';
  const external = isObject(item.external) ? item.external : null;
  const isExternal = external !== null;
  const kindLabel =
    typeof item.kindLabel === 'string' && item.kindLabel.trim()
      ? item.kindLabel.trim()
      : ITEM_KINDS[kind] || kind;
  const badge = typeof item.badge === 'string' ? item.badge.trim() : '';
  const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '未命名项目';
  const cycle = Object.hasOwn(CYCLES, item.cycle) ? item.cycle : 'none';
  const cycleInfo = CYCLES[cycle];
  const expireDate = typeof item.expireDate === 'string' ? item.expireDate.trim() : '';
  const price = typeof item.price === 'string' ? item.price.trim() : '';
  const renewUrl = safeHttpUrl(item.renewUrl);
  const actionLabel = typeof item.actionLabel === 'string' ? item.actionLabel.trim() : '';
  const note = typeof item.note === 'string' ? item.note.trim() : '';
  const enabled = item.enabled !== false;
  const remindDaysRaw =
    typeof item.remindDays === 'string'
      ? item.remindDays.trim()
      : Array.isArray(item.remindDays) && item.remindDays.length > 0
        ? parseRemindDays(item.remindDays, []).join(',')
        : '';
  const usesDefaultRemindDays = remindDaysRaw === '';
  const remindDays = parseRemindDays(remindDaysRaw || item.remindDays, defaultRemindDays);
  const notifyProfiles = normalizeNotifyProfiles(item);
  const usesDefaultNotifyProfile = notifyProfiles.length === 0;

  const trafficRemindPercentsRaw =
    typeof item.trafficRemindPercents === 'string'
      ? item.trafficRemindPercents.trim()
      : Array.isArray(item.trafficRemindPercents) && item.trafficRemindPercents.length > 0
        ? parseTrafficThresholds(item.trafficRemindPercents, []).join(',')
        : '';
  const usesDefaultTrafficRemindPercents = trafficRemindPercentsRaw === '';
  const trafficRemindPercents = parseTrafficThresholds(
    trafficRemindPercentsRaw || item.trafficRemindPercents,
    defaultTrafficThresholds,
  );

  const subSnap = kind === 'subscription' ? normalizeSubscriptionSnapshot(item.subscription) : null;
  const subscriptionUrl = kind === 'subscription' ? safeHttpUrl(item.subscriptionUrl) : '';
  const maskedUrl = kind === 'subscription' ? maskSubscriptionUrl(subscriptionUrl) : { host: '', masked: '' };
  const traffic = kind === 'subscription' ? evaluateTraffic(subSnap, trafficRemindPercents) : null;

  const defaultAiBalanceThresholds = parseBalanceThresholds(
    defaultAiOptions?.defaultBalanceRemindThresholds,
    DEFAULT_AI_BALANCE_REMIND_THRESHOLDS,
  );
  const defaultAiQuotaThresholds = parseQuotaThresholds(
    defaultAiOptions?.defaultQuotaRemindPercents,
    DEFAULT_AI_QUOTA_REMIND_PERCENTS,
  );
  const defaultAiQuotaAlertWindows = normalizeQuotaAlertWindows(
    defaultAiOptions?.defaultQuotaAlertWindows,
    DEFAULT_AI_QUOTA_ALERT_WINDOWS,
  );

  const rawAiProvider = kind === 'ai' && typeof item.aiProvider === 'string' ? item.aiProvider.trim() : '';
  const aiProviderSpec =
    kind === 'ai'
      ? getAiProviderSpec(rawAiProvider) || (rawAiProvider ? null : AI_PROVIDERS.deepseek)
      : null;
  const aiSnap = kind === 'ai' ? normalizeAiSnapshot(item.ai) : null;
  const aiProvider = kind === 'ai' ? (aiProviderSpec ? aiProviderSpec.id : rawAiProvider || 'deepseek') : '';
  const aiProviderLabel =
    kind === 'ai'
      ? (typeof item.aiProviderLabel === 'string' && item.aiProviderLabel.trim()) ||
        aiProviderSpec?.label ||
        aiSnap?.providerLabel ||
        aiProvider
      : '';
  const aiMode =
    kind === 'ai'
      ? aiProviderSpec
        ? aiProviderSpec.mode
        : item.aiMode === 'quota' || item.aiMode === 'balance'
          ? item.aiMode
          : aiSnap?.mode || 'balance'
      : '';
  const aiApiKey = kind === 'ai' && typeof item.aiApiKey === 'string' ? item.aiApiKey.trim() : '';
  const hasAiApiKey = kind === 'ai' ? Boolean(aiApiKey) : false;
  const aiApiKeyMasked = kind === 'ai' ? maskApiKey(aiApiKey) : '';

  const aiBalanceRemindThresholdsRaw =
    typeof item.aiBalanceRemindThresholds === 'string'
      ? item.aiBalanceRemindThresholds.trim()
      : Array.isArray(item.aiBalanceRemindThresholds) && item.aiBalanceRemindThresholds.length > 0
        ? parseBalanceThresholds(item.aiBalanceRemindThresholds, []).join(',')
        : '';
  const usesDefaultAiBalanceThresholds = aiBalanceRemindThresholdsRaw === '';
  const aiBalanceRemindThresholds = parseBalanceThresholds(
    aiBalanceRemindThresholdsRaw || item.aiBalanceRemindThresholds,
    defaultAiBalanceThresholds,
  );

  const aiQuotaRemindPercentsRaw =
    typeof item.aiQuotaRemindPercents === 'string'
      ? item.aiQuotaRemindPercents.trim()
      : Array.isArray(item.aiQuotaRemindPercents) && item.aiQuotaRemindPercents.length > 0
        ? parseQuotaThresholds(item.aiQuotaRemindPercents, []).join(',')
        : '';
  const usesDefaultAiQuotaPercents = aiQuotaRemindPercentsRaw === '';
  const aiQuotaRemindPercents = parseQuotaThresholds(
    aiQuotaRemindPercentsRaw || item.aiQuotaRemindPercents,
    defaultAiQuotaThresholds,
  );

  const aiQuotaAlertWindowsRaw = Array.isArray(item.aiQuotaAlertWindows)
    ? item.aiQuotaAlertWindows
        .filter(w => typeof w === 'string' && QUOTA_WINDOW_KEY_RE.test(w.trim()))
        .map(w => w.trim())
    : [];
  const usesDefaultAiQuotaAlertWindows = aiQuotaAlertWindowsRaw.length === 0;
  let aiQuotaAlertWindows = usesDefaultAiQuotaAlertWindows
    ? [...defaultAiQuotaAlertWindows]
    : aiQuotaAlertWindowsRaw;
  if (usesDefaultAiQuotaAlertWindows && isObject(aiSnap?.windows)) {
    const snapWinKeys = Object.keys(aiSnap.windows);
    const hasBuiltinDefault = aiQuotaAlertWindows.some(k => Object.hasOwn(aiSnap.windows, k));
    if (snapWinKeys.length > 0 && !hasBuiltinDefault) {
      aiQuotaAlertWindows = snapWinKeys;
    }
  }

  const aiEval =
    kind === 'ai'
      ? evaluateAi(aiSnap, {
          provider: aiProvider,
          balanceThresholds: aiBalanceRemindThresholds,
          quotaThresholds: aiQuotaRemindPercents,
          nowMs,
        })
      : null;

  const customStatus = typeof item.customStatus === 'string' ? item.customStatus.trim().toLowerCase() : '';
  const customStatusText = typeof item.customStatusText === 'string' ? item.customStatusText.trim() : '';
  const hero = isObject(item.hero) ? item.hero : null;
  const customProgress =
    typeof item.customProgress === 'number' && Number.isFinite(item.customProgress)
      ? clamp(item.customProgress, 0, 1)
      : null;
  const progressLabel = typeof item.progressLabel === 'string' ? item.progressLabel.trim() : '';
  const progressValueText = typeof item.progressValueText === 'string' ? item.progressValueText.trim() : '';
  const customSortScore =
    typeof item.customSortScore === 'number' && Number.isFinite(item.customSortScore)
      ? item.customSortScore
      : null;
  const metrics = Array.isArray(item.metrics) ? item.metrics : [];
  const fields = Array.isArray(item.fields) ? item.fields : [];
  const sync = isObject(item.sync) ? item.sync : null;
  const customAlerts = Array.isArray(item.customAlerts) ? item.customAlerts : [];

  let derivedCustom = rankForCustomStatus(customStatus);
  for (const ca of customAlerts) {
    const caRank = rankForCustomStatus(ca?.level);
    if (caRank && (!derivedCustom || caRank.urgencyRank < derivedCustom.urgencyRank)) {
      derivedCustom = caRank;
    }
  }
  for (const m of metrics) {
    const mRank =
      m?.status === 'exhausted' || m?.status === 'critical'
        ? rankForCustomStatus('critical')
        : m?.status === 'warning'
          ? rankForCustomStatus('warning')
          : null;
    if (mRank && (!derivedCustom || mRank.urgencyRank < derivedCustom.urgencyRank)) {
      derivedCustom = mRank;
    }
  }
  if (sync?.lastSyncOk === false && (!derivedCustom || derivedCustom.urgencyRank > 2)) {
    derivedCustom = { status: 'warning', urgencyRank: 2, defaultText: '同步失败' };
  }

  const parsed = parseCalendarDate(expireDate);
  const validDate = parsed !== null;
  const daysLeft = parsed ? diffCalendarDays(today, parsed) : null;

  let expiryStatus = 'none';
  let expiryUrgencyRank = 3;
  let expiryStatusText = '';

  if (parsed) {
    if (daysLeft < 0) {
      expiryStatus = 'expired';
      expiryUrgencyRank = 0;
      expiryStatusText = `已过期 ${Math.abs(daysLeft)} 天`;
    } else if (daysLeft === 0) {
      expiryStatus = 'critical';
      expiryUrgencyRank = 1;
      expiryStatusText = '今天到期';
    } else if (daysLeft <= 3) {
      expiryStatus = 'critical';
      expiryUrgencyRank = 1;
      expiryStatusText = `${daysLeft} 天后到期`;
    } else {
      const maxRemind = remindDays.length > 0 ? remindDays[0] : 0;
      const warnThreshold = Math.max(7, maxRemind);
      if (daysLeft <= warnThreshold) {
        expiryStatus = 'warning';
        expiryUrgencyRank = 2;
      } else {
        expiryStatus = 'normal';
        expiryUrgencyRank = 3;
      }
      expiryStatusText = `${daysLeft} 天后到期`;
    }
  }

  let status;
  let urgencyRank;
  let statusText;
  let primaryTrigger = 'expiry';

  if (!enabled) {
    status = 'disabled';
    urgencyRank = 5;
    statusText = '已停用';
  } else if (kind === 'manual' && !parsed && !isExternal) {
    status = 'invalid';
    urgencyRank = 4;
    statusText = '日期无效';
  } else if (kind === 'subscription' && !parsed) {
    if (expireDate) {
      status = 'invalid';
      urgencyRank = 4;
      statusText = '日期无效';
    } else if (traffic && traffic.total !== null && traffic.total > 0) {
      primaryTrigger = 'traffic';
      urgencyRank = traffic.urgencyRank;
      if (traffic.status === 'exhausted') {
        status = 'critical';
        statusText = '流量已用尽';
      } else if (traffic.status === 'critical') {
        status = 'critical';
        statusText = `流量已用 ${Math.round(traffic.usedPercent)}%`;
      } else if (traffic.status === 'warning') {
        status = 'warning';
        statusText = `流量已用 ${Math.round(traffic.usedPercent)}%`;
      } else {
        status = 'normal';
        statusText = `剩余 ${formatBytes(traffic.remaining ?? Math.max(0, traffic.total - traffic.used))}`;
      }
    } else if (traffic && traffic.remaining !== null) {
      primaryTrigger = 'traffic';
      status = 'normal';
      urgencyRank = 3;
      statusText = `剩余 ${formatBytes(traffic.remaining)}`;
    } else if (subSnap?.lastSyncOk === false) {
      status = 'warning';
      urgencyRank = 2;
      statusText = '同步失败';
    } else if (subSnap?.neverExpires) {
      status = 'normal';
      urgencyRank = 3;
      statusText = '长期有效';
    } else {
      status = 'normal';
      urgencyRank = 3;
      statusText = '待同步';
    }
  } else if (kind === 'ai' && !parsed) {
    if (expireDate) {
      status = 'invalid';
      urgencyRank = 4;
      statusText = '日期无效';
    } else if (aiEval) {
      primaryTrigger = 'ai';
      urgencyRank = aiEval.urgencyRank;
      status =
        aiEval.status === 'exhausted' || aiEval.status === 'critical'
          ? 'critical'
          : aiEval.status === 'warning'
            ? 'warning'
            : 'normal';
      statusText = aiEval.statusText;
    } else if (aiSnap?.lastSyncOk === false) {
      status = 'warning';
      urgencyRank = 2;
      statusText = '同步失败';
    } else {
      status = 'normal';
      urgencyRank = 3;
      statusText = '待同步';
    }
  } else if ((isCustomKind || isExternal) && !parsed) {
    if (expireDate) {
      status = 'invalid';
      urgencyRank = 4;
      statusText = '日期无效';
    } else if (derivedCustom) {
      primaryTrigger = 'custom';
      status = derivedCustom.status;
      urgencyRank = derivedCustom.urgencyRank;
      statusText = customStatusText || derivedCustom.defaultText;
    } else {
      primaryTrigger = 'custom';
      status = 'normal';
      urgencyRank = 3;
      statusText = customStatusText || '正常';
    }
  } else {
    // Has valid expireDate
    status = expiryStatus;
    urgencyRank = expiryUrgencyRank;
    statusText = expiryStatusText;

    if (traffic && traffic.total !== null && traffic.total > 0 && traffic.urgencyRank < expiryUrgencyRank) {
      primaryTrigger = 'traffic';
      urgencyRank = traffic.urgencyRank;
      status = traffic.status === 'warning' ? 'warning' : 'critical';
      statusText = traffic.status === 'exhausted' ? '流量已用尽' : `流量已用 ${Math.round(traffic.usedPercent)}%`;
    } else if (aiEval && aiEval.urgencyRank < expiryUrgencyRank) {
      primaryTrigger = 'ai';
      urgencyRank = aiEval.urgencyRank;
      status =
        aiEval.status === 'exhausted' || aiEval.status === 'critical'
          ? 'critical'
          : aiEval.status === 'warning'
            ? 'warning'
            : 'normal';
      statusText = aiEval.statusText;
    } else if ((isCustomKind || isExternal) && derivedCustom && derivedCustom.urgencyRank < expiryUrgencyRank) {
      primaryTrigger = 'custom';
      status = derivedCustom.status;
      urgencyRank = derivedCustom.urgencyRank;
      statusText = customStatusText || derivedCustom.defaultText || expiryStatusText;
    }
  }

  let cycleStart = null;
  let cycleTotalDays = null;
  let progress = 0;

  if (enabled) {
    if (customProgress !== null) {
      progress = customProgress;
    } else if (kind === 'subscription') {
      progress = traffic && traffic.usedPercent !== null ? clamp(traffic.usedPercent / 100, 0, 1) : 0;
    } else if (parsed && primaryTrigger !== 'ai' && primaryTrigger !== 'custom') {
      if (cycleInfo.months > 0) {
        const prevStart = shiftCalendarMonths(parsed, -cycleInfo.months);
        cycleStart = prevStart.key;
        cycleTotalDays = Math.max(1, diffCalendarDays(prevStart, parsed));
        const elapsed = diffCalendarDays(prevStart, today);
        progress = clamp(elapsed / cycleTotalDays, 0, 1);
      } else {
        const horizon = Math.max(30, remindDays[0] || 30);
        progress = clamp(1 - daysLeft / horizon, 0, 1);
      }
    } else if (aiEval) {
      progress = clamp(aiEval.progress, 0, 1);
    } else {
      const pctMetrics = metrics.filter(m => typeof m.percent === 'number' && Number.isFinite(m.percent));
      if (pctMetrics.length > 0) {
        progress = clamp(Math.max(...pctMetrics.map(m => m.percent)) / 100, 0, 1);
      } else if (parsed) {
        if (cycleInfo.months > 0) {
          const prevStart = shiftCalendarMonths(parsed, -cycleInfo.months);
          cycleStart = prevStart.key;
          cycleTotalDays = Math.max(1, diffCalendarDays(prevStart, parsed));
          const elapsed = diffCalendarDays(prevStart, today);
          progress = clamp(elapsed / cycleTotalDays, 0, 1);
        } else {
          const horizon = Math.max(30, remindDays[0] || 30);
          progress = clamp(1 - daysLeft / horizon, 0, 1);
        }
      }
    }
  }

  const out = {
    id,
    kind,
    isCustomKind,
    kindLabel,
    ...(badge ? { badge } : {}),
    name,
    expireDate,
    validDate,
    cycle,
    cycleLabel: cycleInfo.label,
    cycleMonths: cycleInfo.months,
    price,
    renewUrl,
    ...(actionLabel ? { actionLabel } : {}),
    note,
    enabled,
    remindDays,
    remindDaysRaw,
    usesDefaultRemindDays,
    notifyProfiles,
    usesDefaultNotifyProfile,
    daysLeft,
    status,
    urgencyRank,
    statusText,
    expiryStatus,
    expiryStatusText,
    primaryTrigger,
    cycleStart,
    cycleTotalDays,
    progress,
    ...(external ? { external } : {}),
    ...(external && item.cardData !== undefined ? { cardData: item.cardData } : {}),
    ...(hero ? { hero } : {}),
    ...(customStatus ? { customStatus } : {}),
    ...(customStatusText ? { customStatusText } : {}),
    ...(progressLabel ? { progressLabel } : {}),
    ...(progressValueText ? { progressValueText } : {}),
    ...(customSortScore !== null ? { customSortScore } : {}),
    ...(metrics.length > 0 ? { metrics } : {}),
    ...(fields.length > 0 ? { fields } : {}),
    ...(sync ? { sync } : {}),
    ...(customAlerts.length > 0 ? { customAlerts } : {}),
  };

  if (kind === 'subscription') {
    out.subscriptionUrl = subscriptionUrl;
    out.hasSubscriptionUrl = Boolean(subscriptionUrl);
    out.subscriptionHost = maskedUrl.host;
    out.subscriptionUrlMasked = maskedUrl.masked;
    out.subscriptionUserAgent =
      typeof item.subscriptionUserAgent === 'string' ? item.subscriptionUserAgent.trim() : '';
    out.trafficRemindPercents = trafficRemindPercents;
    out.trafficRemindPercentsRaw = trafficRemindPercentsRaw;
    out.usesDefaultTrafficRemindPercents = usesDefaultTrafficRemindPercents;
    out.traffic = traffic;
    out.subscription = subSnap
      ? {
          neverExpires: subSnap.neverExpires,
          profileWebPageUrl: subSnap.profileWebPageUrl,
          profileTitle: subSnap.profileTitle,
          updateIntervalHours: subSnap.updateIntervalHours,
          source: subSnap.source,
          lastSyncAt: subSnap.lastSyncAt,
          lastSyncOk: subSnap.lastSyncOk,
          lastSyncError: subSnap.lastSyncError,
          consecutiveFailures: subSnap.consecutiveFailures,
        }
      : null;
  } else if (kind === 'ai') {
    out.aiProvider = aiProvider;
    out.aiProviderLabel = aiProviderLabel;
    out.aiMode = aiMode;
    out.aiApiKey = aiApiKey;
    out.hasAiApiKey = hasAiApiKey;
    out.aiApiKeyMasked = aiApiKeyMasked;
    out.aiBalanceRemindThresholds = aiBalanceRemindThresholds;
    out.aiBalanceRemindThresholdsRaw = aiBalanceRemindThresholdsRaw;
    out.usesDefaultAiBalanceThresholds = usesDefaultAiBalanceThresholds;
    out.aiQuotaRemindPercents = aiQuotaRemindPercents;
    out.aiQuotaRemindPercentsRaw = aiQuotaRemindPercentsRaw;
    out.usesDefaultAiQuotaPercents = usesDefaultAiQuotaPercents;
    out.aiQuotaAlertWindows = aiQuotaAlertWindows;
    out.usesDefaultAiQuotaAlertWindows = usesDefaultAiQuotaAlertWindows;
    out.ai = aiEval
      ? {
          ...aiEval,
          lastSyncAt: aiSnap?.lastSyncAt ?? null,
          lastSyncOk: aiSnap?.lastSyncOk ?? null,
          lastSyncError: aiSnap?.lastSyncError ?? '',
          consecutiveFailures: aiSnap?.consecutiveFailures ?? 0,
        }
      : aiSnap
        ? {
            provider: aiProvider,
            providerLabel: aiProviderLabel,
            mode: aiMode,
            lastSyncAt: aiSnap.lastSyncAt,
            lastSyncOk: aiSnap.lastSyncOk,
            lastSyncError: aiSnap.lastSyncError,
            consecutiveFailures: aiSnap.consecutiveFailures,
            status: aiSnap.lastSyncOk === false ? 'warning' : 'unknown',
            urgencyRank: aiSnap.lastSyncOk === false ? 2 : 3,
            statusText: aiSnap.lastSyncOk === false ? '同步失败' : '待同步',
            text: '',
            compactText: '',
            progress: 0,
            sortScore: -1,
          }
        : null;
  }

  return out;
}

export function evaluateMonitorState(config, nowMs = Date.now(), itemsOverride = undefined) {
  const today = formatLocalDate(nowMs);
  const rawList = Array.isArray(itemsOverride)
    ? itemsOverride
    : Array.isArray(config?.items?.list)
      ? config.items.list
      : [];
  const defaultRemindDays = parseRemindDays(config?.notify?.defaultRemindDays, DEFAULT_REMIND_DAYS);
  const defaultTrafficThresholds = parseTrafficThresholds(
    config?.subscription?.defaultTrafficRemindPercents,
    DEFAULT_TRAFFIC_REMIND_PERCENTS,
  );
  const defaultAiOptions = {
    defaultBalanceRemindThresholds: config?.ai?.defaultBalanceRemindThresholds,
    defaultQuotaRemindPercents: config?.ai?.defaultQuotaRemindPercents,
    defaultQuotaAlertWindows: DEFAULT_AI_QUOTA_ALERT_WINDOWS,
  };

  const items = rawList.map((raw, index) => {
    const evaluated = evaluateItem(
      raw,
      today,
      defaultRemindDays,
      defaultTrafficThresholds,
      defaultAiOptions,
      nowMs,
    );
    if (!evaluated.id) {
      evaluated.id = `item-${index + 1}`;
    }
    return evaluated;
  });

  items.sort((a, b) => {
    if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank;
    if (a.daysLeft !== b.daysLeft) {
      if (a.daysLeft === null) return 1;
      if (b.daysLeft === null) return -1;
      return a.daysLeft - b.daysLeft;
    }
    const scoreA = a.traffic?.usedPercent ?? a.ai?.sortScore ?? a.customSortScore ?? -1;
    const scoreB = b.traffic?.usedPercent ?? b.ai?.sortScore ?? b.customSortScore ?? -1;
    if (scoreA !== scoreB) return scoreB - scoreA;
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  const counts = {
    total: items.length,
    enabled: 0,
    expired: 0,
    critical: 0,
    warning: 0,
    urgent: 0,
    normal: 0,
    invalid: 0,
    disabled: 0,
    subscriptions: 0,
    ai: 0,
    external: 0,
    custom: 0,
  };

  for (const item of items) {
    if (item.enabled) counts.enabled++;
    if (item.kind === 'subscription') counts.subscriptions++;
    if (item.kind === 'ai') counts.ai++;
    if (item.external) counts.external++;
    if (item.isCustomKind) counts.custom++;
    counts[item.status]++;
  }
  counts.urgent = counts.expired + counts.critical + counts.warning;

  return { today, items, counts };
}

function sameStringArray(a, b) {
  const arrA = Array.isArray(a) ? a : [];
  const arrB = Array.isArray(b) ? b : [];
  if (arrA.length !== arrB.length) return false;
  for (let i = 0; i < arrA.length; i++) {
    if (arrA[i] !== arrB[i]) return false;
  }
  return true;
}

function normalizeStoredAiQuotaWindows(rawWindows) {
  if (!isObject(rawWindows)) return {};
  const out = {};
  for (const rawKey of Object.keys(rawWindows)) {
    const winKey = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!winKey || !QUOTA_WINDOW_KEY_RE.test(winKey)) continue;
    const w = rawWindows[rawKey];
    if (!isObject(w)) continue;
    const resetsAt = typeof w.resetsAt === 'string' ? w.resetsAt : '';
    const thresholds = Array.isArray(w.thresholds) ? w.thresholds.map(String) : [];
    const lastPercent =
      typeof w.lastPercent === 'number' && Number.isFinite(w.lastPercent) ? w.lastPercent : null;
    if (resetsAt || thresholds.length > 0 || lastPercent !== null) {
      out[winKey] = { resetsAt, thresholds, lastPercent };
    }
  }
  return out;
}

function sameAiQuotaWindows(a, b) {
  const keysA = Object.keys(a || {});
  const keysB = Object.keys(b || {});
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key)) return false;
    const wa = a[key];
    const wb = b[key];
    if (wa.resetsAt !== wb.resetsAt) return false;
    if (!sameStringArray(wa.thresholds, wb.thresholds)) return false;
    if (wa.lastPercent !== wb.lastPercent) return false;
  }
  return true;
}

function normalizeStoredNotifiedEntry(raw) {
  if (!isObject(raw)) return null;
  return {
    expireDate: typeof raw.expireDate === 'string' ? raw.expireDate : '',
    thresholds: Array.isArray(raw.thresholds) ? raw.thresholds.map(String) : [],
    trafficThresholds: Array.isArray(raw.trafficThresholds) ? raw.trafficThresholds.map(String) : [],
    lastTrafficUsed:
      typeof raw.lastTrafficUsed === 'number' && Number.isFinite(raw.lastTrafficUsed) ? raw.lastTrafficUsed : null,
    lastTrafficTotal:
      typeof raw.lastTrafficTotal === 'number' && Number.isFinite(raw.lastTrafficTotal) ? raw.lastTrafficTotal : null,
    aiBalanceThresholds: Array.isArray(raw.aiBalanceThresholds) ? raw.aiBalanceThresholds.map(String) : [],
    lastAiBalance:
      typeof raw.lastAiBalance === 'number' && Number.isFinite(raw.lastAiBalance) ? raw.lastAiBalance : null,
    aiQuotaWindows: normalizeStoredAiQuotaWindows(raw.aiQuotaWindows),
    customAlerts: Array.isArray(raw.customAlerts) ? raw.customAlerts.map(String) : [],
    syncFailureAlerted: raw.syncFailureAlerted === true,
  };
}

function hasAnyNotifiedState(entry) {
  if (!entry) return false;
  return Boolean(
    entry.thresholds.length > 0 ||
    entry.trafficThresholds.length > 0 ||
    entry.lastTrafficUsed !== null ||
    entry.lastTrafficTotal !== null ||
    entry.aiBalanceThresholds.length > 0 ||
    entry.lastAiBalance !== null ||
    Object.keys(entry.aiQuotaWindows || {}).length > 0 ||
    entry.customAlerts.length > 0 ||
    entry.syncFailureAlerted,
  );
}

function sameNotifiedMap(a, b) {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key)) return false;
    const recA = normalizeStoredNotifiedEntry(a[key]);
    const recB = normalizeStoredNotifiedEntry(b[key]);
    if (!recA || !recB) return false;
    if (recA.expireDate !== recB.expireDate) return false;
    if (!sameStringArray(recA.thresholds, recB.thresholds)) return false;
    if (!sameStringArray(recA.trafficThresholds, recB.trafficThresholds)) return false;
    if (recA.lastTrafficUsed !== recB.lastTrafficUsed) return false;
    if (recA.lastTrafficTotal !== recB.lastTrafficTotal) return false;
    if (!sameStringArray(recA.aiBalanceThresholds, recB.aiBalanceThresholds)) return false;
    if (recA.lastAiBalance !== recB.lastAiBalance) return false;
    if (!sameAiQuotaWindows(recA.aiQuotaWindows, recB.aiQuotaWindows)) return false;
    if (!sameStringArray(recA.customAlerts, recB.customAlerts)) return false;
    if (recA.syncFailureAlerted !== recB.syncFailureAlerted) return false;
  }
  return true;
}

export function collectDueAlerts(evaluated, storageData) {
  const prevNotified = isObject(storageData?.notified) ? storageData.notified : {};
  const nextNotified = {};
  const alerts = [];

  for (const item of evaluated.items) {
    const prev = normalizeStoredNotifiedEntry(prevNotified[item.id]);

    if (!item.enabled) {
      if (prev && hasAnyNotifiedState(prev)) {
        nextNotified[item.id] = prev;
      }
      continue;
    }

    // 1. Expiry tier
    let expiryExpireDate = item.validDate ? item.expireDate : prev?.expireDate || '';
    const sameExpire = Boolean(item.validDate && prev && prev.expireDate === item.expireDate);
    let nextExpiryThresholds = sameExpire ? [...prev.thresholds] : [];

    if (item.validDate) {
      let tier = null;
      let tierNum = null;
      if (item.daysLeft < 0) {
        tier = 'expired';
      } else {
        const matching = item.remindDays.filter(t => item.daysLeft <= t);
        if (matching.length > 0) {
          tierNum = Math.min(...matching);
          tier = String(tierNum);
        }
      }

      const storedSet = new Set(nextExpiryThresholds);
      if (tier !== null && !storedSet.has(tier)) {
        alerts.push({ item, alertKind: 'expiry', tier });
        storedSet.add(tier);
        for (const t of item.remindDays) {
          if (tier === 'expired' || (tierNum !== null && t >= tierNum)) {
            storedSet.add(String(t));
          }
        }
        nextExpiryThresholds = [...storedSet];
      }
    }

    // 2. Traffic tier (subscriptions with total > 0)
    let nextTrafficThresholds = prev ? [...prev.trafficThresholds] : [];
    let nextTrafficUsed = prev ? prev.lastTrafficUsed : null;
    let nextTrafficTotal = prev ? prev.lastTrafficTotal : null;

    if (
      item.kind === 'subscription' &&
      item.traffic &&
      item.traffic.total !== null &&
      item.traffic.total > 0 &&
      item.traffic.used !== null
    ) {
      const currentUsed = item.traffic.used;
      const currentTotal = item.traffic.total;
      const usedPercent = item.traffic.usedPercent ?? 0;
      const thresholds = item.trafficRemindPercents || DEFAULT_TRAFFIC_REMIND_PERCENTS;
      const lowestThreshold = thresholds.length > 0 ? thresholds[0] : 80;

      const totalChanged =
        prev !== null && prev.lastTrafficTotal !== null && prev.lastTrafficTotal !== currentTotal;
      const significantReset =
        prev !== null &&
        prev.lastTrafficUsed !== null &&
        prev.lastTrafficUsed > 0 &&
        currentUsed < prev.lastTrafficUsed * 0.6;
      const droppedBelowWindow = usedPercent < lowestThreshold - 5;

      if (totalChanged || significantReset || droppedBelowWindow) {
        nextTrafficThresholds = [];
      }

      nextTrafficUsed = currentUsed;
      nextTrafficTotal = currentTotal;

      let trafficTier = null;
      let trafficTierNum = null;
      if (currentUsed >= currentTotal) {
        trafficTier = 'exhausted';
      } else {
        const matched = thresholds.filter(t => usedPercent >= t);
        if (matched.length > 0) {
          trafficTierNum = Math.max(...matched);
          trafficTier = String(trafficTierNum);
        }
      }

      const trafficSet = new Set(nextTrafficThresholds);
      if (trafficTier !== null && !trafficSet.has(trafficTier)) {
        alerts.push({ item, alertKind: 'traffic', tier: trafficTier });
        trafficSet.add(trafficTier);
        for (const t of thresholds) {
          if (trafficTier === 'exhausted' || (trafficTierNum !== null && t <= trafficTierNum)) {
            trafficSet.add(String(t));
          }
        }
        nextTrafficThresholds = [...trafficSet];
      }
    }

    // 3. AI balance / quota tiers
    let nextAiBalanceThresholds = prev ? [...prev.aiBalanceThresholds] : [];
    let nextLastAiBalance = prev ? prev.lastAiBalance : null;
    const nextAiQuotaWindows = prev ? normalizeStoredAiQuotaWindows(prev.aiQuotaWindows) : {};

    if (item.kind === 'ai' && item.ai) {
      if (item.ai.mode === 'balance' && typeof item.ai.totalBalance === 'number') {
        const currentBalance = item.ai.totalBalance;
        const isAvailable = item.ai.isAvailable !== false;
        const thresholds = item.aiBalanceRemindThresholds || DEFAULT_AI_BALANCE_REMIND_THRESHOLDS;

        if (prev && prev.lastAiBalance !== null && currentBalance > prev.lastAiBalance + 0.01) {
          nextAiBalanceThresholds = nextAiBalanceThresholds.filter(entry => {
            if (entry === 'exhausted') return !isAvailable || currentBalance <= 0;
            const num = Number.parseFloat(entry);
            return Number.isFinite(num) && currentBalance <= num;
          });
        }

        nextLastAiBalance = currentBalance;

        let balanceTier = null;
        let balanceTierNum = null;
        if (!isAvailable || currentBalance <= 0) {
          balanceTier = 'exhausted';
        } else {
          const matching = thresholds.filter(t => currentBalance <= t);
          if (matching.length > 0) {
            balanceTierNum = Math.min(...matching);
            balanceTier = String(balanceTierNum);
          }
        }

        const balSet = new Set(nextAiBalanceThresholds);
        if (balanceTier !== null && !balSet.has(balanceTier)) {
          alerts.push({ item, alertKind: 'ai-balance', tier: balanceTier });
          balSet.add(balanceTier);
          for (const t of thresholds) {
            if (balanceTier === 'exhausted' || (balanceTierNum !== null && t >= balanceTierNum)) {
              balSet.add(String(t));
            }
          }
          nextAiBalanceThresholds = [...balSet];
        }
      } else if (item.ai.mode === 'quota' && isObject(item.ai.windows)) {
        const baseAlertWindows = item.aiQuotaAlertWindows || DEFAULT_AI_QUOTA_ALERT_WINDOWS;
        const hasAnyConfigured = baseAlertWindows.some(k => Object.hasOwn(item.ai.windows, k));
        const alertWindows =
          item.usesDefaultAiQuotaAlertWindows && !hasAnyConfigured
            ? Object.keys(item.ai.windows)
            : baseAlertWindows;
        const thresholds = item.aiQuotaRemindPercents || DEFAULT_AI_QUOTA_REMIND_PERCENTS;
        const lowestThreshold = thresholds.length > 0 ? thresholds[0] : 80;

        for (const winKey of alertWindows) {
          const win = item.ai.windows[winKey];
          if (!win) continue;
          const prevWin = nextAiQuotaWindows[winKey] || null;
          const currentResetsAt = win.resetsAt || '';
          const resetsAtChanged = Boolean(
            prevWin && prevWin.resetsAt && currentResetsAt && prevWin.resetsAt !== currentResetsAt,
          );
          const significantDrop = Boolean(
            prevWin && prevWin.lastPercent !== null && win.percent < prevWin.lastPercent - 40,
          );
          const droppedBelowWindow = win.percent < lowestThreshold - 5;

          let winThresholds =
            resetsAtChanged || significantDrop || droppedBelowWindow
              ? []
              : [...(prevWin?.thresholds || [])];

          let quotaTier = null;
          let quotaTierNum = null;
          if (win.rawStatus !== 'ok' || win.percent >= 100) {
            quotaTier = 'exhausted';
          } else {
            const matched = thresholds.filter(t => win.percent >= t);
            if (matched.length > 0) {
              quotaTierNum = Math.max(...matched);
              quotaTier = String(quotaTierNum);
            }
          }

          const winSet = new Set(winThresholds);
          if (quotaTier !== null && !winSet.has(quotaTier)) {
            alerts.push({
              item,
              alertKind: 'ai-quota',
              windowKey: winKey,
              windowLabel: win.label || AI_QUOTA_WINDOW_LABELS[winKey] || winKey,
              tier: quotaTier,
            });
            winSet.add(quotaTier);
            for (const t of thresholds) {
              if (quotaTier === 'exhausted' || (quotaTierNum !== null && t <= quotaTierNum)) {
                winSet.add(String(t));
              }
            }
            winThresholds = [...winSet];
          }

          nextAiQuotaWindows[winKey] = {
            resetsAt: currentResetsAt,
            thresholds: winThresholds,
            lastPercent: win.percent,
          };
        }
      }
    }

    // 4. Consecutive subscription / AI / external sync failure tier
    let nextSyncFailureAlerted = prev?.syncFailureAlerted === true;
    const syncState =
      item.kind === 'subscription'
        ? item.subscription
        : item.kind === 'ai'
          ? item.ai
          : item.sync || null;
    if (syncState) {
      if (syncState.lastSyncOk === true) {
        nextSyncFailureAlerted = false;
      } else if (
        syncState.lastSyncOk === false &&
        syncState.consecutiveFailures >= SYNC_FAILURE_ALERT_THRESHOLD &&
        !nextSyncFailureAlerted
      ) {
        alerts.push({ item, alertKind: 'sync-error', tier: 'sync-error' });
        nextSyncFailureAlerted = true;
      }
    }

    // 5. External custom alerts
    const nextCustomAlerts = [];
    if (Array.isArray(item.customAlerts) && item.customAlerts.length > 0) {
      const prevCustomSet = new Set(prev?.customAlerts || []);
      for (const ca of item.customAlerts) {
        if (!ca || !ca.key || !ca.message) continue;
        if (!prevCustomSet.has(ca.key)) {
          alerts.push({ item, alertKind: 'custom', tier: ca.key, customAlert: ca });
        }
        nextCustomAlerts.push(ca.key);
      }
    }

    const entry = {
      expireDate: expiryExpireDate,
      thresholds: nextExpiryThresholds,
      trafficThresholds: nextTrafficThresholds,
      lastTrafficUsed: nextTrafficUsed,
      lastTrafficTotal: nextTrafficTotal,
      aiBalanceThresholds: nextAiBalanceThresholds,
      lastAiBalance: nextLastAiBalance,
      aiQuotaWindows: nextAiQuotaWindows,
      customAlerts: nextCustomAlerts,
      syncFailureAlerted: nextSyncFailureAlerted,
    };

    if (hasAnyNotifiedState(entry)) {
      nextNotified[item.id] = entry;
    }
  }

  return {
    alerts,
    nextNotified,
    changed: !sameNotifiedMap(prevNotified, nextNotified),
  };
}

export function shouldSendDigest(notifyConfig, todayInfo, storageData) {
  const mode = notifyConfig?.digestMode ?? 'off';
  if (mode === 'off') return false;
  if (mode === 'weekly' && todayInfo.dayOfWeek !== 1) return false;
  const targetHour = Number.isFinite(notifyConfig?.digestHour) ? notifyConfig.digestHour : 9;
  if (todayInfo.hour < targetHour) return false;
  if (storageData?.lastDigestDate === todayInfo.key) return false;
  return true;
}

function statusEmojiTag(status) {
  switch (status) {
    case 'expired':
      return '[已过期]';
    case 'critical':
      return '[紧急]';
    case 'warning':
      return '[临期]';
    default:
      return '[正常]';
  }
}

function alertTag(alert) {
  if (alert.alertKind === 'traffic') {
    return alert.tier === 'exhausted' ? '[流量用尽]' : `[流量 ${alert.tier}%]`;
  }
  if (alert.alertKind === 'ai-balance') {
    return alert.tier === 'exhausted' ? '[余额不足]' : '[低余额]';
  }
  if (alert.alertKind === 'ai-quota') {
    const winLabel = alert.windowLabel || AI_QUOTA_WINDOW_LABELS[alert.windowKey] || '';
    return alert.tier === 'exhausted' ? `[${winLabel}限流]` : `[${winLabel} ${alert.tier}%]`;
  }
  if (alert.alertKind === 'sync-error') {
    return '[同步失败]';
  }
  if (alert.alertKind === 'custom') {
    return alert.customAlert?.tag || statusEmojiTag(alert.customAlert?.level || alert.item.status);
  }
  return statusEmojiTag(alert.item.expiryStatus === 'none' ? alert.item.status : alert.item.expiryStatus);
}

function alertSummaryText(alert) {
  const { item } = alert;
  if (alert.alertKind === 'traffic') {
    return item.traffic?.text || (alert.tier === 'exhausted' ? '流量已用尽' : `流量已使用 ${alert.tier}%`);
  }
  if (alert.alertKind === 'ai-balance') {
    return item.ai?.text || (alert.tier === 'exhausted' ? 'AI 账户余额不足' : `AI 余额低于阈值 ${alert.tier}`);
  }
  if (alert.alertKind === 'ai-quota') {
    const win = item.ai?.windows?.[alert.windowKey];
    if (win) {
      const resetSuffix = win.resetText ? `（${win.resetText}）` : '';
      return win.rawStatus !== 'ok'
        ? `${win.label}配额已限流${resetSuffix}`
        : `${win.label}配额已用 ${Math.round(win.percent)}%${resetSuffix}`;
    }
    return item.ai?.text || `AI 配额已用 ${alert.tier}%`;
  }
  if (alert.alertKind === 'sync-error') {
    if (item.kind === 'ai') {
      const n = item.ai?.consecutiveFailures ?? SYNC_FAILURE_ALERT_THRESHOLD;
      const err = item.ai?.lastSyncError || 'AI 状态查询失败';
      return `AI 监控连续 ${n} 次同步失败（${err}）`;
    }
    if (item.kind === 'subscription') {
      const n = item.subscription?.consecutiveFailures ?? SYNC_FAILURE_ALERT_THRESHOLD;
      const err = item.subscription?.lastSyncError || '订阅请求失败';
      return `订阅连续 ${n} 次同步失败（${err}）`;
    }
    const n = item.sync?.consecutiveFailures ?? SYNC_FAILURE_ALERT_THRESHOLD;
    const err = item.sync?.lastSyncError || '状态同步失败';
    return `${item.kindLabel || item.kind}连续 ${n} 次同步失败（${err}）`;
  }
  if (alert.alertKind === 'custom') {
    return alert.customAlert?.message || item.statusText;
  }
  return item.expiryStatusText || item.statusText;
}

export function formatAlertNotification(alerts, todayKey) {
  if (alerts.length === 1) {
    const alert = alerts[0];
    const { item } = alert;
    let title;
    if (alert.alertKind === 'traffic') {
      title = `流量提醒：${item.name}（${alert.tier === 'exhausted' ? '流量已用尽' : `已用 ${alert.tier}%`}）`;
    } else if (alert.alertKind === 'ai-balance') {
      title = `余额提醒：${item.name}（${item.ai?.statusText || (alert.tier === 'exhausted' ? '余额不足' : `低于 ${alert.tier}`)}）`;
    } else if (alert.alertKind === 'ai-quota') {
      const winLabel = alert.windowLabel || AI_QUOTA_WINDOW_LABELS[alert.windowKey] || '';
      title = `配额提醒：${item.name}（${alert.tier === 'exhausted' ? `${winLabel}限流` : `${winLabel}已用 ${alert.tier}%`}）`;
    } else if (alert.alertKind === 'sync-error') {
      title = `${item.kind === 'ai' ? 'AI 同步异常' : item.kind === 'subscription' ? '订阅同步异常' : `${item.kindLabel || '监控'}同步异常`}：${item.name}`;
    } else if (alert.alertKind === 'custom') {
      title =
        alert.customAlert?.title ||
        `${item.kindLabel || '监控'}提醒：${item.name}（${alert.customAlert?.message || item.statusText}）`;
    } else {
      title = `到期提醒：${item.name}（${item.expiryStatusText || item.statusText}）`;
    }

    const kindTag =
      item.kind === 'subscription'
        ? '（节点订阅）'
        : item.kind === 'ai'
          ? `（AI · ${item.aiProviderLabel || item.aiProvider}）`
          : item.isCustomKind
            ? `（${item.kindLabel || item.kind}）`
            : item.external?.sourceName
              ? `（来自 ${item.external.sourceName}）`
              : '';
    const parts = [
      `项目：${item.name}${kindTag}`,
      `告警：${alertTag(alert)} ${alertSummaryText(alert)}`,
    ];
    if (item.external?.sourceName) {
      parts.push(`来源：${item.external.sourceName}`);
    }
    if (item.validDate) {
      parts.push(`到期日期：${item.expireDate}${item.expiryStatusText ? `（${item.expiryStatusText}）` : ''}`);
    } else if (item.kind === 'subscription' && item.subscription?.neverExpires) {
      parts.push('到期日期：长期有效（不限时）');
    }
    if (item.traffic?.text) {
      parts.push(`流量情况：${item.traffic.text}`);
    }
    if (item.kind === 'ai' && item.ai?.text) {
      parts.push(`额度状态：${item.ai.text}`);
    }
    if (Array.isArray(item.metrics) && item.metrics.length > 0) {
      const mText = item.metrics
        .slice(0, 4)
        .map(m => `${m.label}${m.value ? ` ${m.value}` : ''}`)
        .join(' · ');
      if (mText) parts.push(`监控指标：${mText}`);
    }
    if (item.cycleMonths > 0 || item.price) {
      parts.push(`周期：${item.cycleLabel}${item.price ? ` · ${item.price}` : ''}`);
    }
    if (item.renewUrl) {
      const linkLabel = item.actionLabel || (item.kind === 'ai' ? '控制台链接' : '续费链接');
      parts.push(`${linkLabel}：${item.renewUrl}`);
    }
    if (item.note) parts.push(`备注：${item.note}`);
    return { title, message: parts.join('\n') };
  }

  const title = `监控告警：共有 ${alerts.length} 条提醒（${todayKey}）`;
  const lines = alerts.map(alert => {
    const { item } = alert;
    const meta = [
      item.isCustomKind ? item.kindLabel : '',
      item.validDate ? item.expireDate : item.subscription?.neverExpires ? '不限时' : '',
      item.traffic?.compactText || item.ai?.compactText || item.hero?.compact || '',
      item.cycleMonths > 0 ? item.cycleLabel : '',
      item.price,
    ]
      .filter(Boolean)
      .join(' · ');
    const base = `- ${alertTag(alert)} ${item.name}：${alertSummaryText(alert)}${meta ? `（${meta}）` : ''}`;
    const linkLabel = item.actionLabel || (item.kind === 'ai' ? '控制台' : '续费');
    return item.renewUrl ? `${base}\n  ${linkLabel}：${item.renewUrl}` : base;
  });
  return { title, message: lines.join('\n') };
}

export function formatSummaryNotification(evaluated) {
  const { today, items, counts } = evaluated;
  const active = items.filter(
    item =>
      item.enabled &&
      (item.validDate || item.kind === 'subscription' || item.kind === 'ai' || item.isCustomKind || Boolean(item.external)),
  );
  const title =
    counts.urgent > 0
      ? `到期监控汇总：${counts.urgent} 项需关注（共 ${active.length} 项）`
      : `到期监控汇总：全部正常（共 ${active.length} 项）`;

  if (active.length === 0) {
    return {
      title,
      message: `统计日期：${today.key}\n当前暂无已启用的有效监控项。`,
    };
  }

  const header = `统计日期：${today.key} | 已过期 ${counts.expired} · 紧急 ${counts.critical} · 临期 ${counts.warning} · 正常 ${counts.normal}`;
  const lines = active.map(item => {
    const parts = [
      item.isCustomKind ? item.kindLabel : '',
      item.validDate ? item.expireDate : item.subscription?.neverExpires ? '长期有效' : '',
      item.traffic?.compactText || item.ai?.text || item.hero?.compact || '',
      item.price || '',
    ].filter(Boolean);
    return `- ${statusEmojiTag(item.status)} ${item.name}：${item.statusText}${parts.length > 0 ? `（${parts.join(' · ')}）` : ''}`;
  });
  return {
    title,
    message: `${header}\n\n${lines.join('\n')}`,
  };
}
