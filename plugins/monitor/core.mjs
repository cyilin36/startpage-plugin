export const DEFAULT_REMIND_DAYS = Object.freeze([30, 7, 3, 1, 0]);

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

function normalizeRemindDaysInput(raw) {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (Array.isArray(raw)) {
    if (raw.length === 0) return { ok: true, value: '' };
    const parsed = [];
    for (const token of raw) {
      const text = String(token).trim();
      if (!/^\d+$/.test(text)) {
        return {
          ok: false,
          error: '提前提醒天数格式无效，请输入逗号分隔的非负整数（如 30,7,3,1,0）。',
        };
      }
      const value = Number.parseInt(text, 10);
      if (!Number.isFinite(value) || value < 0 || value > 3650) {
        return {
          ok: false,
          error: '提前提醒天数格式无效，请输入逗号分隔的非负整数（如 30,7,3,1,0）。',
        };
      }
      parsed.push(value);
    }
    return {
      ok: true,
      value: [...new Set(parsed)].sort((a, b) => b - a).join(','),
    };
  }
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: '提前提醒天数格式无效，请输入逗号分隔的非负整数（如 30,7,3,1,0）。',
    };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: '' };
  const tokens = trimmed.split(/[\s,，、;；]+/).filter(Boolean);
  if (tokens.length === 0) return { ok: true, value: '' };
  const parsed = [];
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) {
      return {
        ok: false,
        error: '提前提醒天数格式无效，请输入逗号分隔的非负整数（如 30,7,3,1,0）。',
      };
    }
    const value = Number.parseInt(token, 10);
    if (!Number.isFinite(value) || value < 0 || value > 3650) {
      return {
        ok: false,
        error: '提前提醒天数格式无效，请输入逗号分隔的非负整数（如 30,7,3,1,0）。',
      };
    }
    parsed.push(value);
  }
  return {
    ok: true,
    value: [...new Set(parsed)].sort((a, b) => b - a).join(','),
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

function validateNotifyProfilesInput(raw) {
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

export function normalizeMonitorItem(raw, { existingId, generateId } = {}) {
  if (!isObject(raw)) {
    return { ok: false, error: '监控项参数格式无效。' };
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) {
    return { ok: false, error: '请输入监控项名称。' };
  }
  if (name.length > 120) {
    return { ok: false, error: '监控项名称不能超过 120 个字符。' };
  }

  const cycle = Object.hasOwn(CYCLES, raw.cycle) ? raw.cycle : 'none';

  const rawExpire = typeof raw.expireDate === 'string' ? raw.expireDate.trim() : '';
  const parsedDate = parseCalendarDate(rawExpire);
  if (!parsedDate) {
    return { ok: false, error: '到期日期格式无效，请使用有效的 YYYY-MM-DD 日期。' };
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

  return {
    ok: true,
    item: {
      id,
      name,
      expireDate: parsedDate.key,
      cycle,
      price,
      remindDays: remindResult.value,
      notifyProfiles: notifyProfilesResult.value,
      renewUrl,
      note,
      enabled: raw.enabled !== false,
    },
  };
}

export function normalizeStoredItem(raw, fallbackId = '') {
  const item = isObject(raw) ? raw : {};
  const id =
    typeof item.id === 'string' && item.id.trim()
      ? item.id.trim()
      : typeof fallbackId === 'string' && fallbackId.trim()
        ? fallbackId.trim()
        : 'item-1';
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
  if (typeof item.createdAt === 'string' && item.createdAt.trim()) out.createdAt = item.createdAt.trim();
  if (typeof item.updatedAt === 'string' && item.updatedAt.trim()) out.updatedAt = item.updatedAt.trim();
  return out;
}

export function evaluateItem(rawItem, today, defaultRemindDays = DEFAULT_REMIND_DAYS) {
  const item = isObject(rawItem) ? rawItem : {};
  const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
  const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '未命名项目';
  const cycle = Object.hasOwn(CYCLES, item.cycle) ? item.cycle : 'none';
  const cycleInfo = CYCLES[cycle];
  const expireDate = typeof item.expireDate === 'string' ? item.expireDate.trim() : '';
  const price = typeof item.price === 'string' ? item.price.trim() : '';
  const renewUrl = safeHttpUrl(item.renewUrl);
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

  const parsed = parseCalendarDate(expireDate);
  const validDate = parsed !== null;
  const daysLeft = parsed ? diffCalendarDays(today, parsed) : null;

  let status;
  let urgencyRank;
  let statusText;

  if (!enabled) {
    status = 'disabled';
    urgencyRank = 5;
    statusText = '已停用';
  } else if (!parsed) {
    status = 'invalid';
    urgencyRank = 4;
    statusText = '日期无效';
  } else if (daysLeft < 0) {
    status = 'expired';
    urgencyRank = 0;
    statusText = `已过期 ${Math.abs(daysLeft)} 天`;
  } else if (daysLeft === 0) {
    status = 'critical';
    urgencyRank = 1;
    statusText = '今天到期';
  } else if (daysLeft <= 3) {
    status = 'critical';
    urgencyRank = 1;
    statusText = `${daysLeft} 天后到期`;
  } else {
    const maxRemind = remindDays.length > 0 ? remindDays[0] : 0;
    const warnThreshold = Math.max(7, maxRemind);
    if (daysLeft <= warnThreshold) {
      status = 'warning';
      urgencyRank = 2;
    } else {
      status = 'normal';
      urgencyRank = 3;
    }
    statusText = `${daysLeft} 天后到期`;
  }

  let cycleStart = null;
  let cycleTotalDays = null;
  let progress = 0;

  if (parsed && enabled) {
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

  return {
    id,
    name,
    expireDate,
    validDate,
    cycle,
    cycleLabel: cycleInfo.label,
    cycleMonths: cycleInfo.months,
    price,
    renewUrl,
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
    cycleStart,
    cycleTotalDays,
    progress,
  };
}

export function evaluateMonitorState(config, nowMs = Date.now(), itemsOverride = undefined) {
  const today = formatLocalDate(nowMs);
  const rawList = Array.isArray(itemsOverride)
    ? itemsOverride
    : Array.isArray(config?.items?.list)
      ? config.items.list
      : [];
  const defaultRemindDays = parseRemindDays(config?.notify?.defaultRemindDays, DEFAULT_REMIND_DAYS);

  const items = rawList.map((raw, index) => {
    const evaluated = evaluateItem(raw, today, defaultRemindDays);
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
  };

  for (const item of items) {
    if (item.enabled) counts.enabled++;
    counts[item.status]++;
  }
  counts.urgent = counts.expired + counts.critical + counts.warning;

  return { today, items, counts };
}

function sameNotifiedMap(a, b) {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key)) return false;
    const recA = a[key];
    const recB = b[key];
    if (!isObject(recA) || !isObject(recB)) return false;
    if (recA.expireDate !== recB.expireDate) return false;
    const tA = Array.isArray(recA.thresholds) ? recA.thresholds : [];
    const tB = Array.isArray(recB.thresholds) ? recB.thresholds : [];
    if (tA.length !== tB.length) return false;
    for (let i = 0; i < tA.length; i++) {
      if (tA[i] !== tB[i]) return false;
    }
  }
  return true;
}

export function collectDueAlerts(evaluated, storageData) {
  const prevNotified = isObject(storageData?.notified) ? storageData.notified : {};
  const nextNotified = {};
  const alerts = [];

  for (const item of evaluated.items) {
    const prev = isObject(prevNotified[item.id]) ? prevNotified[item.id] : null;
    if (!item.enabled || !item.validDate) {
      if (prev && typeof prev.expireDate === 'string' && Array.isArray(prev.thresholds)) {
        nextNotified[item.id] = {
          expireDate: prev.expireDate,
          thresholds: prev.thresholds.map(String),
        };
      }
      continue;
    }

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

    const sameExpire = prev && prev.expireDate === item.expireDate && Array.isArray(prev.thresholds);
    const storedSet = sameExpire ? new Set(prev.thresholds.map(String)) : new Set();

    if (tier === null) {
      if (sameExpire && storedSet.size > 0) {
        nextNotified[item.id] = {
          expireDate: item.expireDate,
          thresholds: [...storedSet],
        };
      }
      continue;
    }

    if (!storedSet.has(tier)) {
      alerts.push({ item, tier });
      const nextSet = new Set(storedSet);
      nextSet.add(tier);
      for (const t of item.remindDays) {
        if (tier === 'expired' || (tierNum !== null && t >= tierNum)) {
          nextSet.add(String(t));
        }
      }
      nextNotified[item.id] = {
        expireDate: item.expireDate,
        thresholds: [...nextSet],
      };
    } else {
      nextNotified[item.id] = {
        expireDate: item.expireDate,
        thresholds: [...storedSet],
      };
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

export function formatAlertNotification(alerts, todayKey) {
  if (alerts.length === 1) {
    const { item } = alerts[0];
    const title = `到期提醒：${item.name}（${item.statusText}）`;
    const parts = [
      `项目：${item.name}`,
      `状态：${statusEmojiTag(item.status)} ${item.statusText}`,
      `到期日期：${item.expireDate}`,
      `周期：${item.cycleLabel}${item.price ? ` · ${item.price}` : ''}`,
    ];
    if (item.renewUrl) parts.push(`续费链接：${item.renewUrl}`);
    if (item.note) parts.push(`备注：${item.note}`);
    return { title, message: parts.join('\n') };
  }

  const title = `到期提醒：共有 ${alerts.length} 项达到提醒阈值（${todayKey}）`;
  const lines = alerts.map(({ item }) => {
    const meta = [item.expireDate, item.cycleLabel, item.price].filter(Boolean).join(' · ');
    const base = `- ${statusEmojiTag(item.status)} ${item.name}：${item.statusText}（${meta}）`;
    return item.renewUrl ? `${base}\n  续费：${item.renewUrl}` : base;
  });
  return { title, message: lines.join('\n') };
}

export function formatSummaryNotification(evaluated) {
  const { today, items, counts } = evaluated;
  const active = items.filter(item => item.enabled && item.validDate);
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
    const price = item.price ? ` · ${item.price}` : '';
    return `- ${statusEmojiTag(item.status)} ${item.name}：${item.statusText}（${item.expireDate}${price}）`;
  });
  return {
    title,
    message: `${header}\n\n${lines.join('\n')}`,
  };
}
