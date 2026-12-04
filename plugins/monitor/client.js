const DEFAULT_REMIND_DAYS = [30, 7, 3, 1, 0];

const CATEGORIES = {
  vps: { label: 'VPS / 服务器', shortLabel: 'VPS' },
  proxy: { label: '梯子 / 节点', shortLabel: '节点' },
  ai: { label: 'AI 订阅', shortLabel: 'AI' },
  domain: { label: '域名 / 证书', shortLabel: '域名' },
  member: { label: '会员 / 服务', shortLabel: '会员' },
  other: { label: '其他', shortLabel: '其他' },
};

const CYCLES = {
  none: { label: '一次性', months: 0 },
  monthly: { label: '月付', months: 1 },
  quarterly: { label: '季付', months: 3 },
  semiannual: { label: '半年付', months: 6 },
  yearly: { label: '年付', months: 12 },
};

const categoryOptions = Object.entries(CATEGORIES).map(([value, item]) => ({
  value,
  label: item.label,
}));

const cycleOptions = Object.entries(CYCLES).map(([value, item]) => ({
  value,
  label: item.label,
}));

export const manifest = {
  id: 'ext-monitor',
  name: '到期监控',
  version: '1.0.1',
  identifiers: ['ext-monitor.stage'],
  permissions: ['data.storage'],
  prerequisites: [{ id: 'ext-notify', name: '通知' }],
  workArea: { anchor: 'fullscreen' },
  dynamicWorkArea: true,
  description: '监控 VPS、订阅、域名等服务到期日期，以 macOS 台前调度风格在首页展示并联动通知插件告警。',
  settings: {
    version: 1,
    sections: [
      {
        id: 'items',
        title: '到期监控项',
        description: '维护 VPS、域名、订阅与会员到期时间，首页台前调度卡片与后台巡检共用此列表。',
        fields: [
          {
            key: 'items.list',
            type: 'list',
            label: '监控列表',
            itemLabel: '监控项',
            fields: [
              {
                key: 'name',
                type: 'text',
                label: '名称',
                required: true,
                placeholder: '例如 香港 VPS / Claude Pro / 主域名',
              },
              {
                key: 'category',
                type: 'select',
                label: '分类',
                default: 'vps',
                options: categoryOptions,
              },
              {
                key: 'expireDate',
                type: 'text',
                label: '到期日期',
                required: true,
                pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',
                placeholder: 'YYYY-MM-DD，例如 2027-03-15',
              },
              {
                key: 'cycle',
                type: 'select',
                label: '续费周期',
                default: 'monthly',
                options: cycleOptions,
              },
              {
                key: 'price',
                type: 'text',
                label: '费用',
                placeholder: '可选，例如 $5/月 或 ¥68/年',
              },
              {
                key: 'remindDays',
                type: 'text',
                label: '提前提醒天数',
                placeholder: '留空使用全局默认（如 30,7,3,1,0）',
              },
              {
                key: 'renewUrl',
                type: 'text',
                label: '续费链接',
                placeholder: '可选，https://…',
              },
              {
                key: 'note',
                type: 'textarea',
                label: '备注',
                rows: 2,
                placeholder: '可选，账号、IP 或续费说明',
              },
              {
                key: 'enabled',
                type: 'boolean',
                label: '启用监控',
                default: true,
              },
            ],
          },
        ],
      },
      {
        id: 'display',
        title: '台前调度外观',
        description: '参考 macOS 台前调度的侧边透视叠卡与平滑切卡交互。',
        fields: [
          {
            key: 'display.enabled',
            type: 'boolean',
            label: '在首页显示台前调度卡片',
            default: true,
          },
          {
            key: 'display.dockSide',
            type: 'select',
            label: '侧边停靠位置',
            default: 'left',
            options: [
              { value: 'left', label: '屏幕左侧（推荐）' },
              { value: 'right', label: '屏幕右侧' },
            ],
            visibleWhen: { key: 'display.enabled', equals: true },
          },
          {
            key: 'display.cardTheme',
            type: 'select',
            label: '卡片材质风格',
            default: 'glass-dark',
            options: [
              { value: 'glass-dark', label: '深色毛玻璃（推荐，适配壁纸首页）' },
              { value: 'glass-light', label: '浅色毛玻璃' },
              { value: 'auto', label: '跟随系统明暗主题' },
            ],
            visibleWhen: { key: 'display.enabled', equals: true },
          },
          {
            key: 'display.autoHide',
            type: 'boolean',
            label: '自动隐藏（鼠标贴边呼出）',
            description: '开启后侧边卡片默认收起，鼠标移至停靠边缘时滑出预览。',
            default: false,
            visibleWhen: { key: 'display.enabled', equals: true },
          },
          {
            key: 'display.defaultExpanded',
            type: 'boolean',
            label: '打开首页时默认展开首张台前卡',
            default: false,
            visibleWhen: { key: 'display.enabled', equals: true },
          },
          {
            key: 'display.groupMode',
            type: 'select',
            label: '侧边卡片分组叠放',
            default: 'auto',
            options: [
              { value: 'auto', label: '自动（超出槽位数时按分类叠放）' },
              { value: 'category', label: '始终按分类叠放' },
              { value: 'flat', label: '逐项平铺不叠放' },
            ],
            visibleWhen: { key: 'display.enabled', equals: true },
          },
          {
            key: 'display.maxSlots',
            type: 'number',
            label: '最大侧边槽位数',
            min: 2,
            max: 8,
            step: 1,
            default: 5,
            visibleWhen: { key: 'display.enabled', equals: true },
          },
        ],
      },
      {
        id: 'notify',
        title: '巡检与通知联动',
        description: '通过通知插件（ext-notify）推送到期告警与周期汇总。同一到期日的相同提醒档位只会推送一次。',
        fields: [
          {
            key: 'notify.enabled',
            type: 'boolean',
            label: '启用后台到期通知',
            default: true,
          },
          {
            key: 'notify.profile',
            type: 'text',
            label: '通知目标名称',
            placeholder: '留空使用 ext-notify 默认目标',
            visibleWhen: { key: 'notify.enabled', equals: true },
          },
          {
            key: 'notify.defaultRemindDays',
            type: 'text',
            label: '全局默认提醒天数',
            description: '逗号分隔的剩余天数阈值，0 表示到期当天。',
            default: '30,7,3,1,0',
            visibleWhen: { key: 'notify.enabled', equals: true },
          },
          {
            key: 'notify.checkIntervalMinutes',
            type: 'number',
            label: '后台巡检间隔（分钟）',
            min: 5,
            max: 1440,
            step: 5,
            default: 60,
            visibleWhen: { key: 'notify.enabled', equals: true },
          },
          {
            key: 'notify.digestMode',
            type: 'select',
            label: '定时汇总简报',
            default: 'off',
            options: [
              { value: 'off', label: '关闭' },
              { value: 'daily', label: '每日汇总' },
              { value: 'weekly', label: '每周一汇总' },
            ],
            visibleWhen: { key: 'notify.enabled', equals: true },
          },
          {
            key: 'notify.digestHour',
            type: 'number',
            label: '汇总推送时段（小时，0–23）',
            min: 0,
            max: 23,
            step: 1,
            default: 9,
            visibleWhen: [
              { key: 'notify.enabled', equals: true },
              { key: 'notify.digestMode', notEquals: 'off' },
            ],
          },
          {
            key: 'notify.checkNow',
            type: 'action',
            label: '立即巡检',
            buttonLabel: '立即检查并推送告警',
            busyLabel: '巡检中…',
            actionId: 'check-now',
            backendRoute: 'check',
            description: '支持直接使用当前表单参数检查；草稿模式不会写入去重记录。',
          },
          {
            key: 'notify.sendSummary',
            type: 'action',
            label: '推送汇总',
            buttonLabel: '发送当前汇总到通知渠道',
            busyLabel: '发送中…',
            actionId: 'send-summary',
            backendRoute: 'test-summary',
            description: '立即把当前监控列表状态汇总发送到通知渠道，可用于验证联动。',
          },
        ],
      },
    ],
  },
};

const STYLE_ID = 'ext-monitor-stage-style';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function clampInt(value, min, max, fallback) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

function formatCalendarKey(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function parseCalendarDate(raw) {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day, key: formatCalendarKey(year, month, day) };
}

function formatLocalDate(nowMs = Date.now()) {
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

function diffCalendarDays(fromDate, toDate) {
  const fromUtc = Date.UTC(fromDate.year, fromDate.month - 1, fromDate.day);
  const toUtc = Date.UTC(toDate.year, toDate.month - 1, toDate.day);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

function shiftCalendarMonths(date, deltaMonths) {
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

function parseRemindDays(raw, fallback = DEFAULT_REMIND_DAYS) {
  const copy = [...fallback];
  if (raw === undefined || raw === null) return copy;
  if (Array.isArray(raw)) {
    const parsed = raw
      .map(n => (typeof n === 'number' ? Math.trunc(n) : Number.parseInt(String(n), 10)))
      .filter(n => Number.isFinite(n) && n >= 0 && n <= 3650);
    return parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => b - a) : copy;
  }
  if (typeof raw !== 'string') return copy;
  const trimmed = raw.trim();
  if (!trimmed) return copy;
  const parsed = [];
  for (const token of trimmed.split(/[\s,，、;；]+/).filter(Boolean)) {
    if (!/^\d+$/.test(token)) continue;
    const val = Number.parseInt(token, 10);
    if (Number.isFinite(val) && val >= 0 && val <= 3650) parsed.push(val);
  }
  return parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => b - a) : copy;
}

function safeHttpUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

function readMonitorConfig(rawConfig) {
  const root = isObject(rawConfig) ? rawConfig : {};
  const rawItems = isObject(root.items) ? root.items : {};
  const list = Array.isArray(rawItems.list) ? rawItems.list.filter(isObject) : [];
  const rawDisplay = isObject(root.display) ? root.display : {};
  const rawNotify = isObject(root.notify) ? root.notify : {};

  return {
    items: { list },
    display: {
      enabled: rawDisplay.enabled !== false,
      dockSide: rawDisplay.dockSide === 'right' ? 'right' : 'left',
      cardTheme: ['glass-dark', 'glass-light', 'auto'].includes(rawDisplay.cardTheme)
        ? rawDisplay.cardTheme
        : 'glass-dark',
      autoHide: rawDisplay.autoHide === true,
      defaultExpanded: rawDisplay.defaultExpanded === true,
      groupMode: ['auto', 'category', 'flat'].includes(rawDisplay.groupMode) ? rawDisplay.groupMode : 'auto',
      maxSlots: clampInt(rawDisplay.maxSlots, 2, 8, 5),
    },
    notify: {
      enabled: rawNotify.enabled !== false,
      profile: typeof rawNotify.profile === 'string' ? rawNotify.profile.trim() : '',
      defaultRemindDays: parseRemindDays(rawNotify.defaultRemindDays, DEFAULT_REMIND_DAYS),
    },
  };
}

function resolveSurfaceTheme(cardTheme, hostTheme) {
  if (cardTheme === 'glass-light') return 'glass-light';
  if (cardTheme === 'auto') return hostTheme === 'dark' ? 'glass-dark' : 'glass-light';
  return 'glass-dark';
}

function evaluateClientState(config, nowMs = Date.now()) {
  const today = formatLocalDate(nowMs);
  const rawList = Array.isArray(config?.items?.list) ? config.items.list : [];
  const defaultRemind = parseRemindDays(config?.notify?.defaultRemindDays, DEFAULT_REMIND_DAYS);

  const items = rawList.map((raw, idx) => {
    const item = isObject(raw) ? raw : {};
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `item-${idx + 1}`;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '未命名项目';
    const category = Object.hasOwn(CATEGORIES, item.category) ? item.category : 'other';
    const categoryInfo = CATEGORIES[category];
    const cycle = Object.hasOwn(CYCLES, item.cycle) ? item.cycle : 'none';
    const cycleInfo = CYCLES[cycle];
    const expireDate = typeof item.expireDate === 'string' ? item.expireDate.trim() : '';
    const price = typeof item.price === 'string' ? item.price.trim() : '';
    const renewUrl = safeHttpUrl(item.renewUrl);
    const note = typeof item.note === 'string' ? item.note.trim() : '';
    const enabled = item.enabled !== false;
    const remindDays = parseRemindDays(item.remindDays, defaultRemind);
    const parsed = parseCalendarDate(expireDate);
    const validDate = parsed !== null;
    const daysLeft = parsed ? diffCalendarDays(today, parsed) : null;

    let status = 'normal';
    let urgencyRank = 3;
    let statusText = '';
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
      const warnThreshold = Math.max(7, remindDays[0] || 0);
      status = daysLeft <= warnThreshold ? 'warning' : 'normal';
      urgencyRank = status === 'warning' ? 2 : 3;
      statusText = `${daysLeft} 天后到期`;
    }

    let progress = 0;
    if (parsed && enabled) {
      if (cycleInfo.months > 0) {
        const prevStart = shiftCalendarMonths(parsed, -cycleInfo.months);
        const totalDays = Math.max(1, diffCalendarDays(prevStart, parsed));
        progress = clamp(diffCalendarDays(prevStart, today) / totalDays, 0, 1);
      } else {
        const horizon = Math.max(30, remindDays[0] || 30);
        progress = clamp(1 - daysLeft / horizon, 0, 1);
      }
    }

    return {
      id,
      name,
      category,
      categoryLabel: categoryInfo.label,
      categoryShortLabel: categoryInfo.shortLabel,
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
      daysLeft,
      status,
      urgencyRank,
      statusText,
      progress,
    };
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

function buildStageSlots(items, display) {
  const active = items.filter(item => item.enabled);
  const maxSlots = display.maxSlots || 5;
  if (active.length === 0) return [];

  const useCategoryGroup =
    display.groupMode === 'category' ||
    (display.groupMode === 'auto' && active.length > maxSlots);

  if (!useCategoryGroup) {
    if (active.length <= maxSlots) {
      return active.map(item => ({
        id: `item:${item.id}`,
        kind: 'single',
        label: item.name,
        lead: item,
        items: [item],
      }));
    }
    const directCount = Math.max(1, maxSlots - 1);
    const slots = active.slice(0, directCount).map(item => ({
      id: `item:${item.id}`,
      kind: 'single',
      label: item.name,
      lead: item,
      items: [item],
    }));
    const rest = active.slice(directCount);
    slots.push({
      id: 'group:overflow',
      kind: 'stack',
      label: `其余 ${rest.length} 项`,
      lead: rest[0],
      items: rest,
    });
    return slots;
  }

  const byCat = new Map();
  for (const item of active) {
    const key = item.category || 'other';
    if (!byCat.has(key)) byCat.set(key, []);
    byCat.get(key).push(item);
  }

  const slots = [];
  for (const [catKey, groupItems] of byCat.entries()) {
    const lead = groupItems[0];
    slots.push({
      id: groupItems.length === 1 ? `item:${lead.id}` : `cat:${catKey}`,
      kind: groupItems.length === 1 ? 'single' : 'stack',
      label: groupItems.length === 1 ? lead.name : lead.categoryLabel,
      lead,
      items: groupItems,
    });
  }

  if (slots.length > maxSlots) {
    const kept = slots.slice(0, maxSlots - 1);
    const mergedItems = slots.slice(maxSlots - 1).flatMap(s => s.items);
    kept.push({
      id: 'group:other',
      kind: 'stack',
      label: `其他 ${mergedItems.length} 项`,
      lead: mergedItems[0],
      items: mergedItems,
    });
    return kept;
  }
  return slots;
}

function statusBadgeText(status) {
  switch (status) {
    case 'expired':
      return '已过期';
    case 'critical':
      return '紧急';
    case 'warning':
      return '临期';
    case 'invalid':
      return '日期无效';
    case 'disabled':
      return '已停用';
    default:
      return '正常';
  }
}

function countdownParts(item) {
  if (!item.enabled) return { num: '停用', unit: '', compact: '已停用' };
  if (!item.validDate || item.daysLeft === null) return { num: '无效', unit: '', compact: '日期无效' };
  if (item.daysLeft < 0) {
    const over = Math.abs(item.daysLeft);
    return { num: `-${over}`, unit: '天', compact: `逾期 ${over} 天` };
  }
  if (item.daysLeft === 0) return { num: '今天', unit: '到期', compact: '今天到期' };
  return { num: String(item.daysLeft), unit: '天后到期', compact: `${item.daysLeft} 天` };
}

function prefersReducedMotion(doc) {
  try {
    return Boolean(doc?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

const STAGE_CSS = `
:host {
  display: block;
}
.sm-root {
  --sm-surface: rgba(25, 23, 29, 0.54);
  --sm-surface-hover: rgba(31, 29, 37, 0.72);
  --sm-surface-strong: rgba(20, 21, 28, 0.92);
  --sm-surface-back: rgba(25, 23, 29, 0.34);
  --sm-border: rgba(255, 255, 255, 0.15);
  --sm-border-hover: rgba(255, 255, 255, 0.3);
  --sm-highlight: rgba(255, 255, 255, 0.16);
  --sm-shadow: 0 28px 64px rgba(0, 0, 0, 0.56), 0 6px 20px rgba(0, 0, 0, 0.34);
  --sm-thumb-shadow: -8px 12px 24px rgba(0, 0, 0, 0.34);
  --sm-hover-halo: 0 0 16px 2px rgba(64, 57, 76, 0.48), -10px 16px 30px rgba(0, 0, 0, 0.44);
  --sm-fg: #ffffff;
  --sm-muted: rgba(255, 255, 255, 0.72);
  --sm-accent: #5b8cff;
  --sm-accent-fg: #ffffff;
  --sm-danger: #ff6b63;
  --sm-warning: #fbbf24;
  --sm-ok: #34d399;
  --sm-track: rgba(255, 255, 255, 0.15);
  --sm-pill-bg: rgba(255, 255, 255, 0.11);
  --sm-pill-bg-hover: rgba(255, 255, 255, 0.18);
  --sm-spring: cubic-bezier(0.22, 1, 0.36, 1);

  position: fixed;
  inset: 0;
  pointer-events: none;
  font-family: var(--sp-font, -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Noto Sans SC', sans-serif);
  color: var(--sm-fg);
  z-index: 1;
}
.sm-root[data-surface="glass-light"] {
  --sm-surface: rgba(255, 255, 255, 0.72);
  --sm-surface-hover: rgba(255, 255, 255, 0.86);
  --sm-surface-strong: rgba(255, 255, 255, 0.92);
  --sm-surface-back: rgba(255, 255, 255, 0.46);
  --sm-border: rgba(15, 23, 42, 0.12);
  --sm-border-hover: rgba(15, 23, 42, 0.22);
  --sm-highlight: rgba(255, 255, 255, 0.8);
  --sm-shadow: 0 18px 46px rgba(15, 23, 42, 0.16), 0 4px 14px rgba(15, 23, 42, 0.08);
  --sm-thumb-shadow: -8px 14px 28px rgba(15, 23, 42, 0.16);
  --sm-hover-halo: -10px 18px 34px rgba(15, 23, 42, 0.22);
  --sm-fg: #1c1f24;
  --sm-muted: #5a6270;
  --sm-accent: #3370ff;
  --sm-accent-fg: #ffffff;
  --sm-danger: #d83931;
  --sm-warning: #d97706;
  --sm-ok: #10b981;
  --sm-track: rgba(15, 23, 42, 0.09);
  --sm-pill-bg: rgba(15, 23, 42, 0.06);
  --sm-pill-bg-hover: rgba(15, 23, 42, 0.12);
}

/* Status color tokens */
[data-status="expired"], [data-status="critical"] { --tone: var(--sm-danger); }
[data-status="warning"] { --tone: var(--sm-warning); }
[data-status="normal"] { --tone: var(--sm-accent); }
[data-status="invalid"], [data-status="disabled"] { --tone: var(--sm-muted); }

/* Edge Hover Sensor & Grabber (when autoHide is enabled) */
.sm-edge-sensor {
  position: fixed;
  top: 50%;
  transform: translateY(-50%);
  width: 18px;
  height: min(320px, 52vh);
  pointer-events: auto;
  display: flex;
  align-items: center;
  z-index: 2;
}
.sm-root[data-dock="left"] .sm-edge-sensor { left: 0; justify-content: flex-start; }
.sm-root[data-dock="right"] .sm-edge-sensor { right: 0; justify-content: flex-end; }
.sm-edge-sensor[hidden] { display: none; }

.sm-grabber {
  appearance: none;
  border: 1px solid var(--sm-border);
  background: var(--sm-surface);
  backdrop-filter: blur(18px) saturate(160%);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
  padding: 0;
  width: 10px;
  height: 64px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: var(--sm-thumb-shadow);
  transition: width 0.25s var(--sm-spring), height 0.25s var(--sm-spring), opacity 0.25s ease;
  opacity: 0.88;
}
.sm-root[data-dock="left"] .sm-grabber { border-left: none; border-radius: 0 999px 999px 0; }
.sm-root[data-dock="right"] .sm-grabber { border-right: none; border-radius: 999px 0 0 999px; }
.sm-edge-sensor:hover .sm-grabber,
.sm-grabber:focus-visible {
  width: 14px;
  height: 78px;
  opacity: 1;
}
.sm-grabber-dot {
  width: 4px;
  height: 20px;
  border-radius: 999px;
  background: var(--tone, var(--sm-accent));
}

/* Side Thumbnail Strip ("The Cast") */
.sm-strip {
  position: fixed;
  top: 50%;
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 12px 4px;
  max-height: calc(100vh - 80px);
  perspective: 840px;
  transform-style: preserve-3d;
  pointer-events: none;
  z-index: 3;
  transition: transform 0.42s var(--sm-spring), opacity 0.3s ease;
}
.sm-root[data-dock="left"] .sm-strip {
  left: 10px;
  transform: translate3d(0, -50%, 0);
}
.sm-root[data-dock="right"] .sm-strip {
  right: 10px;
  transform: translate3d(0, -50%, 0);
}
.sm-root[data-dock="left"][data-collapsed="true"] .sm-strip {
  transform: translate3d(-125%, -50%, 0);
  opacity: 0;
}
.sm-root[data-dock="right"][data-collapsed="true"] .sm-strip {
  transform: translate3d(125%, -50%, 0);
  opacity: 0;
}

/* Thumbnail Slot */
.sm-slot {
  position: relative;
  width: clamp(120px, 10.5vw, 146px);
  height: 68px;
  transform-style: preserve-3d;
  pointer-events: auto;
  transition: transform 0.42s var(--sm-spring), opacity 0.32s ease;
}
.sm-slot.is-empty {
  height: 58px;
  opacity: 0.9;
}
.sm-slot.is-empty:hover,
.sm-slot.is-empty:focus-within {
  opacity: 1;
}
.sm-root[data-collapsed="true"] .sm-slot {
  pointer-events: none;
}

.sm-stack-layer {
  position: absolute;
  inset: 0;
  border-radius: 14px;
  background: var(--sm-surface-back);
  border: 1px solid var(--sm-border);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  pointer-events: none;
  transition: transform 0.42s var(--sm-spring), opacity 0.3s ease;
}

.sm-root[data-dock="left"] .sm-slot {
  transform-origin: left center;
  transform: rotateY(18deg) translateZ(0);
}
.sm-root[data-dock="right"] .sm-slot {
  transform-origin: right center;
  transform: rotateY(-18deg) translateZ(0);
}
.sm-root[data-dock="left"] .sm-stack-back-1 { transform: translate3d(5px, -5px, -10px); opacity: 0.78; }
.sm-root[data-dock="left"] .sm-stack-back-2 { transform: translate3d(10px, -10px, -20px); opacity: 0.48; }
.sm-root[data-dock="right"] .sm-stack-back-1 { transform: translate3d(-5px, -5px, -10px); opacity: 0.78; }
.sm-root[data-dock="right"] .sm-stack-back-2 { transform: translate3d(-10px, -10px, -20px); opacity: 0.48; }

.sm-root[data-dock="left"] .sm-slot:hover,
.sm-root[data-dock="left"] .sm-slot:focus-within {
  transform: rotateY(2deg) translate3d(12px, -2px, 24px) scale(1.045);
  z-index: 5;
}
.sm-root[data-dock="right"] .sm-slot:hover,
.sm-root[data-dock="right"] .sm-slot:focus-within {
  transform: rotateY(-2deg) translate3d(-12px, -2px, 24px) scale(1.045);
  z-index: 5;
}
.sm-root[data-dock="left"] .sm-slot:hover .sm-stack-back-1 { transform: translate3d(9px, -8px, -10px) rotate(-1.5deg); }
.sm-root[data-dock="left"] .sm-slot:hover .sm-stack-back-2 { transform: translate3d(17px, -15px, -20px) rotate(-3deg); }
.sm-root[data-dock="right"] .sm-slot:hover .sm-stack-back-1 { transform: translate3d(-9px, -8px, -10px) rotate(1.5deg); }
.sm-root[data-dock="right"] .sm-slot:hover .sm-stack-back-2 { transform: translate3d(-17px, -15px, -20px) rotate(3deg); }

.sm-slot.is-staged {
  opacity: 0.48;
}
.sm-root[data-dock="left"] .sm-slot.is-staged {
  transform: rotateY(20deg) translate3d(-4px, 0, -14px) scale(0.88);
}
.sm-root[data-dock="right"] .sm-slot.is-staged {
  transform: rotateY(-20deg) translate3d(4px, 0, -14px) scale(0.88);
}
.sm-root[data-dock="left"] .sm-slot.is-staged:hover {
  opacity: 0.9;
  transform: rotateY(4deg) translate3d(8px, 0, 14px) scale(0.96);
}
.sm-root[data-dock="right"] .sm-slot.is-staged:hover {
  opacity: 0.9;
  transform: rotateY(-4deg) translate3d(-8px, 0, 14px) scale(0.96);
}

.sm-thumb-btn {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 14px;
  border: 1px solid var(--sm-border);
  box-shadow: inset 0 1px 0 var(--sm-highlight), var(--sm-thumb-shadow);
  background: var(--sm-surface);
  backdrop-filter: blur(22px) saturate(165%);
  -webkit-backdrop-filter: blur(22px) saturate(165%);
  padding: 8px 10px 9px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  text-align: left;
  cursor: pointer;
  color: inherit;
  font: inherit;
  outline: none;
  overflow: hidden;
  transition: border-color 0.2s ease, background 0.2s ease, box-shadow 0.22s ease;
}
.sm-slot:hover .sm-thumb-btn,
.sm-slot:focus-within .sm-thumb-btn {
  background: var(--sm-surface-hover);
  border-color: var(--sm-border-hover);
  box-shadow: inset 0 1px 0 var(--sm-highlight), var(--sm-hover-halo);
}
.sm-thumb-btn:focus-visible {
  border-color: var(--sm-accent);
  box-shadow: 0 0 0 2px var(--sm-accent), var(--sm-hover-halo);
}
.sm-slot.is-staged .sm-thumb-btn {
  border-color: var(--tone, var(--sm-accent));
}

.sm-thumb-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.sm-thumb-cat {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--sm-muted);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sm-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--tone, var(--sm-accent));
  flex: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--tone, var(--sm-accent)) 22%, transparent);
}
.sm-stack-count {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--sm-pill-bg);
  color: var(--sm-muted);
  flex: none;
}
.sm-thumb-mid {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.sm-thumb-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--sm-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex: 1;
}
.sm-thumb-days {
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--tone, var(--sm-fg));
  flex: none;
}
.sm-thumb-bar {
  width: 100%;
  height: 3px;
  border-radius: 999px;
  background: var(--sm-track);
  overflow: hidden;
}
.sm-thumb-bar > i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--tone, var(--sm-accent));
  transition: width 0.35s var(--sm-spring);
}

/* Active Stage Container & Card */
.sm-stage-wrap {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  pointer-events: none;
  z-index: 4;
}
.sm-root[data-dock="left"] .sm-stage-wrap { padding-left: 196px; }
.sm-root[data-dock="right"] .sm-stage-wrap { padding-right: 196px; }
.sm-stage-wrap[hidden] { display: none; }

.sm-stage-card {
  pointer-events: auto;
  width: min(440px, 100%);
  max-height: min(620px, calc(100vh - 48px));
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px 20px;
  border-radius: 20px;
  border: 1px solid var(--sm-border);
  background: var(--sm-surface-strong);
  backdrop-filter: blur(36px) saturate(180%);
  -webkit-backdrop-filter: blur(36px) saturate(180%);
  box-shadow: inset 0 1px 0 var(--sm-highlight), var(--sm-shadow);
  overflow: hidden;
  will-change: transform, opacity;
}

.sm-stage-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.sm-stage-title-group {
  min-width: 0;
  flex: 1;
}
.sm-stage-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 6px;
}
.sm-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--sm-pill-bg);
  color: var(--sm-muted);
}
.sm-pill-tone {
  color: var(--tone, var(--sm-accent));
  background: color-mix(in srgb, var(--tone, var(--sm-accent)) 14%, transparent);
}
.sm-stage-title {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--sm-fg);
  word-break: break-word;
}
.sm-stage-tools {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.sm-icon-btn {
  appearance: none;
  border: 1px solid transparent;
  background: var(--sm-pill-bg);
  color: var(--sm-muted);
  border-radius: 10px;
  padding: 6px 9px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
}
.sm-icon-btn:hover {
  color: var(--sm-fg);
  background: var(--sm-pill-bg-hover);
  border-color: var(--sm-border);
}
.sm-icon-btn.is-active {
  color: var(--sm-accent);
  background: color-mix(in srgb, var(--sm-accent) 14%, transparent);
}
.sm-icon-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

/* Stack Group Switcher */
.sm-group-tabs {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: none;
}
.sm-group-tabs::-webkit-scrollbar { display: none; }
.sm-group-tab {
  appearance: none;
  border: 1px solid var(--sm-border);
  background: transparent;
  color: var(--sm-muted);
  border-radius: 10px;
  padding: 5px 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.2s var(--sm-spring);
}
.sm-group-tab:hover { color: var(--sm-fg); }
.sm-group-tab.is-current {
  background: var(--sm-pill-bg);
  color: var(--sm-fg);
  border-color: var(--tone, var(--sm-accent));
}

/* Hero Countdown */
.sm-hero {
  padding: 14px 16px;
  border-radius: 14px;
  background: var(--sm-pill-bg);
  border: 1px solid var(--sm-border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sm-hero-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.sm-hero-count {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.sm-hero-num {
  font-size: 34px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--tone, var(--sm-fg));
}
.sm-hero-unit {
  font-size: 13px;
  font-weight: 600;
  color: var(--sm-muted);
}
.sm-hero-status {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--tone, var(--sm-muted));
}
.sm-progress-track {
  height: 7px;
  border-radius: 999px;
  background: var(--sm-track);
  overflow: hidden;
}
.sm-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--tone, var(--sm-accent));
  transition: width 0.45s var(--sm-spring);
}
.sm-hero-sub {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--sm-muted);
}

/* Metadata Grid */
.sm-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.sm-meta-cell {
  padding: 9px 11px;
  border-radius: 12px;
  background: var(--sm-pill-bg);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sm-meta-label {
  font-size: 11px;
  color: var(--sm-muted);
}
.sm-meta-val {
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  word-break: break-word;
}

.sm-note {
  padding: 9px 11px;
  border-radius: 12px;
  background: var(--sm-pill-bg);
  font-size: 12.5px;
  color: var(--sm-muted);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 84px;
  overflow-y: auto;
}

/* Overview List Mode inside Stage Card */
.sm-overview-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  max-height: 360px;
  padding-right: 2px;
}
.sm-overview-row {
  appearance: none;
  border: 1px solid var(--sm-border);
  background: var(--sm-pill-bg);
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.18s ease, transform 0.2s var(--sm-spring);
}
.sm-overview-row:hover {
  border-color: var(--tone, var(--sm-accent));
  transform: translateY(-1px);
}
.sm-overview-main {
  min-width: 0;
  flex: 1;
}
.sm-overview-name {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sm-overview-sub {
  font-size: 11.5px;
  color: var(--sm-muted);
}
.sm-overview-right {
  font-size: 12.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--tone, var(--sm-fg));
  flex: none;
}

/* Footer Actions */
.sm-stage-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 2px;
}
.sm-btn-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.sm-btn {
  appearance: none;
  text-decoration: none;
  border: 1px solid var(--sm-border);
  background: var(--sm-pill-bg);
  color: var(--sm-fg);
  border-radius: 11px;
  padding: 8px 13px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: transform 0.18s var(--sm-spring), border-color 0.18s ease, opacity 0.18s ease;
}
.sm-btn:hover {
  border-color: var(--sm-accent);
  background: var(--sm-pill-bg-hover);
}
.sm-btn:active { transform: scale(0.97); }
.sm-btn:disabled { opacity: 0.55; cursor: default; transform: none; }
.sm-btn-primary {
  background: var(--sm-accent);
  color: var(--sm-accent-fg);
  border-color: transparent;
}
.sm-btn-primary:hover {
  border-color: transparent;
  filter: brightness(1.06);
}

.sm-empty-body {
  padding: 18px 14px;
  border-radius: 14px;
  background: var(--sm-pill-bg);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.sm-empty-body p {
  font-size: 13px;
  color: var(--sm-muted);
  max-width: 300px;
}

.sm-foot-meta {
  font-size: 11px;
  color: var(--sm-muted);
}

@media (max-width: 1180px) {
  .sm-slot {
    width: 114px;
    height: 64px;
  }
  .sm-slot.is-empty {
    height: 54px;
  }
}

@media (max-width: 720px) {
  .sm-root[data-dock="left"] .sm-strip { left: 8px; gap: 9px; }
  .sm-root[data-dock="right"] .sm-strip { right: 8px; gap: 9px; }
  .sm-slot { width: 112px; height: 60px; }
  .sm-slot.is-empty { height: 52px; }
  .sm-root[data-dock="left"] .sm-stage-wrap,
  .sm-root[data-dock="right"] .sm-stage-wrap {
    padding: 16px;
  }
  .sm-stage-card {
    padding: 15px 16px;
    border-radius: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sm-strip,
  .sm-slot,
  .sm-stack-layer,
  .sm-grabber,
  .sm-progress-fill,
  .sm-thumb-bar > i,
  .sm-overview-row,
  .sm-btn {
    transition: none !important;
  }
}
`;

export function createMonitorFrontend() {
  let active = false;
  let currentCtx = null;
  let rootEl = null;
  let sensorEl = null;
  let grabberDotEl = null;
  let stripEl = null;
  let stageWrapEl = null;
  let stageCardEl = null;
  let styleEl = null;

  let backendSummary = null;
  let currentHostTheme = 'light';
  let stagedSlotId = null;
  let stagedItemId = null;
  let overviewMode = false;
  let peekVisible = false;
  let peekTimer = null;
  let renewingId = null;
  let refreshing = false;
  let lastClickRect = null;
  let closeAnim = null;
  let closeTimer = null;
  let abortController = null;
  let cleanups = [];

  function cancelClosing() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (closeAnim) {
      closeAnim.onfinish = null;
      closeAnim.oncancel = null;
      try {
        closeAnim.cancel?.();
      } catch {
        /* ignore */
      }
      closeAnim = null;
    }
    if (stageCardEl) stageCardEl.style.pointerEvents = '';
  }

  function getDisplay() {
    const cfg = readMonitorConfig(currentCtx?.config);
    return cfg.display;
  }

  function getEvaluated() {
    if (backendSummary && Array.isArray(backendSummary.items)) {
      return backendSummary;
    }
    return evaluateClientState(readMonitorConfig(currentCtx?.config));
  }

  function clearPeekTimer() {
    if (peekTimer) {
      clearTimeout(peekTimer);
      peekTimer = null;
    }
  }

  function schedulePeekHide() {
    clearPeekTimer();
    peekTimer = setTimeout(() => {
      peekTimer = null;
      peekVisible = false;
      syncVisibilityAttributes();
    }, 280);
  }

  function showPeek() {
    clearPeekTimer();
    if (!peekVisible) {
      peekVisible = true;
      syncVisibilityAttributes();
    }
  }

  const NARROW_AUTO_HIDE_PX = 1380;
  function isEffectiveAutoHide(display) {
    if (display.autoHide) return true;
    const w = rootEl?.ownerDocument?.defaultView?.innerWidth;
    return typeof w === 'number' && w > 0 && w < NARROW_AUTO_HIDE_PX;
  }

  function syncVisibilityAttributes() {
    if (!rootEl) return;
    const display = getDisplay();
    const stripVisible = display.enabled;
    const stageOpen = stagedSlotId !== null && stripVisible;
    const effectiveAutoHide = isEffectiveAutoHide(display);
    const collapsed = effectiveAutoHide && !peekVisible && !stageOpen;

    rootEl.dataset.dock = display.dockSide;
    rootEl.dataset.surface = resolveSurfaceTheme(display.cardTheme, currentHostTheme);
    rootEl.dataset.collapsed = collapsed ? 'true' : 'false';
    if (stripEl) stripEl.hidden = !stripVisible;
    if (sensorEl) sensorEl.hidden = !stripVisible || !effectiveAutoHide;
    if (stageWrapEl) stageWrapEl.hidden = !stageOpen;
    scheduleWorkAreaReport();
  }

  function scheduleWorkAreaReport() {
    if (!currentCtx || !rootEl) return;
    const win = rootEl.ownerDocument?.defaultView;
    const raf = win?.requestAnimationFrame ?? (fn => setTimeout(fn, 0));
    raf(() => {
      if (!active || !currentCtx || !rootEl) return;
      if (stageWrapEl && !stageWrapEl.hidden && stageCardEl) {
        const r = stageCardEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          currentCtx.reportWorkArea({ x: r.left, y: r.top, width: r.width, height: r.height });
          return;
        }
      }
      if (stripEl && !stripEl.hidden && rootEl.dataset.collapsed !== 'true') {
        const r = stripEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          currentCtx.reportWorkArea({ x: r.left, y: r.top, width: r.width, height: r.height });
          return;
        }
      }
      currentCtx.reportWorkArea(null);
    });
  }

  function animateStageEntrance(sourceRect) {
    if (!stageCardEl || prefersReducedMotion(rootEl?.ownerDocument)) return;
    if (typeof stageCardEl.animate !== 'function') return;
    const targetRect = stageCardEl.getBoundingClientRect();
    if (!targetRect.width || !targetRect.height) return;

    const dockSign = getDisplay().dockSide === 'right' ? 1 : -1;
    let dx = dockSign * 90;
    let dy = 0;
    let sx = 0.72;
    let sy = 0.72;
    const tilt = dockSign * -12;

    if (sourceRect && sourceRect.width > 0 && sourceRect.height > 0) {
      dx = sourceRect.left + sourceRect.width / 2 - (targetRect.left + targetRect.width / 2);
      dy = sourceRect.top + sourceRect.height / 2 - (targetRect.top + targetRect.height / 2);
      sx = clamp(sourceRect.width / targetRect.width, 0.28, 0.95);
      sy = clamp(sourceRect.height / targetRect.height, 0.16, 0.95);
    }

    stageCardEl.animate(
      [
        {
          opacity: 0.25,
          transform: `perspective(1000px) translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy}) rotateY(${tilt}deg)`,
        },
        {
          opacity: 1,
          transform: 'perspective(1000px) translate3d(0, 0, 0) scale(1, 1) rotateY(0deg)',
        },
      ],
      {
        duration: 430,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    );
  }

  function closeStage() {
    if (stagedSlotId === null || closeAnim || closeTimer) return;
    const finishClose = () => {
      cancelClosing();
      if (!active) return;
      stagedSlotId = null;
      stagedItemId = null;
      overviewMode = false;
      lastClickRect = null;
      render();
    };

    if (!stageCardEl || prefersReducedMotion(rootEl?.ownerDocument) || typeof stageCardEl.animate !== 'function') {
      finishClose();
      return;
    }

    stageCardEl.style.pointerEvents = 'none';
    const dockSign = getDisplay().dockSide === 'right' ? 1 : -1;
    const anim = stageCardEl.animate(
      [
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        { opacity: 0, transform: `translate3d(${dockSign * 64}px, 6px, 0) scale(0.84)` },
      ],
      { duration: 210, easing: 'cubic-bezier(0.4, 0, 1, 1)' },
    );
    closeAnim = anim;
    anim.onfinish = finishClose;
    anim.oncancel = finishClose;
    closeTimer = setTimeout(finishClose, 250);
  }

  function selectSlot(slot, thumbEl) {
    const wasClosing = Boolean(closeAnim || closeTimer);
    cancelClosing();
    if (!wasClosing && stagedSlotId === slot.id && !overviewMode) {
      closeStage();
      return;
    }
    const sourceRect = thumbEl?.getBoundingClientRect?.() ?? null;
    lastClickRect = sourceRect;
    stagedSlotId = slot.id;
    stagedItemId = slot.lead.id;
    overviewMode = false;
    render();
    animateStageEntrance(sourceRect);
  }

  async function fetchSummary({ silent = true } = {}) {
    if (!currentCtx?.backend?.request || refreshing) return;
    refreshing = true;
    renderStageOnlyIfOpen();
    try {
      const response = await currentCtx.backend.request(
        'summary',
        abortController ? { signal: abortController.signal } : undefined,
      );
      if (!active) return;
      if (response.ok) {
        const data = await response.json();
        if (!active) return;
        if (data && data.ok && Array.isArray(data.items)) {
          backendSummary = data;
          render();
        }
      } else if (!silent) {
        currentCtx.toast(`刷新状态失败（HTTP ${response.status}）`, 'warn');
      }
    } catch {
      if (!silent && active) {
        currentCtx.toast('无法连接监控后端服务', 'warn');
      }
    } finally {
      refreshing = false;
      if (active) renderStageOnlyIfOpen();
    }
  }

  async function renewItem(item) {
    if (!currentCtx?.backend?.request || renewingId) return;
    renewingId = item.id;
    renderStageOnlyIfOpen();
    try {
      const response = await currentCtx.backend.request('renew', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: item.id }),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        currentCtx.toast(data?.error || `顺延失败（HTTP ${response.status}）`, 'error');
        return;
      }
      if (data.summary && Array.isArray(data.summary.items)) {
        backendSummary = {
          ...(backendSummary || {}),
          ...data.summary,
        };
      }
      currentCtx.toast(data.message || `已顺延至 ${data.expireDate}`, 'success');
      render();
      void fetchSummary({ silent: true });
    } catch (error) {
      if (active) {
        currentCtx.toast(error instanceof Error ? error.message : '续费顺延失败', 'error');
      }
    } finally {
      renewingId = null;
      if (active) renderStageOnlyIfOpen();
    }
  }

  function renderStrip(slots, evaluated) {
    if (!stripEl) return;
    const doc = stripEl.ownerDocument;
    stripEl.replaceChildren();

    if (slots.length === 0) {
      const slotEl = doc.createElement('div');
      slotEl.className = `sm-slot is-empty${stagedSlotId === '__empty__' ? ' is-staged' : ''}`;
      slotEl.dataset.status = 'normal';

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'sm-thumb-btn';
      btn.setAttribute('aria-label', '到期监控：暂无监控项，点击打开引导');

      const top = doc.createElement('div');
      top.className = 'sm-thumb-top';
      const cat = doc.createElement('span');
      cat.className = 'sm-thumb-cat';
      const dot = doc.createElement('i');
      dot.className = 'sm-dot';
      cat.append(dot, doc.createTextNode('到期监控'));
      const addPill = doc.createElement('span');
      addPill.className = 'sm-stack-count';
      addPill.textContent = '+';
      top.append(cat, addPill);

      const mid = doc.createElement('div');
      mid.className = 'sm-thumb-mid';
      const name = doc.createElement('span');
      name.className = 'sm-thumb-name';
      name.textContent = evaluated.counts.total > 0 ? '全部已停用' : '添加监控项';
      mid.append(name);

      btn.append(top, mid);
      btn.addEventListener('click', () => {
        const wasClosing = Boolean(closeAnim || closeTimer);
        cancelClosing();
        if (!wasClosing && stagedSlotId === '__empty__') {
          closeStage();
        } else {
          lastClickRect = btn.getBoundingClientRect();
          stagedSlotId = '__empty__';
          stagedItemId = null;
          overviewMode = false;
          render();
          animateStageEntrance(lastClickRect);
        }
      });
      slotEl.append(btn);
      stripEl.append(slotEl);
      return;
    }

    for (const slot of slots) {
      const lead = slot.lead;
      const countInfo = countdownParts(lead);
      const isStaged = stagedSlotId === slot.id;

      const slotEl = doc.createElement('div');
      slotEl.className = `sm-slot${slot.kind === 'stack' ? ' is-stack' : ''}${isStaged ? ' is-staged' : ''}`;
      slotEl.dataset.status = lead.status;
      slotEl.dataset.slotId = slot.id;

      if (slot.kind === 'stack') {
        const back2 = doc.createElement('div');
        back2.className = 'sm-stack-layer sm-stack-back-2';
        const back1 = doc.createElement('div');
        back1.className = 'sm-stack-layer sm-stack-back-1';
        slotEl.append(back2, back1);
      }

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'sm-thumb-btn';
      btn.setAttribute('aria-pressed', String(isStaged));
      btn.setAttribute('aria-label', `${slot.label}，${lead.statusText}`);

      const top = doc.createElement('div');
      top.className = 'sm-thumb-top';
      const cat = doc.createElement('span');
      cat.className = 'sm-thumb-cat';
      const dot = doc.createElement('i');
      dot.className = 'sm-dot';
      cat.append(dot, doc.createTextNode(slot.kind === 'stack' ? slot.label : lead.categoryShortLabel));
      top.append(cat);

      if (slot.kind === 'stack') {
        const badge = doc.createElement('span');
        badge.className = 'sm-stack-count';
        badge.textContent = `${slot.items.length} 项`;
        top.append(badge);
      }

      const mid = doc.createElement('div');
      mid.className = 'sm-thumb-mid';
      const name = doc.createElement('span');
      name.className = 'sm-thumb-name';
      name.textContent = slot.kind === 'stack' ? lead.name : slot.label;
      const days = doc.createElement('span');
      days.className = 'sm-thumb-days';
      days.textContent = countInfo.compact;
      mid.append(name, days);

      const bar = doc.createElement('div');
      bar.className = 'sm-thumb-bar';
      const fill = doc.createElement('i');
      fill.style.width = `${Math.round(clamp(lead.progress, 0.06, 1) * 100)}%`;
      bar.append(fill);

      btn.append(top, mid, bar);
      btn.addEventListener('click', () => selectSlot(slot, btn));
      slotEl.append(btn);
      stripEl.append(slotEl);
    }
  }

  function renderStageCard(slots, evaluated) {
    if (!stageCardEl) return;
    const doc = stageCardEl.ownerDocument;
    stageCardEl.replaceChildren();

    if (stagedSlotId === null) return;

    let activeSlot = slots.find(s => s.id === stagedSlotId) || null;
    let activeItem = null;

    if (stagedSlotId !== '__empty__') {
      if (activeSlot) {
        activeItem = activeSlot.items.find(it => it.id === stagedItemId) || activeSlot.lead;
      } else {
        activeItem = evaluated.items.find(it => it.id === stagedItemId) || slots[0]?.lead || null;
        if (activeItem) {
          activeSlot = slots.find(s => s.items.some(it => it.id === activeItem.id)) || slots[0] || null;
          stagedSlotId = activeSlot ? activeSlot.id : '__empty__';
        } else {
          stagedSlotId = '__empty__';
        }
      }
      if (activeItem) stagedItemId = activeItem.id;
    }

    stageCardEl.dataset.status = activeItem ? activeItem.status : 'normal';

    // Header
    const head = doc.createElement('div');
    head.className = 'sm-stage-head';
    const titleGroup = doc.createElement('div');
    titleGroup.className = 'sm-stage-title-group';

    const badges = doc.createElement('div');
    badges.className = 'sm-stage-badges';
    if (activeItem && !overviewMode) {
      const catPill = doc.createElement('span');
      catPill.className = 'sm-pill';
      catPill.textContent = activeItem.categoryLabel;
      const statusPill = doc.createElement('span');
      statusPill.className = 'sm-pill sm-pill-tone';
      const dot = doc.createElement('i');
      dot.className = 'sm-dot';
      statusPill.append(dot, doc.createTextNode(statusBadgeText(activeItem.status)));
      badges.append(catPill, statusPill);
    } else {
      const overviewPill = doc.createElement('span');
      overviewPill.className = 'sm-pill';
      overviewPill.textContent = overviewMode ? `全部监控（${evaluated.items.length}）` : '到期监控';
      badges.append(overviewPill);
    }

    const title = doc.createElement('h2');
    title.className = 'sm-stage-title';
    title.textContent = overviewMode
      ? '监控总览'
      : activeItem
        ? activeItem.name
        : '台前调度 · 到期监控';
    titleGroup.append(badges, title);

    const tools = doc.createElement('div');
    tools.className = 'sm-stage-tools';

    if (evaluated.items.length > 0) {
      const allBtn = doc.createElement('button');
      allBtn.type = 'button';
      allBtn.className = `sm-icon-btn${overviewMode ? ' is-active' : ''}`;
      allBtn.textContent = overviewMode ? '详情' : '全部';
      allBtn.title = overviewMode ? '返回当前卡片详情' : '查看全部监控项';
      allBtn.addEventListener('click', () => {
        overviewMode = !overviewMode;
        renderStageOnlyIfOpen();
      });
      tools.append(allBtn);
    }

    const refreshBtn = doc.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'sm-icon-btn';
    refreshBtn.textContent = refreshing ? '刷新中' : '刷新';
    refreshBtn.disabled = refreshing;
    refreshBtn.addEventListener('click', () => {
      void fetchSummary({ silent: false });
    });

    const settingsBtn = doc.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'sm-icon-btn';
    settingsBtn.textContent = '设置';
    settingsBtn.addEventListener('click', () => {
      currentCtx?.openSettings?.('plugin-settings', { pluginId: manifest.id });
    });

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sm-icon-btn';
    closeBtn.textContent = '收起';
    closeBtn.setAttribute('aria-label', '收起台前卡片');
    closeBtn.addEventListener('click', () => closeStage());

    tools.append(refreshBtn, settingsBtn, closeBtn);
    head.append(titleGroup, tools);
    stageCardEl.append(head);

    // Overview List Mode
    if (overviewMode) {
      const listEl = doc.createElement('div');
      listEl.className = 'sm-overview-list';
      for (const item of evaluated.items) {
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = 'sm-overview-row';
        row.dataset.status = item.status;

        const left = doc.createElement('div');
        left.className = 'sm-overview-main';
        const rName = doc.createElement('div');
        rName.className = 'sm-overview-name';
        rName.textContent = item.name;
        const rSub = doc.createElement('div');
        rSub.className = 'sm-overview-sub';
        rSub.textContent = [item.categoryShortLabel, item.expireDate || '未设日期', item.cycleLabel, item.price]
          .filter(Boolean)
          .join(' · ');
        left.append(rName, rSub);

        const right = doc.createElement('span');
        right.className = 'sm-overview-right';
        right.textContent = countdownParts(item).compact;

        row.append(left, right);
        row.addEventListener('click', () => {
          stagedItemId = item.id;
          const matchingSlot = slots.find(s => s.items.some(it => it.id === item.id));
          if (matchingSlot) stagedSlotId = matchingSlot.id;
          overviewMode = false;
          render();
        });
        listEl.append(row);
      }
      stageCardEl.append(listEl);
      return;
    }

    // Empty / Disabled State Onboarding
    if (!activeItem) {
      const emptyBox = doc.createElement('div');
      emptyBox.className = 'sm-empty-body';
      const p = doc.createElement('p');
      p.textContent =
        evaluated.counts.total > 0
          ? '当前所有监控项都已停用，可在插件设置中重新开启。'
          : '还没有监控项。添加 VPS、节点订阅、域名或 AI 会员的到期日期后，这里会以台前调度卡片呈现倒计时，并自动联动通知插件告警。';
      const goBtn = doc.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'sm-btn sm-btn-primary';
      goBtn.textContent = '前往插件设置';
      goBtn.addEventListener('click', () => {
        currentCtx?.openSettings?.('plugin-settings', { pluginId: manifest.id });
      });
      emptyBox.append(p, goBtn);
      stageCardEl.append(emptyBox);
      return;
    }

    // Group Switcher for Stacked Cards
    if (activeSlot && activeSlot.items.length > 1) {
      const tabs = doc.createElement('div');
      tabs.className = 'sm-group-tabs';
      for (const item of activeSlot.items) {
        const tab = doc.createElement('button');
        tab.type = 'button';
        tab.className = `sm-group-tab${item.id === activeItem.id ? ' is-current' : ''}`;
        tab.dataset.status = item.status;
        const dot = doc.createElement('i');
        dot.className = 'sm-dot';
        const txt = doc.createTextNode(`${item.name} · ${countdownParts(item).compact}`);
        tab.append(dot, txt);
        tab.addEventListener('click', () => {
          stagedItemId = item.id;
          renderStageOnlyIfOpen();
        });
        tabs.append(tab);
      }
      stageCardEl.append(tabs);
    }

    // Hero Countdown
    const hero = doc.createElement('div');
    hero.className = 'sm-hero';
    const countInfo = countdownParts(activeItem);
    const heroRow = doc.createElement('div');
    heroRow.className = 'sm-hero-row';

    const countWrap = doc.createElement('div');
    countWrap.className = 'sm-hero-count';
    const numEl = doc.createElement('span');
    numEl.className = 'sm-hero-num';
    numEl.textContent = countInfo.num;
    countWrap.append(numEl);
    if (countInfo.unit) {
      const unitEl = doc.createElement('span');
      unitEl.className = 'sm-hero-unit';
      unitEl.textContent = countInfo.unit;
      countWrap.append(unitEl);
    }

    const statusLine = doc.createElement('span');
    statusLine.className = 'sm-hero-status';
    statusLine.textContent = activeItem.statusText;
    heroRow.append(countWrap, statusLine);

    const track = doc.createElement('div');
    track.className = 'sm-progress-track';
    const fill = doc.createElement('div');
    fill.className = 'sm-progress-fill';
    fill.style.width = `${Math.round(clamp(activeItem.progress, 0.04, 1) * 100)}%`;
    track.append(fill);

    const sub = doc.createElement('div');
    sub.className = 'sm-hero-sub';
    const subLeft = doc.createElement('span');
    subLeft.textContent = activeItem.cycleMonths > 0 ? '周期进度' : '临期窗口进度';
    const subRight = doc.createElement('span');
    subRight.textContent = `${Math.round(clamp(activeItem.progress, 0, 1) * 100)}%`;
    sub.append(subLeft, subRight);

    hero.append(heroRow, track, sub);
    stageCardEl.append(hero);

    // Metadata Grid
    const grid = doc.createElement('div');
    grid.className = 'sm-meta-grid';
    const cells = [
      ['到期日期', activeItem.expireDate || '未设置'],
      ['续费周期', activeItem.cycleLabel],
      ['费用', activeItem.price || '未填写'],
      ['提醒阈值', `${activeItem.remindDays.join(', ')} 天`],
    ];
    for (const [k, v] of cells) {
      const cell = doc.createElement('div');
      cell.className = 'sm-meta-cell';
      const label = doc.createElement('span');
      label.className = 'sm-meta-label';
      label.textContent = k;
      const val = doc.createElement('span');
      val.className = 'sm-meta-val';
      val.textContent = v;
      cell.append(label, val);
      grid.append(cell);
    }
    stageCardEl.append(grid);

    if (activeItem.note) {
      const noteEl = doc.createElement('div');
      noteEl.className = 'sm-note';
      noteEl.textContent = activeItem.note;
      stageCardEl.append(noteEl);
    }

    // Footer Actions
    const foot = doc.createElement('div');
    foot.className = 'sm-stage-foot';
    const btnGroup = doc.createElement('div');
    btnGroup.className = 'sm-btn-group';

    if (activeItem.renewUrl) {
      const link = doc.createElement('a');
      link.className = 'sm-btn';
      link.href = activeItem.renewUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '前往续费 ↗';
      btnGroup.append(link);
    }

    if (activeItem.cycleMonths > 0 && activeItem.validDate) {
      const renewBtn = doc.createElement('button');
      renewBtn.type = 'button';
      renewBtn.className = 'sm-btn sm-btn-primary';
      const isBusy = renewingId === activeItem.id;
      renewBtn.disabled = Boolean(renewingId);
      renewBtn.textContent = isBusy ? '顺延中…' : '已续费 · 顺延下期';
      renewBtn.addEventListener('click', () => {
        void renewItem(activeItem);
      });
      btnGroup.append(renewBtn);
    }

    const metaInfo = doc.createElement('span');
    metaInfo.className = 'sm-foot-meta';
    if (backendSummary?.notify) {
      metaInfo.textContent = backendSummary.notify.enabled
        ? backendSummary.notify.extNotifyAvailable
          ? '通知联动就绪'
          : '未检测到 ext-notify'
        : '后台通知已关闭';
    }

    foot.append(btnGroup, metaInfo);
    stageCardEl.append(foot);
  }

  function renderStageOnlyIfOpen() {
    if (!rootEl || stagedSlotId === null) return;
    const evaluated = getEvaluated();
    const slots = buildStageSlots(evaluated.items, getDisplay());
    renderStageCard(slots, evaluated);
  }

  function render() {
    if (!rootEl) return;
    const display = getDisplay();
    const evaluated = getEvaluated();
    const slots = buildStageSlots(evaluated.items, display);

    const leadStatus = evaluated.items[0]?.enabled ? evaluated.items[0].status : 'normal';
    if (grabberDotEl) {
      grabberDotEl.dataset.status = leadStatus;
    }

    renderStrip(slots, evaluated);
    renderStageCard(slots, evaluated);
    syncVisibilityAttributes();
  }

  return {
    manifest,
    mount(container, ctx) {
      if (active) this.unmount();
      active = true;
      currentCtx = ctx;
      abortController = new AbortController();

      const doc = container.ownerDocument;
      const rootNode = container.getRootNode();
      const styleTarget = rootNode && rootNode !== doc ? rootNode : doc.head || container;
      styleEl = styleTarget.querySelector?.(`#${STYLE_ID}`) ?? null;
      if (!styleEl) {
        styleEl = doc.createElement('style');
        styleEl.id = STYLE_ID;
        styleEl.textContent = STAGE_CSS;
        styleTarget.appendChild(styleEl);
      }

      rootEl = doc.createElement('div');
      rootEl.className = 'sm-root';
      currentHostTheme = ctx.theme?.get?.() || 'light';
      rootEl.dataset.theme = currentHostTheme;

      sensorEl = doc.createElement('div');
      sensorEl.className = 'sm-edge-sensor';
      const grabber = doc.createElement('button');
      grabber.type = 'button';
      grabber.className = 'sm-grabber';
      grabber.setAttribute('aria-label', '呼出到期监控卡片');
      grabberDotEl = doc.createElement('span');
      grabberDotEl.className = 'sm-grabber-dot';
      grabber.append(grabberDotEl);
      sensorEl.append(grabber);

      stripEl = doc.createElement('aside');
      stripEl.className = 'sm-strip';
      stripEl.setAttribute('aria-label', '到期监控台前调度列表');

      stageWrapEl = doc.createElement('div');
      stageWrapEl.className = 'sm-stage-wrap';
      stageWrapEl.hidden = true;

      stageCardEl = doc.createElement('section');
      stageCardEl.className = 'sm-stage-card';
      stageCardEl.setAttribute('role', 'dialog');
      stageCardEl.setAttribute('aria-label', '到期监控详情');
      stageWrapEl.append(stageCardEl);

      rootEl.append(sensorEl, stripEl, stageWrapEl);
      container.append(rootEl);

      const onEnter = () => showPeek();
      const onLeave = () => schedulePeekHide();
      sensorEl.addEventListener('pointerenter', onEnter);
      sensorEl.addEventListener('pointerleave', onLeave);
      grabber.addEventListener('click', () => {
        if (peekVisible) schedulePeekHide();
        else showPeek();
      });
      grabber.addEventListener('focus', onEnter);
      stripEl.addEventListener('pointerenter', onEnter);
      stripEl.addEventListener('pointerleave', onLeave);
      stripEl.addEventListener('focusin', onEnter);
      stripEl.addEventListener('focusout', e => {
        if (!stripEl.contains(e.relatedTarget)) schedulePeekHide();
      });

      const onDocPointerDown = event => {
        if (!active || stagedSlotId === null) return;
        const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
        if (path.includes(stageCardEl) || path.includes(stripEl) || path.includes(sensorEl)) {
          return;
        }
        closeStage();
      };
      const onKeyDown = event => {
        if (event.key === 'Escape' && stagedSlotId !== null) {
          closeStage();
        }
      };
      const onResize = () => {
        syncVisibilityAttributes();
      };

      doc.addEventListener('pointerdown', onDocPointerDown);
      doc.addEventListener('keydown', onKeyDown);
      doc.defaultView?.addEventListener('resize', onResize);

      const offTheme = ctx.theme?.onChange?.(theme => {
        currentHostTheme = theme || 'light';
        if (rootEl) {
          rootEl.dataset.theme = currentHostTheme;
          syncVisibilityAttributes();
        }
      });

      cleanups = [
        () => doc.removeEventListener('pointerdown', onDocPointerDown),
        () => doc.removeEventListener('keydown', onKeyDown),
        () => doc.defaultView?.removeEventListener('resize', onResize),
        () => {
          if (typeof offTheme === 'function') offTheme();
        },
      ];

      // Initial render + optional auto-open
      const display = getDisplay();
      const initialEvaluated = getEvaluated();
      const initialSlots = buildStageSlots(initialEvaluated.items, display);
      if (display.enabled && display.defaultExpanded && initialSlots.length > 0) {
        stagedSlotId = initialSlots[0].id;
        stagedItemId = initialSlots[0].lead.id;
      }

      render();
      void fetchSummary({ silent: true });
    },
    update(ctx) {
      if (!active) return;
      currentCtx = ctx;
      backendSummary = null;
      if (ctx.theme?.get) {
        currentHostTheme = ctx.theme.get();
        if (rootEl) rootEl.dataset.theme = currentHostTheme;
      }
      render();
      void fetchSummary({ silent: true });
    },
    unmount() {
      active = false;
      cancelClosing();
      clearPeekTimer();
      abortController?.abort();
      abortController = null;
      for (const fn of cleanups.splice(0)) {
        try {
          fn();
        } catch {
          /* Ignore cleanup failures during unmount. */
        }
      }
      currentCtx?.reportWorkArea?.(null);
      rootEl?.remove();
      rootEl = null;
      sensorEl = null;
      grabberDotEl = null;
      stripEl = null;
      stageWrapEl = null;
      stageCardEl = null;
      styleEl = null;
      backendSummary = null;
      currentHostTheme = 'light';
      stagedSlotId = null;
      stagedItemId = null;
      overviewMode = false;
      peekVisible = false;
      currentCtx = null;
    },
  };
}

export default createMonitorFrontend();
