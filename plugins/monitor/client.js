const DEFAULT_REMIND_DAYS = [30, 7, 3, 1, 0];
const DEFAULT_TRAFFIC_REMIND_PERCENTS = [80, 90, 95];
const DEFAULT_SUBSCRIPTION_USER_AGENT = 'clash-verge/v2.0.0';
const SUBSCRIPTION_UA_PRESETS = [
  { label: 'Clash Verge', value: 'clash-verge/v2.0.0' },
  { label: 'Mihomo', value: 'clash-meta/v1.18.0' },
  { label: 'Shadowrocket', value: 'Shadowrocket/2276' },
];

const DEFAULT_AI_SYNC_INTERVAL_MINUTES = 10;
const DEFAULT_AI_BALANCE_REMIND_THRESHOLDS = [10, 5, 1];
const DEFAULT_AI_QUOTA_REMIND_PERCENTS = [80, 90, 95];
const AI_QUOTA_WINDOW_ORDER = ['rolling', 'weekly', 'monthly'];
const AI_QUOTA_WINDOW_LABELS = {
  rolling: '5小时',
  weekly: '周',
  monthly: '月',
};
const DEFAULT_AI_QUOTA_ALERT_WINDOWS = ['weekly', 'monthly'];
const AI_PROVIDERS = {
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    mode: 'balance',
    defaultName: 'DeepSeek API',
    consoleUrl: 'https://platform.deepseek.com/top_up',
    keyPlaceholder: 'sk-…',
    modeTag: '按量余额',
    description: '按量余额监控（总余额、充值余额、赠金余额与可用状态）',
  },
  'opencode-go': {
    id: 'opencode-go',
    label: 'OpenCode Go',
    mode: 'quota',
    defaultName: 'OpenCode Go',
    consoleUrl: 'https://opencode.ai/zen',
    keyPlaceholder: 'oc_sk_…',
    modeTag: '多窗口配额',
    description: '多窗口配额监控（5小时 / 周 / 月使用率与重置倒计时）',
  },
};

const NOTIFY_PRESET_LABELS = {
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
};

const CYCLES = {
  none: { label: '一次性', months: 0 },
  monthly: { label: '月付', months: 1 },
  quarterly: { label: '季付', months: 3 },
  semiannual: { label: '半年付', months: 6 },
  yearly: { label: '年付', months: 12 },
};

export const manifest = {
  id: 'ext-monitor',
  name: '到期监控',
  version: '1.6.0',
  identifiers: ['ext-monitor.stage'],
  permissions: ['data.storage'],
  prerequisites: [{ id: 'ext-notify', name: '通知' }],
  workArea: { anchor: 'fullscreen' },
  dynamicWorkArea: true,
  description: '监控 VPS、机场/节点订阅（自动同步到期时间与流量余量）、AI 订阅（DeepSeek / OpenCode Go 等平台余额与配额）、域名及外部插件上报服务到期状态，提供独立监控台配置与 macOS 台前调度风格首页卡片并联动通知插件告警。',
  settings: {
    version: 1,
    sections: [
      {
        id: 'display',
        title: '外观与台前调度',
        description: '配置监控台入口按钮与台前调度卡片的停靠侧、主题风格及显示行为；具体监控项目请在首页侧边的「监控台」弹窗中管理。',
        fields: [
          {
            key: 'display.enabled',
            type: 'boolean',
            label: '在首页显示台前调度卡片',
            description: '关闭后仅隐藏侧边台前调度卡片，监控台入口按钮仍保留在侧边上方。',
            default: true,
          },
          {
            key: 'display.dockSide',
            type: 'select',
            label: '侧边停靠位置',
            description: '控制监控台入口按钮与台前调度卡片停靠在屏幕左侧或右侧。',
            default: 'left',
            options: [
              { value: 'left', label: '屏幕左侧（推荐）' },
              { value: 'right', label: '屏幕右侧' },
            ],
          },
          {
            key: 'display.cardTheme',
            type: 'select',
            label: '台前调度风格',
            description: '用于侧边入口、缩略卡片和展开的主卡。',
            default: 'auto',
            options: [
              { value: 'glass-dark', label: '深色毛玻璃' },
              { value: 'glass-light', label: '浅色毛玻璃' },
              { value: 'auto', label: '跟随 Startpage' },
              { value: 'system', label: '跟随系统' },
            ],
          },
          {
            key: 'display.consoleTheme',
            type: 'select',
            label: '监控台弹窗风格',
            description: '用于监控总览、项目详情及新建和编辑表单。',
            default: 'auto',
            options: [
              { value: 'glass-dark', label: '深色' },
              { value: 'glass-light', label: '浅色' },
              { value: 'auto', label: '跟随 Startpage' },
              { value: 'system', label: '跟随系统' },
            ],
          },
          {
            key: 'display.autoHide',
            type: 'boolean',
            label: '自动隐藏（鼠标贴边呼出）',
            description: '开启后侧边台前调度卡片默认收起，鼠标移至停靠边缘时滑出预览；宽屏下监控台入口按钮保持可见，窄屏/手机端会随卡片一同收起至侧边呼出。',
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
        id: 'subscription',
        title: '节点订阅同步',
        description: '配置机场 / 节点订阅链接的后台自动同步间隔、流量预警阈值及可选代理。',
        fields: [
          {
            key: 'subscription.syncIntervalHours',
            type: 'number',
            label: '订阅自动同步间隔（小时）',
            description: '建议 6–12 小时，避免过于频繁请求订阅接口触发风控或限流。',
            min: 1,
            max: 168,
            step: 1,
            default: 6,
          },
          {
            key: 'subscription.defaultTrafficRemindPercents',
            type: 'text',
            label: '默认流量预警阈值（%）',
            description: '填写逗号分隔的已用流量百分比（如 80,90,95），达到后推送告警。单个订阅可在监控台中单独覆盖。',
            default: '80,90,95',
          },
          {
            key: 'subscription.defaultUserAgent',
            type: 'text',
            label: '默认请求 User-Agent',
            description: '部分机场会根据客户端 User-Agent 返回 subscription-userinfo 响应头；单条订阅可单独覆盖。',
            default: DEFAULT_SUBSCRIPTION_USER_AGENT,
          },
          {
            key: 'subscription.proxyUrl',
            type: 'text',
            label: '订阅请求代理（可选）',
            description: '若服务端无法直连部分订阅域名，可填写本地 HTTP/HTTPS 代理地址（敏感信息仅服务端使用）。',
            placeholder: '例如 http://127.0.0.1:7890',
            secret: true,
          },
          {
            key: 'subscription.syncNow',
            type: 'action',
            label: '立即同步订阅',
            buttonLabel: '立即同步全部订阅',
            busyLabel: '同步中…',
            actionId: 'sync-subscriptions',
            backendRoute: 'subscriptions/sync',
            description: '立刻拉取所有已启用的节点订阅最新到期时间与流量余量（使用当前页面参数，未保存代理/UA草稿也可直接测试）。',
          },
        ],
      },
      {
        id: 'ai',
        title: 'AI 订阅监控',
        description: '配置 DeepSeek（余额型）与 OpenCode Go（多窗口配额型）的后台自动检测频率与默认告警阈值。',
        fields: [
          {
            key: 'ai.syncIntervalMinutes',
            type: 'number',
            label: 'AI 自动检测间隔（分钟）',
            description: '后台每隔多少分钟自动拉取一次 AI 订阅余额或配额使用率，默认每 10 分钟检测一次。',
            min: 1,
            max: 1440,
            step: 1,
            default: DEFAULT_AI_SYNC_INTERVAL_MINUTES,
          },
          {
            key: 'ai.defaultBalanceRemindThresholds',
            type: 'text',
            label: '默认低余额预警阈值',
            description: '适用于 DeepSeek 等余额型平台，填写逗号分隔的余额数值（如 10,5,1），低于阈值后推送告警。',
            default: '10,5,1',
          },
          {
            key: 'ai.defaultQuotaRemindPercents',
            type: 'text',
            label: '默认配额预警阈值（%）',
            description: '适用于 OpenCode Go 等配额型平台，填写逗号分隔的已用百分比（如 80,90,95），达到后推送告警。',
            default: '80,90,95',
          },
          {
            key: 'ai.syncNow',
            type: 'action',
            label: '立即同步 AI',
            buttonLabel: '立即同步全部 AI 监控',
            busyLabel: '同步中…',
            actionId: 'sync-ai',
            backendRoute: 'ai/sync',
            description: '立刻拉取所有已启用的 AI 订阅最新余额或配额状态。',
          },
        ],
      },
      {
        id: 'notify',
        title: '到期提醒与通知',
        description: '联动「通知」插件自动推送到期提醒、流量预警与汇总简报。请先在「通知」插件中配置好发送渠道，再到首页「监控台」弹窗中为默认或单个监控项选择接收渠道。',
        fields: [
          {
            key: 'notify.enabled',
            type: 'boolean',
            label: '开启到期提醒通知',
            description: '关闭后仅在首页台前调度和监控台中查看，不在后台自动发消息。',
            default: true,
          },
          {
            key: 'notify.defaultRemindDays',
            type: 'text',
            label: '默认提前提醒天数',
            description: '填写逗号分隔的天数（如 30,7,3,1,0，其中 0 代表到期当天）。单个监控项可在监控台中单独覆盖。',
            default: '30,7,3,1,0',
            visibleWhen: { key: 'notify.enabled', equals: true },
          },
          {
            key: 'notify.checkIntervalMinutes',
            type: 'number',
            label: '自动检查频率（分钟）',
            description: '后台每隔多少分钟检查一次到期状态并触发到期提醒。',
            min: 5,
            max: 1440,
            step: 5,
            default: 60,
            visibleWhen: { key: 'notify.enabled', equals: true },
          },
          {
            key: 'notify.digestMode',
            type: 'select',
            label: '定期汇总简报',
            description: '除了临期单独提醒外，定期发送一份包含全部启用项目状态的汇总消息。',
            default: 'off',
            options: [
              { value: 'off', label: '关闭' },
              { value: 'daily', label: '每天发送一次' },
              { value: 'weekly', label: '每周一发送一次' },
            ],
            visibleWhen: { key: 'notify.enabled', equals: true },
          },
          {
            key: 'notify.digestHour',
            type: 'number',
            label: '汇总发送时间（0–23 点）',
            description: '达到设定小时后的首次检查时发送当期汇总简报。',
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
            label: '立即检查',
            buttonLabel: '立即检查并推送提醒',
            busyLabel: '检查中…',
            actionId: 'check-now',
            backendRoute: 'check',
            description: '立刻按当前页面参数检查一次到期状态，并向对应渠道发送尚未提醒过的项目（未保存草稿不会写入去重记录）。',
          },
          {
            key: 'notify.sendSummary',
            type: 'action',
            label: '测试发送汇总',
            buttonLabel: '立即发送一条汇总消息',
            busyLabel: '发送中…',
            actionId: 'send-summary',
            backendRoute: 'test-summary',
            description: '将监控台中已启用项目的当前状态汇总立即发送到默认通知渠道，可用于测试联动是否正常。',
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

function parseTrafficThresholds(raw, fallback = DEFAULT_TRAFFIC_REMIND_PERCENTS) {
  const copy = [...fallback];
  if (raw === undefined || raw === null) return copy;
  if (Array.isArray(raw)) {
    const parsed = raw
      .map(n => (typeof n === 'number' ? Math.trunc(n) : Number.parseInt(String(n), 10)))
      .filter(n => Number.isFinite(n) && n >= 1 && n <= 100);
    return parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => a - b) : copy;
  }
  if (typeof raw !== 'string') return copy;
  const trimmed = raw.trim();
  if (!trimmed) return copy;
  const parsed = [];
  for (const token of trimmed.split(/[\s,，、;；%]+/).filter(Boolean)) {
    if (!/^\d+$/.test(token)) continue;
    const val = Number.parseInt(token, 10);
    if (Number.isFinite(val) && val >= 1 && val <= 100) parsed.push(val);
  }
  return parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => a - b) : copy;
}

function formatBytes(bytes) {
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

function formatCurrencyAmount(amount, currency = 'CNY') {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '未知';
  const cur = typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : 'CNY';
  const numStr = amount > 0 && amount < 0.01 ? Number(amount.toFixed(4)).toString() : amount.toFixed(2);
  if (cur === 'CNY' || cur === 'RMB') return `¥${numStr}`;
  if (cur === 'USD') return `$${numStr}`;
  if (cur === 'EUR') return `€${numStr}`;
  return `${numStr} ${cur}`;
}

function parseBalanceThresholds(raw, fallback = DEFAULT_AI_BALANCE_REMIND_THRESHOLDS) {
  const copy = [...fallback];
  if (raw === undefined || raw === null) return copy;
  if (Array.isArray(raw)) {
    const parsed = raw
      .map(n => (typeof n === 'number' ? n : Number.parseFloat(String(n))))
      .filter(n => Number.isFinite(n) && n >= 0 && n <= 1_000_000)
      .map(n => Math.round(n * 10_000) / 10_000);
    return parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => b - a) : copy;
  }
  if (typeof raw !== 'string') return copy;
  const trimmed = raw.trim();
  if (!trimmed) return copy;
  const parsed = [];
  for (const token of trimmed.split(/[\s,，、;；¥$]+/).filter(Boolean)) {
    if (!/^\d+(?:\.\d{1,4})?$/.test(token)) continue;
    const val = Number.parseFloat(token);
    if (Number.isFinite(val) && val >= 0 && val <= 1_000_000) {
      parsed.push(Math.round(val * 10_000) / 10_000);
    }
  }
  return parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => b - a) : copy;
}

function parseQuotaThresholds(raw, fallback = DEFAULT_AI_QUOTA_REMIND_PERCENTS) {
  return parseTrafficThresholds(raw, fallback);
}

function normalizeQuotaAlertWindows(raw, fallback = DEFAULT_AI_QUOTA_ALERT_WINDOWS) {
  if (!Array.isArray(raw)) return [...fallback];
  const validSet = new Set();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const key = entry.trim();
    if (AI_QUOTA_WINDOW_ORDER.includes(key)) validSet.add(key);
  }
  const ordered = AI_QUOTA_WINDOW_ORDER.filter(w => validSet.has(w));
  return ordered.length > 0 ? ordered : [...fallback];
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

const MAX_NOTIFY_PROFILES = 20;
const MAX_NOTIFY_PROFILE_LEN = 120;

function normalizeNotifyProfiles(raw) {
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

const QUOTA_WINDOW_KEY_RE = /^[a-zA-Z0-9_-]{1,32}$/;

function validateItemDraft(raw, aiProvidersMap = AI_PROVIDERS) {
  if (!isObject(raw)) return { ok: false, error: '监控项参数格式无效。' };

  const rawRemind = typeof raw.remindDays === 'string' ? raw.remindDays.trim() : '';
  let remindDays = '';
  if (rawRemind) {
    const tokens = rawRemind.split(/[\s,，、;；]+/).filter(Boolean);
    const nums = [];
    for (const token of tokens) {
      if (!/^\d+$/.test(token)) {
        return { ok: false, error: '提前提醒天数格式无效，请输入逗号分隔的非负整数（如 30,7,3,1,0）。' };
      }
      const val = Number.parseInt(token, 10);
      if (!Number.isFinite(val) || val < 0 || val > 3650) {
        return { ok: false, error: '提前提醒天数格式无效，请输入逗号分隔的非负整数（如 30,7,3,1,0）。' };
      }
      nums.push(val);
    }
    if (nums.length > 0) {
      remindDays = [...new Set(nums)].sort((a, b) => b - a).join(',');
    }
  }

  const rawNotifySource = raw.notifyProfiles !== undefined && raw.notifyProfiles !== null ? raw.notifyProfiles : raw.notifyProfile;
  let notifyProfiles = [];
  if (rawNotifySource !== undefined && rawNotifySource !== null && rawNotifySource !== '') {
    if (!Array.isArray(rawNotifySource) && typeof rawNotifySource !== 'string') {
      return { ok: false, error: '通知渠道参数格式无效。' };
    }
    const entries = Array.isArray(rawNotifySource) ? rawNotifySource : [rawNotifySource];
    const seenChannels = new Set();
    for (const entry of entries) {
      if (typeof entry !== 'string') {
        return { ok: false, error: '通知渠道名称必须为文本。' };
      }
      const chName = entry.trim();
      if (!chName) continue;
      if (chName.length > MAX_NOTIFY_PROFILE_LEN) {
        return { ok: false, error: `单个通知渠道名称不能超过 ${MAX_NOTIFY_PROFILE_LEN} 个字符。` };
      }
      if (!seenChannels.has(chName)) {
        seenChannels.add(chName);
        notifyProfiles.push(chName);
        if (notifyProfiles.length > MAX_NOTIFY_PROFILES) {
          return { ok: false, error: `单个监控项最多选择 ${MAX_NOTIFY_PROFILES} 个通知渠道。` };
        }
      }
    }
  }

  if (isObject(raw.external) && typeof raw.id === 'string' && raw.id.trim()) {
    return {
      ok: true,
      payload: {
        id: raw.id.trim(),
        enabled: raw.enabled !== false,
        remindDays,
        notifyProfiles,
      },
    };
  }

  const kind = raw.kind === 'subscription' ? 'subscription' : raw.kind === 'ai' ? 'ai' : 'manual';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return { ok: false, error: '请输入监控项名称。' };
  if (name.length > 120) return { ok: false, error: '监控项名称不能超过 120 个字符。' };

  const rawExpire = typeof raw.expireDate === 'string' ? raw.expireDate.trim() : '';
  let expireDate = '';
  if (rawExpire) {
    const parsedDate = parseCalendarDate(rawExpire);
    if (!parsedDate) return { ok: false, error: '到期日期格式无效，请使用有效的 YYYY-MM-DD 日期。' };
    expireDate = parsedDate.key;
  } else if (kind === 'manual') {
    return { ok: false, error: '到期日期格式无效，请使用有效的 YYYY-MM-DD 日期。' };
  }

  let subscriptionUrl = '';
  let subscriptionUserAgent = '';
  let trafficRemindPercents = '';
  let aiProvider = '';
  let aiApiKey = '';
  let aiBalanceRemindThresholds = '';
  let aiQuotaRemindPercents = '';
  let aiQuotaAlertWindows = [];

  if (kind === 'subscription') {
    const rawSubUrl = typeof raw.subscriptionUrl === 'string' ? raw.subscriptionUrl.trim() : '';
    if (rawSubUrl) {
      if (rawSubUrl.length > 2048) return { ok: false, error: '订阅链接长度不能超过 2048 个字符。' };
      subscriptionUrl = safeHttpUrl(rawSubUrl);
      if (!subscriptionUrl) return { ok: false, error: '订阅链接仅支持 http:// 或 https:// 开头的有效地址。' };
    } else if (!(raw.id && raw.hasSubscriptionUrl && !raw.subscriptionUrlLoaded)) {
      return { ok: false, error: '请输入有效的订阅链接（http:// 或 https:// 开头）。' };
    }

    subscriptionUserAgent = typeof raw.subscriptionUserAgent === 'string' ? raw.subscriptionUserAgent.trim() : '';
    if (subscriptionUserAgent.length > 200) return { ok: false, error: 'User-Agent 长度不能超过 200 个字符。' };
    if (/[\r\n]/.test(subscriptionUserAgent)) return { ok: false, error: 'User-Agent 不能包含换行符。' };

    const rawTraffic = typeof raw.trafficRemindPercents === 'string' ? raw.trafficRemindPercents.trim() : '';
    if (rawTraffic) {
      const tokens = rawTraffic.split(/[\s,，、;；%]+/).filter(Boolean);
      const nums = [];
      for (const token of tokens) {
        if (!/^\d+$/.test(token)) {
          return { ok: false, error: '流量预警阈值格式无效，请输入逗号分隔的 1–100 整数百分比（如 80,90,95）。' };
        }
        const val = Number.parseInt(token, 10);
        if (!Number.isFinite(val) || val < 1 || val > 100) {
          return { ok: false, error: '流量预警阈值格式无效，请输入逗号分隔的 1–100 整数百分比（如 80,90,95）。' };
        }
        nums.push(val);
      }
      if (nums.length > 0) {
        trafficRemindPercents = [...new Set(nums)].sort((a, b) => a - b).join(',');
      }
    }
  } else if (kind === 'ai') {
    const rawProvider = typeof raw.aiProvider === 'string' ? raw.aiProvider.trim() : '';
    if (!Object.hasOwn(aiProvidersMap, rawProvider)) {
      const labels = Object.values(aiProvidersMap).map(s => s.label).join('、');
      return { ok: false, error: `请选择有效的 AI 平台（${labels}）。` };
    }
    aiProvider = rawProvider;
    const providerSpec = aiProvidersMap[aiProvider];

    const rawKey = typeof raw.aiApiKey === 'string' ? raw.aiApiKey.trim() : '';
    if (rawKey) {
      if (rawKey.length > 512) return { ok: false, error: 'API Key 长度不能超过 512 个字符。' };
      if (/[\r\n]/.test(rawKey)) return { ok: false, error: 'API Key 不能包含换行符。' };
      aiApiKey = rawKey;
    } else if (!(raw.id && raw.hasAiApiKey && !raw.aiApiKeyLoaded)) {
      return { ok: false, error: '请输入有效的 API Key。' };
    }

    const rawBal = typeof raw.aiBalanceRemindThresholds === 'string' ? raw.aiBalanceRemindThresholds.trim() : '';
    if (rawBal) {
      const tokens = rawBal.split(/[\s,，、;；¥$]+/).filter(Boolean);
      const nums = [];
      for (const token of tokens) {
        if (!/^\d+(?:\.\d{1,4})?$/.test(token)) {
          return { ok: false, error: '低余额预警阈值格式无效，请输入逗号分隔的非负数字（如 10,5,1）。' };
        }
        const val = Number.parseFloat(token);
        if (!Number.isFinite(val) || val < 0 || val > 1_000_000) {
          return { ok: false, error: '低余额预警阈值格式无效，请输入逗号分隔的非负数字（如 10,5,1）。' };
        }
        nums.push(Math.round(val * 10_000) / 10_000);
      }
      if (nums.length > 0) {
        aiBalanceRemindThresholds = [...new Set(nums)].sort((a, b) => b - a).join(',');
      }
    }

    const rawQuota = typeof raw.aiQuotaRemindPercents === 'string' ? raw.aiQuotaRemindPercents.trim() : '';
    if (rawQuota) {
      const tokens = rawQuota.split(/[\s,，、;；%]+/).filter(Boolean);
      const nums = [];
      for (const token of tokens) {
        if (!/^\d+$/.test(token)) {
          return { ok: false, error: '配额预警阈值格式无效，请输入逗号分隔的 1–100 整数百分比（如 80,90,95）。' };
        }
        const val = Number.parseInt(token, 10);
        if (!Number.isFinite(val) || val < 1 || val > 100) {
          return { ok: false, error: '配额预警阈值格式无效，请输入逗号分隔的 1–100 整数百分比（如 80,90,95）。' };
        }
        nums.push(val);
      }
      if (nums.length > 0) {
        aiQuotaRemindPercents = [...new Set(nums)].sort((a, b) => a - b).join(',');
      }
    }

    if (Array.isArray(raw.aiQuotaAlertWindows)) {
      const seenWin = new Set();
      const extraWin = [];
      const allowCustom = providerSpec?.builtin === false;
      for (const entry of raw.aiQuotaAlertWindows) {
        if (typeof entry !== 'string') continue;
        const winKey = entry.trim();
        if (!winKey) continue;
        const isBuiltin = AI_QUOTA_WINDOW_ORDER.includes(winKey);
        if (isBuiltin || (allowCustom && QUOTA_WINDOW_KEY_RE.test(winKey))) {
          if (!seenWin.has(winKey)) {
            seenWin.add(winKey);
            if (!isBuiltin) extraWin.push(winKey);
          }
        }
      }
      aiQuotaAlertWindows = [...AI_QUOTA_WINDOW_ORDER.filter(w => seenWin.has(w)), ...extraWin];
    }
  }

  const price = typeof raw.price === 'string' ? raw.price.trim() : '';
  if (price.length > 60) return { ok: false, error: '费用说明不能超过 60 个字符。' };

  const rawUrl = typeof raw.renewUrl === 'string' ? raw.renewUrl.trim() : '';
  let renewUrl = '';
  if (rawUrl) {
    renewUrl = safeHttpUrl(rawUrl);
    if (!renewUrl) return { ok: false, error: '续费链接仅支持 http:// 或 https:// 开头的有效地址。' };
  }

  const note = typeof raw.note === 'string' ? raw.note.trim() : '';
  if (note.length > 1000) return { ok: false, error: '备注长度不能超过 1000 个字符。' };

  const payload = {
    ...(typeof raw.id === 'string' && raw.id.trim() ? { id: raw.id.trim() } : {}),
    kind,
    name,
    expireDate,
    cycle: Object.hasOwn(CYCLES, raw.cycle) ? raw.cycle : 'none',
    price,
    remindDays,
    notifyProfiles,
    renewUrl,
    note,
    enabled: raw.enabled !== false,
  };

  if (kind === 'subscription') {
    if (subscriptionUrl) payload.subscriptionUrl = subscriptionUrl;
    payload.subscriptionUserAgent = subscriptionUserAgent;
    payload.trafficRemindPercents = trafficRemindPercents;
    if (isObject(raw.parsedSubscription)) {
      payload.subscription = {
        upload: raw.parsedSubscription.upload ?? null,
        download: raw.parsedSubscription.download ?? null,
        used: raw.parsedSubscription.used ?? null,
        total: raw.parsedSubscription.total ?? null,
        remaining: raw.parsedSubscription.remaining ?? null,
        expireTimestamp: raw.parsedSubscription.expireTimestamp ?? null,
        neverExpires: raw.parsedSubscription.neverExpires === true,
        profileWebPageUrl: raw.parsedSubscription.profileWebPageUrl || '',
        profileTitle: raw.parsedSubscription.profileTitle || '',
        updateIntervalHours: raw.parsedSubscription.updateIntervalHours ?? null,
        source: raw.parsedSubscription.source || '',
        lastSyncAt: new Date().toISOString(),
        lastSyncOk: true,
        lastSyncError: '',
        consecutiveFailures: 0,
      };
    }
  } else if (kind === 'ai') {
    payload.aiProvider = aiProvider;
    if (aiApiKey) payload.aiApiKey = aiApiKey;
    payload.aiBalanceRemindThresholds = aiBalanceRemindThresholds;
    payload.aiQuotaRemindPercents = aiQuotaRemindPercents;
    payload.aiQuotaAlertWindows = aiQuotaAlertWindows;
    if (isObject(raw.parsedAi)) {
      payload.ai = {
        provider: raw.parsedAi.provider || aiProvider,
        providerLabel: raw.parsedAi.providerLabel || aiProvidersMap[aiProvider]?.label || '',
        mode: raw.parsedAi.mode || aiProvidersMap[aiProvider]?.mode || 'balance',
        isAvailable: raw.parsedAi.isAvailable ?? null,
        currency: raw.parsedAi.currency || 'CNY',
        totalBalance: raw.parsedAi.totalBalance ?? null,
        grantedBalance: raw.parsedAi.grantedBalance ?? null,
        toppedUpBalance: raw.parsedAi.toppedUpBalance ?? null,
        balances: Array.isArray(raw.parsedAi.balances) ? raw.parsedAi.balances : [],
        windows: raw.parsedAi.windows || null,
        lastSyncAt: new Date().toISOString(),
        lastSyncOk: true,
        lastSyncError: '',
        consecutiveFailures: 0,
      };
    }
  }

  return { ok: true, payload };
}

function readLegacyItems(rawConfig) {
  const root = isObject(rawConfig) ? rawConfig : {};
  const rawItems = isObject(root.items) ? root.items : {};
  return Array.isArray(rawItems.list) ? rawItems.list.filter(isObject) : [];
}

function readMonitorConfig(rawConfig) {
  const root = isObject(rawConfig) ? rawConfig : {};
  const rawDisplay = isObject(root.display) ? root.display : {};
  const rawSubscription = isObject(root.subscription) ? root.subscription : {};
  const rawAi = isObject(root.ai) ? root.ai : {};
  const rawNotify = isObject(root.notify) ? root.notify : {};

  return {
    display: {
      enabled: rawDisplay.enabled !== false,
      dockSide: rawDisplay.dockSide === 'right' ? 'right' : 'left',
      cardTheme: ['glass-dark', 'glass-light', 'auto', 'system'].includes(rawDisplay.cardTheme)
        ? rawDisplay.cardTheme
        : 'auto',
      consoleTheme: rawDisplay.consoleTheme ?? 'auto',
      autoHide: rawDisplay.autoHide === true,
      defaultExpanded: rawDisplay.defaultExpanded === true,
      maxSlots: clampInt(rawDisplay.maxSlots, 2, 8, 5),
    },
    subscription: {
      syncIntervalHours: clampInt(rawSubscription.syncIntervalHours, 1, 168, 6),
      defaultTrafficRemindPercents: parseTrafficThresholds(
        rawSubscription.defaultTrafficRemindPercents,
        DEFAULT_TRAFFIC_REMIND_PERCENTS,
      ),
      defaultUserAgent:
        typeof rawSubscription.defaultUserAgent === 'string' && rawSubscription.defaultUserAgent.trim()
          ? rawSubscription.defaultUserAgent.trim()
          : DEFAULT_SUBSCRIPTION_USER_AGENT,
    },
    ai: {
      syncIntervalMinutes: clampInt(rawAi.syncIntervalMinutes, 1, 1440, DEFAULT_AI_SYNC_INTERVAL_MINUTES),
      defaultBalanceRemindThresholds: parseBalanceThresholds(
        rawAi.defaultBalanceRemindThresholds,
        DEFAULT_AI_BALANCE_REMIND_THRESHOLDS,
      ),
      defaultQuotaRemindPercents: parseQuotaThresholds(
        rawAi.defaultQuotaRemindPercents,
        DEFAULT_AI_QUOTA_REMIND_PERCENTS,
      ),
    },
    notify: {
      enabled: rawNotify.enabled !== false,
      profile: typeof rawNotify.profile === 'string' ? rawNotify.profile.trim() : '',
      defaultRemindDays: parseRemindDays(rawNotify.defaultRemindDays, DEFAULT_REMIND_DAYS),
    },
  };
}

function resolveSurfaceTheme(cardTheme, hostTheme, systemDark) {
  if (cardTheme === 'system') return systemDark ? 'glass-dark' : 'glass-light';
  if (cardTheme === 'glass-light') return 'glass-light';
  if (cardTheme === 'auto') return hostTheme === 'dark' ? 'glass-dark' : 'glass-light';
  return 'glass-dark';
}

function evaluateClientState(config, nowMs = Date.now(), itemsOverride = undefined) {
  const today = formatLocalDate(nowMs);
  const rawList = Array.isArray(itemsOverride) ? itemsOverride : [];
  const defaultRemind = parseRemindDays(config?.notify?.defaultRemindDays, DEFAULT_REMIND_DAYS);

  const items = rawList.map((raw, idx) => {
    const item = isObject(raw) ? raw : {};
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `item-${idx + 1}`;
    const kind = item.kind === 'subscription' ? 'subscription' : item.kind === 'ai' ? 'ai' : 'manual';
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
    const remindDays = parseRemindDays(remindDaysRaw || item.remindDays, defaultRemind);
    const notifyProfiles = normalizeNotifyProfiles(item);
    const usesDefaultNotifyProfile = notifyProfiles.length === 0;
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
      if ((kind === 'subscription' || kind === 'ai') && !expireDate) {
        status = 'normal';
        urgencyRank = 3;
        statusText = '待同步';
      } else {
        status = 'invalid';
        urgencyRank = 4;
        statusText = '日期无效';
      }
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
    if (parsed && enabled && kind !== 'subscription') {
      if (cycleInfo.months > 0) {
        const prevStart = shiftCalendarMonths(parsed, -cycleInfo.months);
        const totalDays = Math.max(1, diffCalendarDays(prevStart, parsed));
        progress = clamp(diffCalendarDays(prevStart, today) / totalDays, 0, 1);
      } else {
        const horizon = Math.max(30, remindDays[0] || 30);
        progress = clamp(1 - daysLeft / horizon, 0, 1);
      }
    }

    const legacySubUrl = kind === 'subscription' ? safeHttpUrl(item.subscriptionUrl) : '';
    const legacyAiApiKey = kind === 'ai' && typeof item.aiApiKey === 'string' ? item.aiApiKey.trim() : '';

    return {
      id,
      kind,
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
      expiryStatus: parsed ? status : 'none',
      expiryStatusText: parsed ? statusText : '',
      primaryTrigger: 'expiry',
      progress,
      ...(kind === 'subscription' ? { subscriptionUrl: legacySubUrl, hasSubscriptionUrl: Boolean(legacySubUrl) } : {}),
      ...(kind === 'ai' ? { aiApiKey: legacyAiApiKey, hasAiApiKey: Boolean(legacyAiApiKey) } : {}),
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
    subscriptions: items.filter(it => it.kind === 'subscription').length,
    ai: items.filter(it => it.kind === 'ai').length,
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
    label: '更多监控',
    lead: rest[0],
    items: rest,
  });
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
  if (item.hero && (item.primaryTrigger === 'custom' || !item.validDate)) {
    return {
      num: item.hero.value || item.statusText || '正常',
      unit: item.hero.unit || '',
      compact: item.hero.compact || item.hero.value || item.statusText || '正常',
    };
  }
  if (item.kind === 'ai' && (!item.validDate || item.primaryTrigger === 'ai')) {
    if (item.ai?.mode === 'balance' && typeof item.ai.totalBalance === 'number') {
      if (item.ai.isAvailable === false || item.ai.totalBalance <= 0) {
        return { num: '不足', unit: '余额', compact: '余额不足' };
      }
      const fmt = formatCurrencyAmount(item.ai.totalBalance, item.ai.currency);
      return { num: fmt, unit: '余额', compact: fmt };
    }
    if (item.ai?.mode === 'quota' && typeof item.ai.primaryPercent === 'number') {
      const winLabel = item.ai.primaryWindowLabel || '配额';
      const primaryWin = item.ai.windows?.[item.ai.primaryWindowKey];
      if (item.ai.status === 'exhausted' && primaryWin?.rawStatus !== 'ok') {
        return { num: '限流', unit: winLabel, compact: `${winLabel} 限流` };
      }
      const pct = `${Math.round(item.ai.primaryPercent)}%`;
      return { num: pct, unit: `${winLabel}已用`, compact: item.ai.compactText || `${winLabel} ${pct}` };
    }
    if (item.ai?.lastSyncOk === false) {
      return { num: '异常', unit: '', compact: '同步失败' };
    }
    return { num: '待同步', unit: '', compact: '待同步' };
  }
  if (item.kind === 'subscription' && !item.validDate) {
    if (item.traffic?.total > 0 && item.traffic?.used !== null) {
      const rem = item.traffic.remaining ?? Math.max(0, item.traffic.total - item.traffic.used);
      if (item.traffic.used >= item.traffic.total) {
        return { num: '用尽', unit: '', compact: '流量用尽' };
      }
      if (item.primaryTrigger === 'traffic' && (item.status === 'critical' || item.status === 'warning')) {
        const pct = `${Math.round(item.traffic.usedPercent)}%`;
        return { num: pct, unit: '已用', compact: `已用 ${pct}` };
      }
      const remText = formatBytes(rem);
      const [n, u] = remText.split(' ');
      return { num: n || remText, unit: u ? `${u} 剩余` : '剩余', compact: `剩 ${remText}` };
    }
    if (item.traffic?.remaining !== null && item.traffic?.remaining !== undefined) {
      const remText = formatBytes(item.traffic.remaining);
      const [n, u] = remText.split(' ');
      return { num: n || remText, unit: u ? `${u} 剩余` : '剩余', compact: `剩 ${remText}` };
    }
    if (item.subscription?.lastSyncOk === false) {
      return { num: '异常', unit: '', compact: '同步失败' };
    }
    if (item.subscription?.neverExpires) {
      return { num: '长期', unit: '有效', compact: '长期有效' };
    }
    return { num: '待同步', unit: '', compact: '待同步' };
  }
  if ((item.isCustomKind || item.external) && !item.validDate) {
    return { num: item.statusText || '正常', unit: '', compact: item.hero?.compact || item.statusText || '正常' };
  }
  if (!item.validDate || item.daysLeft === null) return { num: '无效', unit: '', compact: '日期无效' };
  if (item.primaryTrigger === 'traffic' && item.traffic?.total > 0) {
    if (item.traffic.used >= item.traffic.total) {
      return { num: '用尽', unit: '', compact: '流量用尽' };
    }
    const pct = `${Math.round(item.traffic.usedPercent)}%`;
    return { num: pct, unit: '流量', compact: `已用 ${pct}` };
  }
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

function formatDateTimeShort(iso) {
  if (typeof iso !== 'string' || !iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function createConsoleIcon(doc) {
  const ns = 'http://www.w3.org/2000/svg';
  if (typeof doc.createElementNS === 'function') {
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const rect = doc.createElementNS(ns, 'rect');
    rect.setAttribute('x', '2.5');
    rect.setAttribute('y', '3.5');
    rect.setAttribute('width', '15');
    rect.setAttribute('height', '10.5');
    rect.setAttribute('rx', '2.2');
    rect.setAttribute('stroke', 'currentColor');
    rect.setAttribute('stroke-width', '1.6');
    const pulse = doc.createElementNS(ns, 'path');
    pulse.setAttribute('d', 'M5.5 9h2.2l1.4-2.4 1.8 4.4 1.4-2h2.2');
    pulse.setAttribute('stroke', 'currentColor');
    pulse.setAttribute('stroke-width', '1.6');
    pulse.setAttribute('stroke-linecap', 'round');
    pulse.setAttribute('stroke-linejoin', 'round');
    const stand = doc.createElementNS(ns, 'path');
    stand.setAttribute('d', 'M7.5 16.5h5');
    stand.setAttribute('stroke', 'currentColor');
    stand.setAttribute('stroke-width', '1.6');
    stand.setAttribute('stroke-linecap', 'round');
    svg.append(rect, pulse, stand);
    return svg;
  }
  const fallback = doc.createElement('span');
  fallback.className = 'sm-dot';
  return fallback;
}

const STAGE_CSS = `
:host {
  display: block;
}
.sm-root,
.sm-console-backdrop {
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
  --sm-input-bg: rgba(255, 255, 255, 0.08);
  --sm-spring: cubic-bezier(0.22, 1, 0.36, 1);

  color-scheme: dark;
}
.sm-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  font-family: var(--sp-font, -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Noto Sans SC', sans-serif);
  color: var(--sm-fg);
  z-index: 1;
}
.sm-root[data-surface="glass-light"],
.sm-console-backdrop[data-surface="glass-light"] {
  --sm-surface: rgba(255, 255, 255, 0.72);
  --sm-surface-hover: rgba(255, 255, 255, 0.86);
  --sm-surface-strong: rgba(255, 255, 255, 0.94);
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
  --sm-input-bg: rgba(15, 23, 42, 0.045);
  color-scheme: light;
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
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
  transition: opacity 0.18s ease;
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
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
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

/* Unified Side Dock (Launcher above Stage Manager Strip) */
.sm-dock {
  position: fixed;
  top: 50%;
  transform: translate3d(0, -50%, 0);
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 4px;
  max-height: calc(100vh - 96px);
  perspective: 840px;
  transform-style: preserve-3d;
  pointer-events: none;
  z-index: 3;
  transition: opacity 0.18s ease;
}
.sm-root[data-console="open"] .sm-dock,
.sm-root[data-console="open"] .sm-edge-sensor {
  opacity: 0;
  pointer-events: none;
}
.sm-root[data-dock="left"] .sm-dock {
  left: 10px;
  align-items: flex-start;
}
.sm-root[data-dock="right"] .sm-dock {
  right: 10px;
  align-items: flex-end;
}

/* Console Launcher Slot & Button (persistent above strip, follows dockSide) */
.sm-launcher-slot {
  position: relative;
  flex: none;
  width: clamp(148px, 12.5vw, 172px);
  z-index: 4;
  transform-style: preserve-3d;
  pointer-events: auto;
  transition: transform 0.44s var(--sm-spring), opacity 0.34s ease;
}
.sm-root[data-dock="left"] .sm-launcher-slot {
  transform-origin: left center;
  transform: rotateY(18deg) translateZ(0);
}
.sm-root[data-dock="right"] .sm-launcher-slot {
  transform-origin: right center;
  transform: rotateY(-18deg) translateZ(0);
}
.sm-root[data-launcher-collapsed="false"] .sm-launcher-slot {
  transition-delay: 0ms;
}
.sm-root[data-dock="left"][data-launcher-collapsed="true"] .sm-launcher-slot {
  transform: rotateY(28deg) translate3d(-135%, 0, -24px) scale(0.86);
  opacity: 0;
  pointer-events: none;
  transition-delay: 0ms;
}
.sm-root[data-dock="right"][data-launcher-collapsed="true"] .sm-launcher-slot {
  transform: rotateY(-28deg) translate3d(135%, 0, -24px) scale(0.86);
  opacity: 0;
  pointer-events: none;
  transition-delay: 0ms;
}
.sm-launcher-slot:hover,
.sm-launcher-slot:focus-within {
  transition-delay: 0ms !important;
}
.sm-root[data-dock="left"][data-launcher-collapsed="false"] .sm-dock:hover .sm-launcher-slot:not(:hover):not(:focus-within) {
  opacity: 0.82;
  transform: rotateY(22deg) translate3d(-2px, 0, -8px) scale(0.96);
}
.sm-root[data-dock="right"][data-launcher-collapsed="false"] .sm-dock:hover .sm-launcher-slot:not(:hover):not(:focus-within) {
  opacity: 0.82;
  transform: rotateY(-22deg) translate3d(2px, 0, -8px) scale(0.96);
}
.sm-root[data-dock="left"][data-launcher-collapsed="false"] .sm-launcher-slot:hover,
.sm-root[data-dock="left"][data-launcher-collapsed="false"] .sm-launcher-slot:focus-within {
  transform: rotateY(2deg) translate3d(14px, -2px, 28px) scale(1.055);
  z-index: 5;
}
.sm-root[data-dock="right"][data-launcher-collapsed="false"] .sm-launcher-slot:hover,
.sm-root[data-dock="right"][data-launcher-collapsed="false"] .sm-launcher-slot:focus-within {
  transform: rotateY(-2deg) translate3d(-14px, -2px, 28px) scale(1.055);
  z-index: 5;
}

.sm-console-launcher {
  appearance: none;
  pointer-events: auto;
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 9px 11px;
  border-radius: 14px;
  border: 1px solid var(--sm-border);
  background: var(--sm-surface);
  backdrop-filter: blur(22px) saturate(165%);
  -webkit-backdrop-filter: blur(22px) saturate(165%);
  box-shadow: inset 0 1px 0 var(--sm-highlight), var(--sm-thumb-shadow);
  color: var(--sm-fg);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  outline: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
  transition: background 0.2s ease, border-color 0.2s ease, box-shadow 0.22s ease;
}
.sm-launcher-slot:hover .sm-console-launcher,
.sm-launcher-slot:focus-within .sm-console-launcher {
  background: var(--sm-surface-hover);
  border-color: var(--sm-border-hover);
  box-shadow: inset 0 1px 0 var(--sm-highlight), var(--sm-hover-halo);
}
.sm-console-launcher:focus-visible {
  border-color: var(--sm-accent);
  box-shadow: 0 0 0 2px var(--sm-accent), var(--sm-hover-halo);
}
.sm-console-launcher.is-open {
  border-color: var(--sm-accent);
  background: var(--sm-surface-hover);
}
.sm-launcher-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--tone, var(--sm-accent));
  flex: none;
}
.sm-launcher-label {
  white-space: nowrap;
}
.sm-launcher-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: auto;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  background: var(--sm-pill-bg);
  color: var(--sm-muted);
}
.sm-console-launcher[data-urgent="true"] .sm-launcher-badge {
  background: color-mix(in srgb, var(--tone, var(--sm-danger)) 20%, transparent);
  color: var(--tone, var(--sm-danger));
}

/* Side Thumbnail Strip ("The Cast") */
.sm-strip {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 0 0 8px;
  transform-style: preserve-3d;
  pointer-events: none;
}
.sm-strip[hidden] {
  display: none;
}

/* Thumbnail Slot */
.sm-slot {
  position: relative;
  width: clamp(148px, 12.5vw, 172px);
  height: 70px;
  transform-style: preserve-3d;
  pointer-events: auto;
  transition: transform 0.44s var(--sm-spring), opacity 0.34s ease;
}
.sm-slot.is-empty {
  height: 58px;
  opacity: 0.9;
}
.sm-slot.is-empty:hover,
.sm-slot.is-empty:focus-within {
  opacity: 1;
}
.sm-root[data-collapsed="false"] .sm-slot {
  transition-delay: calc(var(--slot-i, 0) * 28ms);
}
.sm-root[data-narrow="true"][data-collapsed="false"] .sm-slot {
  transition-delay: calc((var(--slot-i, 0) + 1) * 28ms);
}
.sm-root[data-dock="left"][data-collapsed="true"] .sm-slot {
  transform: rotateY(28deg) translate3d(-135%, 0, -24px) scale(0.86);
  opacity: 0;
  pointer-events: none;
  transition-delay: calc(var(--slot-i, 0) * 16ms);
}
.sm-root[data-dock="right"][data-collapsed="true"] .sm-slot {
  transform: rotateY(-28deg) translate3d(135%, 0, -24px) scale(0.86);
  opacity: 0;
  pointer-events: none;
  transition-delay: calc(var(--slot-i, 0) * 16ms);
}
.sm-root[data-narrow="true"][data-collapsed="true"] .sm-slot {
  transition-delay: calc((var(--slot-i, 0) + 1) * 16ms);
}
.sm-slot:hover,
.sm-slot:focus-within {
  transition-delay: 0ms !important;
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
  transition: transform 0.44s var(--sm-spring), opacity 0.3s ease;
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

.sm-root[data-collapsed="false"] .sm-dock:hover .sm-slot:not(:hover):not(:focus-within):not(.is-staged) {
  opacity: 0.82;
}
.sm-root[data-dock="left"][data-collapsed="false"] .sm-dock:hover .sm-slot:not(:hover):not(:focus-within):not(.is-staged) {
  transform: rotateY(22deg) translate3d(-2px, 0, -8px) scale(0.96);
}
.sm-root[data-dock="right"][data-collapsed="false"] .sm-dock:hover .sm-slot:not(:hover):not(:focus-within):not(.is-staged) {
  transform: rotateY(-22deg) translate3d(2px, 0, -8px) scale(0.96);
}

.sm-root[data-dock="left"][data-collapsed="false"] .sm-slot:hover,
.sm-root[data-dock="left"][data-collapsed="false"] .sm-slot:focus-within {
  transform: rotateY(2deg) translate3d(14px, -2px, 28px) scale(1.055);
  z-index: 5;
}
.sm-root[data-dock="right"][data-collapsed="false"] .sm-slot:hover,
.sm-root[data-dock="right"][data-collapsed="false"] .sm-slot:focus-within {
  transform: rotateY(-2deg) translate3d(-14px, -2px, 28px) scale(1.055);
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
  opacity: 0.92;
  transform: rotateY(4deg) translate3d(8px, 0, 14px) scale(0.96);
}
.sm-root[data-dock="right"] .sm-slot.is-staged:hover {
  opacity: 0.92;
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
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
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
  gap: 6px;
}
.sm-thumb-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--sm-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex: 1;
}
.sm-thumb-days {
  font-size: 11.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--tone, var(--sm-fg));
  flex: none;
  white-space: nowrap;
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
  box-sizing: border-box;
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  pointer-events: none;
  z-index: 4;
}
.sm-stage-wrap[hidden] { display: none; }

.sm-stage-card {
  box-sizing: border-box;
  pointer-events: auto;
  width: min(440px, 100%);
  max-height: min(680px, calc(100vh - 48px));
  max-height: min(680px, calc(100dvh - 48px));
  display: flex;
  flex-direction: column;
  padding: 0;
  border-radius: 20px;
  border: 1px solid var(--sm-border);
  background: var(--sm-surface-strong);
  backdrop-filter: blur(36px) saturate(180%);
  -webkit-backdrop-filter: blur(36px) saturate(180%);
  box-shadow: inset 0 1px 0 var(--sm-highlight), var(--sm-shadow);
  overflow: hidden;
  will-change: transform, opacity;
}
.sm-stage-ghost {
  position: fixed;
  margin: 0;
  pointer-events: none !important;
  z-index: 3;
  will-change: transform, opacity;
}

.sm-stage-head {
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 14px;
  border-bottom: 1px solid var(--sm-border);
}
.sm-stage-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  padding: 14px 20px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.sm-stage-body > * {
  flex-shrink: 0;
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
  margin: 0;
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
  flex-wrap: wrap;
  justify-content: flex-end;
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
.sm-meta-cell.is-full {
  grid-column: 1 / -1;
}
.sm-meta-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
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
.sm-meta-val.is-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
  word-break: break-all;
  user-select: text;
  -webkit-user-select: text;
}
.sm-meta-val[data-warn="true"] {
  color: var(--sm-warning);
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

/* Subscription Traffic & Sync Panels */
.sm-traffic-panel {
  padding: 11px 13px;
  border-radius: 13px;
  background: var(--sm-pill-bg);
  border: 1px solid var(--sm-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sm-traffic-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.sm-traffic-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--sm-fg);
}
.sm-traffic-rem {
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--tone, var(--sm-accent));
}
.sm-traffic-sub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--sm-muted);
  font-variant-numeric: tabular-nums;
}

.sm-sync-warn {
  padding: 8px 11px;
  border-radius: 11px;
  border: 1px solid color-mix(in srgb, var(--sm-warning) 45%, transparent);
  background: color-mix(in srgb, var(--sm-warning) 13%, transparent);
  color: var(--sm-warning);
  font-size: 12px;
  font-weight: 600;
  word-break: break-word;
}

.sm-console-traffic-bar {
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: var(--sm-track);
  overflow: hidden;
}
.sm-console-traffic-bar > i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--tone, var(--sm-accent));
  transition: width 0.35s var(--sm-spring);
}

/* AI Provider Balance & Quota Panels */
.sm-ai-panel {
  padding: 11px 13px;
  border-radius: 13px;
  background: var(--sm-pill-bg);
  border: 1px solid var(--sm-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sm-ai-balance-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.sm-ai-balance-val {
  font-size: 18px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  color: var(--sm-fg);
}
.sm-ai-balance-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--sm-muted);
  font-variant-numeric: tabular-nums;
}
.sm-ai-window-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.sm-ai-window-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sm-ai-window-row[data-status="critical"] { --win-tone: var(--sm-danger); }
.sm-ai-window-row[data-status="warning"] { --win-tone: var(--sm-warning); }
.sm-ai-window-row[data-status="normal"] { --win-tone: var(--sm-ok); }
.sm-ai-window-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.sm-ai-window-label {
  font-weight: 600;
  color: var(--sm-fg);
}
.sm-ai-window-reset {
  font-size: 11px;
  color: var(--sm-muted);
  margin-left: 6px;
  font-weight: 500;
}
.sm-ai-window-pct {
  font-weight: 700;
  color: var(--win-tone, var(--sm-accent));
}
.sm-ai-window-row .sm-console-traffic-bar > i {
  background: var(--win-tone, var(--sm-accent));
}
.sm-provider-pills,
.sm-window-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}

.sm-kind-switch {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  border-radius: 12px;
  border: 1px solid var(--sm-border);
  background: var(--sm-input-bg);
  align-self: stretch;
}
.sm-kind-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  appearance: none;
  border: none;
  background: transparent;
  color: var(--sm-muted);
  border-radius: 9px;
  padding: 6px 13px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease;
}
.sm-kind-btn:hover {
  color: var(--sm-fg);
}
.sm-kind-btn.is-active {
  background: var(--sm-primary);
  color: var(--sm-accent-fg);
}

.sm-sub-url-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.sm-sub-url-row .sm-input {
  flex: 1;
  min-width: 200px;
}

.sm-sub-preview {
  padding: 9px 12px;
  border-radius: 11px;
  border: 1px solid color-mix(in srgb, var(--sm-ok) 40%, transparent);
  background: color-mix(in srgb, var(--sm-ok) 11%, transparent);
  color: var(--sm-fg);
  font-size: 12px;
  line-height: 1.5;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.sm-sub-preview[data-tone="warn"] {
  border-color: color-mix(in srgb, var(--sm-warning) 45%, transparent);
  background: color-mix(in srgb, var(--sm-warning) 12%, transparent);
  color: var(--sm-warning);
}

.sm-ua-presets {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 2px;
}

/* Unified Overview List inside Console Modal */
.sm-overview-list .sm-empty-body { margin-top: 20px; }
.sm-overview-list {
  padding: 0 22px 20px;
  min-width: 0;
}
.sm-list-section-head {
  padding: 16px 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--sm-muted);
}
.sm-overview-row {
  display: flex;
  align-items: center;
  gap: 16px;
  border-bottom: 1px solid var(--sm-border);
  transition: background 0.18s ease;
}
.sm-overview-row:hover { background: var(--sm-pill-bg); }
.sm-overview-row[data-status="normal"] { --tone: var(--sm-ok); }
.sm-overview-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  color: var(--sm-accent);
  background: color-mix(in srgb, currentColor 11%, transparent);
}
.sm-overview-icon[data-kind="subscription"] { color: var(--sm-ok); }
.sm-overview-icon[data-kind="ai"] { color: var(--sm-ai); }
.sm-overview-icon[data-kind="external"],
.sm-overview-row[data-enabled="false"] .sm-overview-icon { color: var(--sm-muted); }
.sm-overview-hit {
  appearance: none;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  outline: none;
}
.sm-overview-hit:focus-visible {
  box-shadow: inset 0 0 0 2px var(--sm-accent);
  border-radius: 11px;
}
.sm-overview-lead {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}
.sm-overview-main {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sm-overview-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.sm-overview-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--sm-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sm-overview-row[data-enabled="false"] .sm-overview-name {
  color: var(--sm-muted);
  font-weight: 500;
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--sm-muted) 65%, transparent);
}
.sm-overview-tag,
.sm-overview-sub,
.sm-overview-right {
  font-size: 12px;
  color: var(--sm-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sm-overview-tag {
  max-width: 46%;
  font-size: 11px;
}
.sm-overview-right {
  flex: none;
  max-width: 38%;
  font-size: 13px;
  font-weight: 600;
  color: var(--tone);
}
.sm-disabled-badge {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  color: var(--sm-muted);
  background: var(--sm-input-bg);
  border: 1px dashed color-mix(in srgb, var(--sm-muted) 48%, transparent);
  white-space: nowrap;
}
.sm-overview-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: none;
}
.sm-row-switch {
  appearance: none;
  position: relative;
  width: 32px;
  height: 18px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--sm-muted) 42%, transparent);
  background: color-mix(in srgb, var(--sm-muted) 22%, transparent);
  cursor: pointer;
  flex: none;
  transition: background 0.18s ease, border-color 0.18s ease, opacity 0.18s ease;
}
.sm-row-switch.is-on {
  border-color: var(--sm-accent);
  background: var(--sm-accent);
}
.sm-row-switch:disabled {
  opacity: 0.55;
  cursor: default;
}
.sm-row-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  transition: transform 0.2s var(--sm-spring);
}
.sm-row-switch.is-on .sm-row-switch-thumb {
  transform: translateX(14px);
}
.sm-row-act-btn {
  appearance: none;
  border: 1px solid var(--sm-border);
  background: var(--sm-input-bg);
  color: var(--sm-muted);
  border-radius: 8px;
  padding: 4px 8px;
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.18s ease, border-color 0.18s ease, background 0.18s ease;
}
.sm-row-act-btn:hover {
  color: var(--sm-fg);
  border-color: var(--sm-accent);
  background: var(--sm-pill-bg-hover);
}
.sm-row-act-btn:disabled {
  opacity: 0.55;
  cursor: default;
}
.sm-pill.is-disabled {
  border: 1px dashed color-mix(in srgb, var(--sm-muted) 52%, transparent);
  background: transparent;
  color: var(--sm-muted);
}

/* Footer Actions */
.sm-stage-foot {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 12px 20px 16px;
  border-top: 1px solid var(--sm-border);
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
  justify-content: center;
  gap: 5px;
  transition: transform 0.18s var(--sm-spring), border-color 0.18s ease, background 0.18s ease, opacity 0.18s ease;
}
.sm-btn:hover {
  border-color: var(--sm-accent);
  background: var(--sm-pill-bg-hover);
}
.sm-btn:active { transform: scale(0.97); }
.sm-btn:disabled { opacity: 0.55; cursor: default; transform: none; }
.sm-btn-sm {
  padding: 5px 10px;
  font-size: 12px;
  border-radius: 9px;
}
.sm-btn-primary {
  background: var(--sm-accent);
  color: var(--sm-accent-fg);
  border-color: transparent;
}
.sm-btn-primary:hover {
  border-color: transparent;
  background: var(--sm-accent);
  filter: brightness(1.08);
}
.sm-btn-danger {
  color: var(--sm-danger);
  border-color: color-mix(in srgb, var(--sm-danger) 35%, transparent);
  background: color-mix(in srgb, var(--sm-danger) 12%, transparent);
}
.sm-btn-danger:hover {
  border-color: var(--sm-danger);
  background: color-mix(in srgb, var(--sm-danger) 20%, transparent);
}

.sm-empty-body {
  padding: 22px 16px;
  border-radius: 14px;
  background: var(--sm-pill-bg);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.sm-empty-body p {
  margin: 0;
  font-size: 13px;
  color: var(--sm-muted);
  max-width: 340px;
  line-height: 1.5;
}

.sm-foot-meta {
  font-size: 11px;
  color: var(--sm-muted);
}

/* Monitoring Console Modal */
.sm-console-backdrop {
  box-sizing: border-box;
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(6, 8, 14, 0.45);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  pointer-events: auto;
  z-index: 10;
}
.sm-console-backdrop[hidden] {
  display: none;
}

.sm-console-dialog {
  box-sizing: border-box;
  --sm-panel: #1a1e27;
  --sm-side: #141821;
  --sm-fg: #f2f5fc;
  --sm-muted: #a5afc2;
  --sm-border: #ffffff18;
  --sm-input-bg: #ffffff08;
  --sm-accent: #91b6ff;
  --sm-primary: #3569dc;
  --sm-ai: #c0a6ff;
  --sm-pill-bg: #ffffff0c;
  font-size: 14px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  width: min(920px, 100%);
  height: min(760px, 90dvh, 100%);
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  border: 1px solid var(--sm-border);
  background: var(--sm-panel);
  box-shadow: var(--sm-shadow);
  overflow: hidden;
  color: var(--sm-fg);
}
.sm-console-backdrop[data-surface="glass-light"] .sm-console-dialog {
  --sm-panel: #fff;
  --sm-side: #f6f8fc;
  --sm-fg: #192339;
  --sm-muted: #596780;
  --sm-border: #182b4d1c;
  --sm-input-bg: #fff;
  --sm-pill-bg: #243e700a;
  --sm-accent: #255bcc;
  --sm-ok: #087e66;
  --sm-ai: #754cc4;
  --sm-warning: #a55a02;
}
.sm-console-dialog .sm-btn { border-radius: 8px; }
.sm-console-dialog .sm-btn-primary { background: var(--sm-primary); }
.sm-console-dialog :focus-visible { outline: 2px solid var(--sm-accent); outline-offset: -2px; }
.sm-console-glyph {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.sm-console-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px 14px;
  border-bottom: 1px solid var(--sm-border);
  flex-wrap: wrap;
}
.sm-console-title,
.sm-console-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sm-console-title { margin: 0; font-size: 18px; gap: 10px; }
.sm-console-title svg { width: 25px; height: 25px; color: var(--sm-accent); }
.sm-console-actions .sm-icon-btn {
  display: grid;
  place-items: center;
  min-height: 34px;
  padding: 0 8px;
  border-radius: 8px;
}
.sm-console-actions .sm-icon-btn:has(svg):not(:hover) { background: transparent; }
.sm-console-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  padding: 22px 30px 0;
  scroll-padding-bottom: 80px;
}
.sm-console-body[data-view="list"] {
  display: grid;
  container-type: size;
  grid-template-columns: 210px minmax(0, 1fr);
  grid-template-rows: auto 1fr;
  padding: 0;
  scroll-padding: 76px 0 0;
}
.sm-console-sidebar {
  grid-row: 1 / 3;
  position: sticky;
  top: 0;
  height: 100%;
  max-height: 100cqh;
  box-sizing: border-box;
  padding: 20px 14px;
  display: flex;
  flex-direction: column;
  overflow: auto;
  background: var(--sm-side);
  border-right: 1px solid var(--sm-border);
}
.sm-console-sidebar h3 {
  margin: 0 10px 10px;
  font-size: 12px;
  color: var(--sm-muted);
}
.sm-notify-bar {
  margin-top: auto;
  border-top: 1px solid var(--sm-border);
  padding: 16px 4px 0;
}
.sm-notify-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 600;
  color: var(--sm-fg);
  min-width: 0;
}
.sm-notify-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex: none;
  background: var(--sm-muted);
}
.sm-notify-dot[data-state="ready"] {
  background: var(--sm-ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--sm-ok) 22%, transparent);
}
.sm-notify-dot[data-state="warn"] {
  background: var(--sm-warning);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--sm-warning) 22%, transparent);
}
.sm-notify-dot[data-state="off"] {
  background: var(--sm-muted);
}
.sm-notify-controls {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 12px;
}
.sm-notify-controls .sm-btn { padding: 6px 2px; font-size: 11.5px; }
.sm-notify-select-label,
.sm-notify-controls .sm-select,
.sm-notify-controls .sm-btn:only-child {
  grid-column: 1 / -1;
  min-width: 0;
  font-size: 12px;
}
.sm-notify-select-label { color: var(--sm-muted); }
.sm-filter-pills {
  display: grid;
  gap: 4px;
  margin-bottom: 20px;
}
.sm-filter-pill {
  appearance: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 9px;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 13px;
  color: var(--sm-fg);
  cursor: pointer;
}
.sm-filter-pill::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--filter-color, var(--sm-accent));
}
.sm-filter-pill[data-filter="expired"] { --filter-color: var(--sm-danger); }
.sm-filter-pill[data-filter="urgent"] { --filter-color: var(--sm-warning); }
.sm-filter-pill[data-filter="normal"] { --filter-color: var(--sm-ok); }
.sm-filter-pill[data-filter="disabled"] { --filter-color: var(--sm-muted); }
.sm-filter-pill strong { margin-left: auto; font-variant-numeric: tabular-nums; }
.sm-filter-pill:hover { background: var(--sm-pill-bg-hover); }
.sm-filter-pill[aria-pressed="true"] {
  color: var(--sm-accent);
  font-weight: 600;
  background: color-mix(in srgb, var(--sm-accent) 11%, transparent);
}
.sm-filter-inputs {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--sm-panel);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 18px 22px 14px;
  border-bottom: 1px solid var(--sm-border);
}
.sm-filter-inputs svg {
  position: absolute;
  left: 34px;
  color: var(--sm-muted);
  pointer-events: none;
}
.sm-input,
.sm-select,
.sm-textarea {
  appearance: none;
  border: 1px solid var(--sm-border);
  background: var(--sm-input-bg);
  color: var(--sm-fg);
  border-radius: 10px;
  padding: 7px 11px;
  font: inherit;
  font-size: 13px;
  outline: none;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
  box-sizing: border-box;
}
.sm-console-dialog .sm-select {
  appearance: auto;
  cursor: pointer;
  text-overflow: ellipsis;
}
.sm-input:focus,
.sm-select:focus,
.sm-textarea:focus {
  border-color: var(--sm-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--sm-accent) 24%, transparent);
}
.sm-search-input {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding-left: 38px;
  background: var(--sm-side);
}
.sm-textarea {
  resize: vertical;
  min-height: 62px;
}

.sm-copy-btn {
  appearance: none;
  border: 1px solid var(--sm-border);
  background: var(--sm-pill-bg);
  color: var(--sm-muted);
  border-radius: 7px;
  padding: 2px 8px;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  flex: none;
  transition: color 0.18s ease, border-color 0.18s ease, background 0.18s ease;
}
.sm-copy-btn:hover {
  color: var(--sm-fg);
  border-color: var(--sm-accent);
}

/* Detail View inside Console Modal */
.sm-detail-wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.sm-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.sm-detail-head-main {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  flex: 1;
}
.sm-detail-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.sm-detail-title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--sm-fg);
  word-break: break-word;
}
.sm-detail-body {
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.sm-disabled-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px dashed color-mix(in srgb, var(--sm-muted) 48%, transparent);
  background: repeating-linear-gradient(
    -45deg,
    transparent,
    transparent 8px,
    color-mix(in srgb, var(--sm-muted) 5%, transparent) 8px,
    color-mix(in srgb, var(--sm-muted) 5%, transparent) 16px
  );
  font-size: 12px;
  color: var(--sm-muted);
}
.sm-detail-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

/* Editor View inside Console Modal */
.sm-editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.sm-editor-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
}
.sm-editor-title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.sm-console-form {
  display: flex;
  flex-direction: column;
  gap: 18px;
  margin-top: 20px;
}
.sm-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.sm-form-field {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.sm-form-field.is-full {
  grid-column: 1 / -1;
}
.sm-form-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--sm-muted);
}
.sm-form-label > i {
  font-style: normal;
  color: var(--sm-danger);
  margin-left: 3px;
}
.sm-form-hint {
  font-size: 11px;
  color: var(--sm-muted);
}
.sm-date-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.sm-date-row .sm-input {
  flex: 1;
  min-width: 140px;
}
.sm-quick-btn {
  appearance: none;
  border: 1px solid var(--sm-border);
  background: var(--sm-pill-bg);
  color: var(--sm-muted);
  border-radius: 8px;
  padding: 5px 8px;
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.sm-quick-btn:hover {
  color: var(--sm-fg);
  border-color: var(--sm-accent);
}

.sm-channel-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sm-channel-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}
.sm-channel-pill {
  appearance: none;
  border: 1px solid var(--sm-border);
  background: var(--sm-pill-bg);
  color: var(--sm-fg);
  border-radius: 10px;
  padding: 6px 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: border-color 0.18s ease, background 0.18s ease, color 0.18s ease;
}
.sm-channel-pill:hover {
  border-color: var(--sm-border-hover);
  background: var(--sm-pill-bg-hover);
}
.sm-channel-pill.is-selected {
  border-color: var(--sm-accent);
  background: color-mix(in srgb, var(--sm-accent) 18%, transparent);
  color: var(--sm-fg);
}
.sm-channel-pill.is-warn:not(.is-selected) {
  border-color: color-mix(in srgb, var(--sm-warning) 38%, transparent);
}
.sm-channel-pill.is-missing {
  border-color: color-mix(in srgb, var(--sm-warning) 60%, transparent);
  background: color-mix(in srgb, var(--sm-warning) 15%, transparent);
  color: var(--sm-warning);
}
.sm-channel-pill-sub {
  font-size: 11px;
  font-weight: 500;
  color: var(--sm-muted);
}
.sm-channel-empty-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px dashed var(--sm-border);
  background: var(--sm-input-bg);
  font-size: 12px;
  color: var(--sm-muted);
}

.sm-switch-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.sm-switch-row input[type="checkbox"] {
  width: 16px;
  height: 16px;
  accent-color: var(--sm-accent);
  cursor: pointer;
}

.sm-form-error {
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--sm-danger) 45%, transparent);
  background: color-mix(in srgb, var(--sm-danger) 14%, transparent);
  color: var(--sm-danger);
  font-size: 12.5px;
  font-weight: 600;
}
.sm-form-error[hidden] {
  display: none;
}

.sm-editor-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.sm-form-section {
  grid-column: 1 / -1;
  font-size: 14px;
  margin: 6px 0 0;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--sm-border);
}
.sm-console-form .sm-form-hint { font-size: 12px; }
.sm-console-form :is(.sm-input, .sm-select, .sm-textarea) {
  min-width: 0;
  min-height: 38px;
  border-radius: 8px;
}
.sm-console-form .sm-sub-url-row .sm-input { flex-basis: 200px; }
.sm-detail-wrap[data-status="normal"] { --tone: var(--sm-ok); }
.sm-detail-wrap .sm-hero {
  padding: 22px;
  background: color-mix(in srgb, var(--tone, var(--sm-accent)) 7%, var(--sm-panel));
}
.sm-detail-wrap .sm-meta-grid {
  gap: 1px;
  border: 1px solid var(--sm-border);
  background: var(--sm-border);
  border-radius: 12px;
  overflow: hidden;
}
.sm-detail-wrap .sm-meta-cell {
  padding: 14px 18px;
  border-radius: 0;
  background: var(--sm-panel);
}
.sm-detail-actions,
.sm-editor-foot {
  position: sticky;
  bottom: 0;
  z-index: 1;
  padding: 14px 0;
  background: var(--sm-panel);
  border-top: 1px solid var(--sm-border);
}
.sm-console-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 11px 20px;
  border-top: 1px solid var(--sm-border);
  font-size: 11.5px;
  color: var(--sm-muted);
}

@media (max-width: 1180px) {
  .sm-launcher-slot {
    width: 152px;
  }
  .sm-slot {
    width: 152px;
    height: 68px;
  }
  .sm-slot.is-empty {
    height: 54px;
  }
}

@media (max-width: 720px) {
  .sm-root[data-dock="left"] .sm-dock { left: 8px; gap: 9px; }
  .sm-root[data-dock="right"] .sm-dock { right: 8px; gap: 9px; }
  .sm-launcher-slot { width: 156px; }
  .sm-console-launcher { padding: 8px 10px; font-size: 11.5px; gap: 6px; }
  .sm-strip { gap: 9px; }
  .sm-slot { width: 156px; height: 66px; }
  .sm-slot.is-empty { height: 52px; }
  .sm-stage-wrap {
    padding: 16px;
  }
  .sm-stage-card {
    max-height: calc(100vh - 32px);
    max-height: calc(100dvh - 32px);
    border-radius: 16px;
  }
  .sm-stage-head {
    padding: 15px 16px 12px;
  }
  .sm-stage-body {
    padding: 12px 16px 15px;
    gap: 12px;
  }
  .sm-stage-foot {
    padding: 11px 16px 14px;
  }
  .sm-console-backdrop { padding: 6px; }
  .sm-console-dialog { height: 100%; border-radius: 14px; }
  .sm-console-head { padding: 10px; gap: 4px; }
  .sm-console-title { font-size: 16px; }
  .sm-console-title svg, .sm-console-foot span + span,
  .sm-console-sidebar h3, .sm-filter-pill::before,
  .sm-overview-tag, .sm-kind-btn svg { display: none; }
  .sm-console-actions { gap: 2px; }
  .sm-console-actions .sm-icon-btn { padding: 0 6px; }
  .sm-console-body { padding: 14px 12px 0; }
  .sm-console-foot { padding: 8px 12px; }
  .sm-console-body[data-view="list"] { display: block; container-type: normal; }
  .sm-console-sidebar {
    position: static;
    height: auto;
    padding: 10px;
    border: none;
  }
  .sm-filter-pills { grid-template-columns: repeat(5, 1fr); margin: 0; }
  .sm-filter-pill { flex-direction: column-reverse; gap: 2px; font-size: 11px; padding: 6px 0; }
  .sm-filter-pill strong { margin: 0; font-size: 17px; }
  .sm-notify-bar { padding: 8px 0 0; border: 0; }
  .sm-notify-controls { display: flex; flex-wrap: wrap; align-items: center; margin-top: 6px; }
  .sm-notify-controls .sm-select { flex: 1 1 98px; padding: 6px; }
  .sm-notify-controls .sm-btn { padding: 5px; }
  .sm-filter-inputs { padding: 10px; gap: 6px; }
  .sm-filter-inputs svg { left: 20px; }
  .sm-overview-list { padding: 0 10px 12px; }
  .sm-overview-hit { align-items: stretch; flex-direction: column; gap: 4px; padding: 10px 0; }
  .sm-overview-right, .sm-disabled-badge { align-self: flex-start; margin-left: 46px; max-width: calc(100% - 46px); }
  .sm-overview-actions, .sm-overview-row { gap: 8px; }
  .sm-form-grid, .sm-detail-wrap .sm-meta-grid { grid-template-columns: minmax(0, 1fr); }
  .sm-kind-btn { padding: 8px 2px; font-size: 12px; flex: auto; }
  .sm-detail-wrap .sm-hero-row { flex-wrap: wrap; }
  .sm-console-form .sm-date-row .sm-input { flex-basis: 132px; }
  .sm-detail-actions {
    align-items: stretch;
  }
}

@media (hover: none), (pointer: coarse) {
  .sm-edge-sensor {
    width: 28px;
  }
  .sm-grabber {
    width: 16px;
    height: 76px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sm-strip,
  .sm-slot,
  .sm-launcher-slot,
  .sm-stack-layer,
  .sm-grabber,
  .sm-console-launcher,
  .sm-stage-card,
  .sm-stage-ghost,
  .sm-console-backdrop,
  .sm-console-dialog,
  .sm-progress-fill,
  .sm-thumb-bar > i,
  .sm-console-traffic-bar > i,
  .sm-overview-row,
  .sm-row-switch,
  .sm-row-switch-thumb,
  .sm-row-act-btn,
  .sm-channel-pill,
  .sm-kind-btn,
  .sm-btn {
    transition: none !important;
    animation: none !important;
  }
}
`;

export function createMonitorFrontend() {
  let active = false;
  let currentCtx = null;
  let rootEl = null;
  let sensorEl = null;
  let grabberEl = null;
  let grabberDotEl = null;
  let dockEl = null;
  let launcherSlotEl = null;
  let launcherEl = null;
  let launcherDotEl = null;
  let launcherBadgeEl = null;
  let stripEl = null;
  let stageWrapEl = null;
  let stageCardEl = null;
  let consoleBackdropEl = null;
  let consoleDialogEl = null;
  let consoleHeadEl = null;
  let consoleBodyEl = null;
  let consoleFootEl = null;
  let styleEl = null;

  let backendSummary = null;
  let currentHostTheme = 'light';
  let systemTheme;
  let stagedSlotId = null;
  let stagedItemId = null;
  let peekVisible = false;
  let peekPinned = false;
  let peekTimer = null;
  let renewingId = null;
  let syncingId = null;
  let refreshing = false;
  let lastClickRect = null;
  let closeAnim = null;
  let closeTimer = null;
  let consoleCloseAnim = null;
  let consoleCloseBackdropAnim = null;
  let consoleCloseTimer = null;
  let renderedStripSignature = null;
  let stripEntrancePlayed = false;
  const activeGhosts = new Set();
  let abortController = null;
  let cleanups = [];

  // Monitoring Console Modal state
  let consoleOpen = false;
  let consoleView = 'list';
  let consoleDetailId = null;
  let consoleReturnToDetailId = null;
  let consoleEditingId = null;
  let consoleDraft = null;
  let consoleFilterStatus = 'all';
  let consoleSearch = '';
  let consoleError = '';
  let consoleBusy = false;
  let consoleCheckBusy = false;
  let consoleSyncBusy = false;
  let consoleAiSyncBusy = false;
  let consoleExtSyncBusy = false;
  let consoleSyncAllBusy = false;
  let consoleParseBusy = false;
  let consoleParsePreview = null;
  let consoleDefaultProfileBusy = false;
  let consoleSummaryBusy = false;
  let confirmDeleteId = null;
  let confirmDeleteTimer = null;
  let lastSummaryFetchedAt = 0;

  function clearConfirmDelete() {
    if (confirmDeleteTimer) {
      clearTimeout(confirmDeleteTimer);
      confirmDeleteTimer = null;
    }
    confirmDeleteId = null;
  }

  function armConfirmDelete(id) {
    clearConfirmDelete();
    confirmDeleteId = id;
    confirmDeleteTimer = setTimeout(() => {
      confirmDeleteTimer = null;
      confirmDeleteId = null;
      if (active && consoleOpen) renderConsole({ preserveEditor: true });
    }, 3500);
  }

  async function copyToClipboard(text, label = '内容') {
    const str = typeof text === 'string' ? text.trim() : '';
    if (!str) {
      currentCtx?.toast?.(`暂无可复制的${label}`, 'info');
      return false;
    }
    const doc = rootEl?.ownerDocument || consoleBodyEl?.ownerDocument;
    try {
      const clipboard = doc?.defaultView?.navigator?.clipboard ?? globalThis.navigator?.clipboard;
      if (clipboard && typeof clipboard.writeText === 'function') {
        await clipboard.writeText(str);
        currentCtx?.toast?.(`已复制${label}`, 'success');
        return true;
      }
    } catch {
      // Fallback to execCommand below
    }
    if (doc?.body && typeof doc.createElement === 'function') {
      const textarea = doc.createElement('textarea');
      textarea.value = str;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      doc.body.appendChild(textarea);
      try {
        textarea.focus?.({ preventScroll: true });
        textarea.select();
        textarea.setSelectionRange?.(0, str.length);
        const ok = typeof doc.execCommand === 'function' ? doc.execCommand('copy') : false;
        if (ok) {
          currentCtx?.toast?.(`已复制${label}`, 'success');
          return true;
        }
      } catch {
        // Ignore fallback failure
      } finally {
        textarea.remove();
      }
    }
    currentCtx?.toast?.(`复制${label}失败，请手动选中复制`, 'warn');
    return false;
  }

  function clearAllGhosts() {
    for (const ghost of [...activeGhosts]) {
      if (ghost.timer) clearTimeout(ghost.timer);
      if (ghost.anim) {
        ghost.anim.onfinish = null;
        ghost.anim.oncancel = null;
        try {
          ghost.anim.cancel?.();
        } catch {
          /* ignore */
        }
      }
      ghost.el?.remove?.();
      activeGhosts.delete(ghost);
    }
  }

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

  function cancelConsoleClosing() {
    if (consoleCloseTimer) {
      clearTimeout(consoleCloseTimer);
      consoleCloseTimer = null;
    }
    for (const anim of [consoleCloseAnim, consoleCloseBackdropAnim]) {
      if (!anim) continue;
      anim.onfinish = null;
      anim.oncancel = null;
      try {
        anim.cancel?.();
      } catch {
        /* ignore */
      }
    }
    consoleCloseAnim = null;
    consoleCloseBackdropAnim = null;
    if (consoleBackdropEl) consoleBackdropEl.style.pointerEvents = '';
  }

  function getMonitorConfig() {
    return readMonitorConfig(currentCtx?.config);
  }

  function getDisplay() {
    return getMonitorConfig().display;
  }

  function getDefaultRemindDays() {
    if (Array.isArray(backendSummary?.notify?.defaultRemindDays)) {
      return backendSummary.notify.defaultRemindDays;
    }
    return getMonitorConfig().notify.defaultRemindDays;
  }

  function getDefaultTrafficPercents() {
    if (Array.isArray(backendSummary?.subscription?.defaultTrafficRemindPercents)) {
      return backendSummary.subscription.defaultTrafficRemindPercents;
    }
    return getMonitorConfig().subscription.defaultTrafficRemindPercents;
  }

  function getDefaultUserAgent() {
    if (typeof backendSummary?.subscription?.defaultUserAgent === 'string' && backendSummary.subscription.defaultUserAgent) {
      return backendSummary.subscription.defaultUserAgent;
    }
    return getMonitorConfig().subscription.defaultUserAgent;
  }

  function getDefaultAiBalanceThresholds() {
    if (Array.isArray(backendSummary?.ai?.defaultBalanceRemindThresholds)) {
      return backendSummary.ai.defaultBalanceRemindThresholds;
    }
    return getMonitorConfig().ai.defaultBalanceRemindThresholds;
  }

  function getDefaultAiQuotaPercents() {
    if (Array.isArray(backendSummary?.ai?.defaultQuotaRemindPercents)) {
      return backendSummary.ai.defaultQuotaRemindPercents;
    }
    return getMonitorConfig().ai.defaultQuotaRemindPercents;
  }

  function getAiSyncIntervalMinutes() {
    const srvVal = backendSummary?.ai?.syncIntervalMinutes;
    if (typeof srvVal === 'number' && Number.isFinite(srvVal) && srvVal > 0) {
      return srvVal;
    }
    return getMonitorConfig().ai.syncIntervalMinutes || DEFAULT_AI_SYNC_INTERVAL_MINUTES;
  }

  function getNotifyState() {
    const cfgNotify = getMonitorConfig().notify;
    const srv = backendSummary?.notify;
    const enabled = srv ? srv.enabled !== false : cfgNotify.enabled;
    const defaultProfile =
      typeof srv?.defaultProfile === 'string'
        ? srv.defaultProfile
        : typeof srv?.profile === 'string'
          ? srv.profile
          : cfgNotify.profile || '';
    const extNotifyDefaultProfile =
      typeof srv?.extNotifyDefaultProfile === 'string' ? srv.extNotifyDefaultProfile : '';
    const channels = Array.isArray(srv?.channels) ? srv.channels : [];
    const extNotifyAvailable = Boolean(srv?.extNotifyAvailable);
    const extNotifyChannelsReadable = Boolean(srv?.extNotifyChannelsReadable);
    const extNotifyConfigured = Boolean(srv?.extNotifyConfigured) || channels.length > 0;
    return {
      hasSummary: Boolean(srv),
      enabled,
      defaultProfile,
      extNotifyDefaultProfile,
      channels,
      extNotifyAvailable,
      extNotifyChannelsReadable,
      extNotifyConfigured,
      lastCheckAt: srv?.lastCheckAt || null,
    };
  }

  function describeItemChannels(item, notifyState) {
    const knownIds = new Set(notifyState.channels.map(ch => ch.id));
    const canValidate = notifyState.extNotifyChannelsReadable || notifyState.channels.length > 0;
    const effectiveDefault = notifyState.defaultProfile || notifyState.extNotifyDefaultProfile || '';
    const selected = Array.isArray(item?.notifyProfiles) ? item.notifyProfiles : [];

    if (selected.length === 0) {
      const missing = Boolean(canValidate && effectiveDefault && !knownIds.has(effectiveDefault));
      const text = effectiveDefault
        ? missing
          ? `默认（${effectiveDefault} · 未找到）`
          : `默认（${effectiveDefault}）`
        : '默认渠道';
      return { text, missing };
    }

    let missing = false;
    const labels = selected.map(name => {
      if (canValidate && !knownIds.has(name)) {
        missing = true;
        return `${name}（未找到）`;
      }
      return name;
    });
    return { text: labels.join('、'), missing };
  }

  function getAiProvidersMap() {
    const merged = {
      deepseek: { ...AI_PROVIDERS.deepseek, builtin: true },
      'opencode-go': { ...AI_PROVIDERS['opencode-go'], builtin: true },
    };
    const dynamicList = backendSummary?.ai?.providers;
    if (Array.isArray(dynamicList)) {
      for (const spec of dynamicList) {
        if (!isObject(spec) || typeof spec.id !== 'string' || !spec.id.trim()) continue;
        merged[spec.id.trim()] = spec;
      }
    }
    return merged;
  }

  function getAiProviderSpecClient(providerId) {
    if (typeof providerId !== 'string' || !providerId.trim()) return null;
    const map = getAiProvidersMap();
    return Object.hasOwn(map, providerId.trim()) ? map[providerId.trim()] : null;
  }

  function getEvaluated() {
    if (backendSummary && Array.isArray(backendSummary.items)) {
      return backendSummary;
    }
    const cfg = getMonitorConfig();
    return evaluateClientState(cfg, Date.now(), readLegacyItems(currentCtx?.config));
  }

  function emptyDraft(item = null) {
    if (item) {
      const rawKind = typeof item.kind === 'string' && item.kind.trim() ? item.kind.trim() : 'manual';
      const kind = item.external
        ? rawKind
        : rawKind === 'subscription' || rawKind === 'ai'
          ? rawKind
          : 'manual';
      const subUrl = typeof item.subscriptionUrl === 'string' ? item.subscriptionUrl : '';
      const aiKey = typeof item.aiApiKey === 'string' ? item.aiApiKey : '';
      return {
        id: item.id,
        kind,
        kindLabel: item.kindLabel || '',
        isCustomKind: Boolean(item.isCustomKind),
        external: item.external || null,
        statusText: item.statusText || '',
        aiProviderLabel: item.aiProviderLabel || '',
        name: item.name || '',
        expireDate: item.expireDate || '',
        cycle: item.cycle || (kind === 'ai' ? 'none' : 'monthly'),
        price: item.price || '',
        remindDays: typeof item.remindDaysRaw === 'string' ? item.remindDaysRaw : '',
        trafficRemindPercents:
          typeof item.trafficRemindPercentsRaw === 'string' ? item.trafficRemindPercentsRaw : '',
        subscriptionUrl: subUrl,
        hasSubscriptionUrl: Boolean(subUrl || item.hasSubscriptionUrl),
        subscriptionUrlLoaded: Boolean(subUrl),
        subscriptionUrlMasked: item.subscriptionUrlMasked || '',
        subscriptionUserAgent: item.subscriptionUserAgent || '',
        parsedSubscription: null,
        aiProvider:
          typeof item.aiProvider === 'string' && item.aiProvider.trim()
            ? item.aiProvider.trim()
            : 'deepseek',
        aiApiKey: aiKey,
        hasAiApiKey: Boolean(aiKey || item.hasAiApiKey),
        aiApiKeyLoaded: Boolean(aiKey),
        aiApiKeyMasked: item.aiApiKeyMasked || '',
        aiBalanceRemindThresholds:
          typeof item.aiBalanceRemindThresholdsRaw === 'string' ? item.aiBalanceRemindThresholdsRaw : '',
        aiQuotaRemindPercents:
          typeof item.aiQuotaRemindPercentsRaw === 'string' ? item.aiQuotaRemindPercentsRaw : '',
        aiQuotaAlertWindows:
          item.usesDefaultAiQuotaAlertWindows === false && Array.isArray(item.aiQuotaAlertWindows)
            ? [...item.aiQuotaAlertWindows]
            : [],
        aiWindows: item.ai?.windows || null,
        parsedAi: null,
        notifyProfiles: Array.isArray(item.notifyProfiles) ? [...item.notifyProfiles] : [],
        renewUrl: item.renewUrl || '',
        note: item.note || '',
        enabled: item.enabled !== false,
      };
    }
    return {
      id: '',
      kind: 'manual',
      name: '',
      expireDate: '',
      cycle: 'monthly',
      price: '',
      remindDays: '',
      trafficRemindPercents: '',
      subscriptionUrl: '',
      hasSubscriptionUrl: false,
      subscriptionUrlLoaded: false,
      subscriptionUrlMasked: '',
      subscriptionUserAgent: '',
      parsedSubscription: null,
      aiProvider: 'deepseek',
      aiApiKey: '',
      hasAiApiKey: false,
      aiApiKeyLoaded: false,
      aiApiKeyMasked: '',
      aiBalanceRemindThresholds: '',
      aiQuotaRemindPercents: '',
      aiQuotaAlertWindows: [],
      aiWindows: null,
      parsedAi: null,
      notifyProfiles: [],
      renewUrl: '',
      note: '',
      enabled: true,
    };
  }

  function clearPeekTimer() {
    if (peekTimer) {
      clearTimeout(peekTimer);
      peekTimer = null;
    }
  }

  function hidePeek() {
    clearPeekTimer();
    if (peekVisible || peekPinned) {
      peekVisible = false;
      peekPinned = false;
      syncVisibilityAttributes();
    }
  }

  function schedulePeekHide() {
    if (peekPinned) return;
    clearPeekTimer();
    peekTimer = setTimeout(() => {
      peekTimer = null;
      if (peekPinned) return;
      peekVisible = false;
      syncVisibilityAttributes();
    }, 280);
  }

  function showPeek({ pin = false } = {}) {
    clearPeekTimer();
    const changed = !peekVisible || (pin && !peekPinned);
    if (pin) peekPinned = true;
    peekVisible = true;
    if (changed) {
      syncVisibilityAttributes();
    }
  }

  const NARROW_AUTO_HIDE_PX = 1380;
  function isNarrowViewport() {
    const w = rootEl?.ownerDocument?.defaultView?.innerWidth;
    return typeof w === 'number' && w > 0 && w < NARROW_AUTO_HIDE_PX;
  }
  function isEffectiveAutoHide(display) {
    return Boolean(display.autoHide) || isNarrowViewport();
  }

  function syncVisibilityAttributes() {
    if (!rootEl) return;
    const display = getDisplay();
    const narrow = isNarrowViewport();
    const stripVisible = display.enabled;
    const launcherAutoHide = narrow;
    const stripAutoHide = display.autoHide || narrow;
    const hasCollapsible = launcherAutoHide || (stripVisible && stripAutoHide);
    if (!hasCollapsible && (peekVisible || peekPinned)) {
      clearPeekTimer();
      peekVisible = false;
      peekPinned = false;
    }
    const stageOpen = stagedSlotId !== null && stripVisible && !consoleOpen;
    const collapsed = hasCollapsible && !peekVisible && !stageOpen;
    const stripCollapsed = stripVisible && stripAutoHide && collapsed;
    const launcherCollapsed = launcherAutoHide && collapsed;

    rootEl.dataset.dock = display.dockSide;
    rootEl.dataset.surface = resolveSurfaceTheme(display.cardTheme, currentHostTheme, systemTheme.matches);
    consoleBackdropEl.dataset.surface = resolveSurfaceTheme(display.consoleTheme, currentHostTheme, systemTheme.matches);
    rootEl.dataset.narrow = narrow ? 'true' : 'false';
    rootEl.dataset.collapsed = stripCollapsed ? 'true' : 'false';
    rootEl.dataset.launcherCollapsed = launcherCollapsed ? 'true' : 'false';
    rootEl.dataset.console = consoleOpen ? 'open' : 'closed';
    if (stripEl) stripEl.hidden = !stripVisible;
    if (sensorEl) sensorEl.hidden = !hasCollapsible;
    if (grabberEl) {
      grabberEl.setAttribute('aria-expanded', String(!collapsed));
      grabberEl.setAttribute(
        'aria-label',
        narrow
          ? stripVisible
            ? '呼出监控台与到期监控卡片'
            : '呼出监控台'
          : '呼出到期监控卡片',
      );
    }
    if (stageWrapEl) stageWrapEl.hidden = !stageOpen;
    if (consoleBackdropEl) consoleBackdropEl.hidden = !consoleOpen;
    if (launcherEl) {
      launcherEl.classList.toggle('is-open', consoleOpen);
      launcherEl.setAttribute('aria-expanded', String(consoleOpen));
    }
    scheduleWorkAreaReport();
  }

  function scheduleWorkAreaReport() {
    if (!currentCtx || !rootEl) return;
    const win = rootEl.ownerDocument?.defaultView;
    const raf = win?.requestAnimationFrame ?? (fn => setTimeout(fn, 0));
    raf(() => {
      if (!active || !currentCtx || !rootEl) return;
      if (consoleBackdropEl && !consoleBackdropEl.hidden && consoleDialogEl) {
        const r = consoleDialogEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          currentCtx.reportWorkArea({ x: r.left, y: r.top, width: r.width, height: r.height });
          return;
        }
      }
      if (stageWrapEl && !stageWrapEl.hidden && stageCardEl) {
        const r = stageCardEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          currentCtx.reportWorkArea({ x: r.left, y: r.top, width: r.width, height: r.height });
          return;
        }
      }
      if (stripEl && !stripEl.hidden && rootEl.dataset.collapsed !== 'true' && dockEl) {
        const r = dockEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          currentCtx.reportWorkArea({ x: r.left, y: r.top, width: r.width, height: r.height });
          return;
        }
      }
      if (launcherEl && rootEl.dataset.launcherCollapsed !== 'true') {
        const r = launcherEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          currentCtx.reportWorkArea({ x: r.left, y: r.top, width: r.width, height: r.height });
          return;
        }
      }
      if (grabberEl && sensorEl && !sensorEl.hidden) {
        const r = grabberEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          currentCtx.reportWorkArea({ x: r.left, y: r.top, width: r.width, height: r.height });
          return;
        }
      }
      currentCtx.reportWorkArea(null);
    });
  }

  function getSlotRect(slotId) {
    if (!stripEl || !slotId) return null;
    for (const child of stripEl.children || []) {
      if (child?.dataset?.slotId === slotId && typeof child.getBoundingClientRect === 'function') {
        const rect = child.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) return rect;
      }
    }
    return null;
  }

  function animateStageEntrance(sourceRect) {
    if (!stageCardEl || prefersReducedMotion(rootEl?.ownerDocument)) return;
    if (typeof stageCardEl.animate !== 'function') return;
    const targetRect = stageCardEl.getBoundingClientRect();
    if (!targetRect.width || !targetRect.height) return;

    const isRight = getDisplay().dockSide === 'right';
    const dockSign = isRight ? 1 : -1;
    let dx = dockSign * 96;
    let dy = 0;
    let sx = 0.72;
    let sy = 0.72;
    const tilt = isRight ? -20 : 20;

    if (sourceRect && sourceRect.width > 0 && sourceRect.height > 0) {
      dx = sourceRect.left + sourceRect.width / 2 - (targetRect.left + targetRect.width / 2);
      dy = sourceRect.top + sourceRect.height / 2 - (targetRect.top + targetRect.height / 2);
      sx = clamp(sourceRect.width / targetRect.width, 0.24, 0.95);
      sy = clamp(sourceRect.height / targetRect.height, 0.14, 0.95);
    }

    stageCardEl.animate(
      [
        {
          opacity: 0.2,
          transform: `perspective(1000px) translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy}) rotateY(${tilt}deg)`,
        },
        {
          opacity: 1,
          transform: 'perspective(1000px) translate3d(0, 0, 0) scale(1, 1) rotateY(0deg)',
        },
      ],
      {
        duration: 440,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    );
  }

  function animateStageContentShift() {
    if (!stageCardEl || prefersReducedMotion(rootEl?.ownerDocument)) return;
    if (typeof stageCardEl.animate !== 'function') return;
    stageCardEl.animate(
      [
        { opacity: 0.78, transform: 'translate3d(0, 6px, 0) scale(0.985)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
      ],
      {
        duration: 200,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    );
  }

  function spawnStageExitGhost(fromSlotId) {
    if (!stageCardEl || !rootEl || !fromSlotId || prefersReducedMotion(rootEl?.ownerDocument)) return;
    if (typeof stageCardEl.animate !== 'function' || typeof stageCardEl.cloneNode !== 'function') return;
    const cardRect = stageCardEl.getBoundingClientRect();
    if (!cardRect.width || !cardRect.height) return;

    const ghostEl = stageCardEl.cloneNode(true);
    ghostEl.className = 'sm-stage-card sm-stage-ghost';
    ghostEl.style.left = `${cardRect.left}px`;
    ghostEl.style.top = `${cardRect.top}px`;
    ghostEl.style.width = `${cardRect.width}px`;
    ghostEl.style.height = `${cardRect.height}px`;
    ghostEl.style.transformOrigin = 'center center';
    rootEl.append(ghostEl);
    const srcBody = stageCardEl.querySelector?.('.sm-stage-body');
    const ghostBody = ghostEl.querySelector?.('.sm-stage-body');
    if (srcBody && ghostBody) ghostBody.scrollTop = srcBody.scrollTop;

    const isRight = getDisplay().dockSide === 'right';
    const dockSign = isRight ? 1 : -1;
    const targetRect = getSlotRect(fromSlotId) || lastClickRect;
    let dx = dockSign * 96;
    let dy = 8;
    let sx = 0.28;
    let sy = 0.18;
    const tilt = isRight ? -18 : 18;

    if (targetRect && targetRect.width > 0 && targetRect.height > 0) {
      dx = targetRect.left + targetRect.width / 2 - (cardRect.left + cardRect.width / 2);
      dy = targetRect.top + targetRect.height / 2 - (cardRect.top + cardRect.height / 2);
      sx = clamp(targetRect.width / cardRect.width, 0.22, 0.85);
      sy = clamp(targetRect.height / cardRect.height, 0.12, 0.85);
    }

    const record = { el: ghostEl, anim: null, timer: null };
    activeGhosts.add(record);
    const cleanupGhost = () => {
      if (!activeGhosts.has(record)) return;
      activeGhosts.delete(record);
      if (record.timer) clearTimeout(record.timer);
      if (record.anim) {
        record.anim.onfinish = null;
        record.anim.oncancel = null;
        try {
          record.anim.cancel?.();
        } catch {
          /* ignore */
        }
      }
      ghostEl.remove();
    };

    const anim = ghostEl.animate(
      [
        { opacity: 1, transform: 'perspective(1000px) translate3d(0, 0, 0) scale(1, 1) rotateY(0deg)' },
        { opacity: 0, transform: `perspective(1000px) translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy}) rotateY(${tilt}deg)` },
      ],
      {
        duration: 340,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      },
    );
    record.anim = anim;
    anim.onfinish = cleanupGhost;
    anim.oncancel = cleanupGhost;
    record.timer = setTimeout(cleanupGhost, 380);
  }

  function closeStage({ immediate = false } = {}) {
    if (stagedSlotId === null) return;
    if (immediate || !stageCardEl || prefersReducedMotion(rootEl?.ownerDocument) || typeof stageCardEl.animate !== 'function') {
      cancelClosing();
      clearPeekTimer();
      peekPinned = false;
      peekVisible = false;
      stagedSlotId = null;
      stagedItemId = null;
      lastClickRect = null;
      render();
      return;
    }
    if (closeAnim || closeTimer) return;
    const finishClose = () => {
      cancelClosing();
      if (!active) return;
      clearPeekTimer();
      peekPinned = false;
      peekVisible = false;
      stagedSlotId = null;
      stagedItemId = null;
      lastClickRect = null;
      render();
    };

    stageCardEl.style.pointerEvents = 'none';
    const isRight = getDisplay().dockSide === 'right';
    const dockSign = isRight ? 1 : -1;
    const cardRect = stageCardEl.getBoundingClientRect();
    const targetRect = getSlotRect(stagedSlotId) || lastClickRect;

    let dx = dockSign * 72;
    let dy = 6;
    let sx = 0.82;
    let sy = 0.82;
    const tilt = isRight ? -18 : 18;

    if (
      cardRect &&
      cardRect.width > 0 &&
      cardRect.height > 0 &&
      targetRect &&
      targetRect.width > 0 &&
      targetRect.height > 0
    ) {
      dx = targetRect.left + targetRect.width / 2 - (cardRect.left + cardRect.width / 2);
      dy = targetRect.top + targetRect.height / 2 - (cardRect.top + cardRect.height / 2);
      sx = clamp(targetRect.width / cardRect.width, 0.24, 0.85);
      sy = clamp(targetRect.height / cardRect.height, 0.14, 0.85);
    }

    const anim = stageCardEl.animate(
      [
        { opacity: 1, transform: 'perspective(1000px) translate3d(0, 0, 0) scale(1, 1) rotateY(0deg)' },
        { opacity: 0, transform: `perspective(1000px) translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy}) rotateY(${tilt}deg)` },
      ],
      { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    closeAnim = anim;
    anim.onfinish = finishClose;
    anim.oncancel = finishClose;
    closeTimer = setTimeout(finishClose, 340);
  }

  function resetConsoleScroll() {
    if (!consoleBodyEl) return;
    consoleBodyEl.scrollTop = 0;
    consoleBodyEl.scrollLeft = 0;
  }

  function exitEditorView({ savedItemId = null } = {}) {
    clearConfirmDelete();
    const targetDetailId = consoleReturnToDetailId ? savedItemId || consoleReturnToDetailId : null;
    consoleEditingId = null;
    consoleDraft = null;
    consoleError = '';
    consoleParsePreview = null;
    consoleReturnToDetailId = null;
    if (targetDetailId) {
      consoleView = 'detail';
      consoleDetailId = targetDetailId;
    } else {
      consoleView = 'list';
      consoleDetailId = null;
    }
  }

  function openConsole({ view = 'list', item = null, returnToDetailId = null } = {}) {
    const wasHidden = !consoleOpen;
    cancelConsoleClosing();
    clearPeekTimer();
    peekPinned = false;
    peekVisible = false;
    if (stagedSlotId !== null) {
      closeStage({ immediate: true });
    }
    clearConfirmDelete();
    consoleError = '';
    consoleParsePreview = null;
    consoleOpen = true;
    if (view === 'editor') {
      consoleView = 'editor';
      consoleEditingId = item?.id || null;
      consoleDraft = emptyDraft(item);
      consoleReturnToDetailId = returnToDetailId || null;
      consoleDetailId = null;
    } else if (view === 'detail' && item?.id) {
      consoleView = 'detail';
      consoleDetailId = item.id;
      consoleReturnToDetailId = null;
      consoleEditingId = null;
      consoleDraft = null;
    } else {
      consoleView = 'list';
      consoleDetailId = null;
      consoleReturnToDetailId = null;
      consoleEditingId = null;
      consoleDraft = null;
    }
    if (consoleBodyEl) delete consoleBodyEl.dataset.view;
    render();
    resetConsoleScroll();
    if (
      wasHidden &&
      consoleBackdropEl &&
      consoleDialogEl &&
      !prefersReducedMotion(rootEl?.ownerDocument) &&
      typeof consoleBackdropEl.animate === 'function' &&
      typeof consoleDialogEl.animate === 'function'
    ) {
      const dockSign = getDisplay().dockSide === 'right' ? 1 : -1;
      consoleBackdropEl.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 220,
        easing: 'ease-out',
      });
      consoleDialogEl.animate(
        [
          { opacity: 0, transform: `translate3d(${dockSign * 18}px, 12px, 0) scale(0.95)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        ],
        {
          duration: 280,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        },
      );
    }
    void fetchSummary({ silent: true });
  }

  function closeConsole() {
    if (!consoleOpen) return;
    const finishConsoleClose = () => {
      cancelConsoleClosing();
      if (!active) return;
      clearConfirmDelete();
      consoleOpen = false;
      consoleView = 'list';
      consoleDetailId = null;
      consoleReturnToDetailId = null;
      consoleEditingId = null;
      consoleDraft = null;
      consoleError = '';
      consoleParsePreview = null;
      resetConsoleScroll();
      if (consoleBodyEl) delete consoleBodyEl.dataset.view;
      render();
    };

    if (
      !consoleBackdropEl ||
      !consoleDialogEl ||
      prefersReducedMotion(rootEl?.ownerDocument) ||
      typeof consoleBackdropEl.animate !== 'function' ||
      typeof consoleDialogEl.animate !== 'function'
    ) {
      finishConsoleClose();
      return;
    }
    if (consoleCloseAnim || consoleCloseTimer) return;

    consoleBackdropEl.style.pointerEvents = 'none';
    const dockSign = getDisplay().dockSide === 'right' ? 1 : -1;
    consoleCloseBackdropAnim = consoleBackdropEl.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 170,
      easing: 'ease-in',
      fill: 'forwards',
    });
    const dialogAnim = consoleDialogEl.animate(
      [
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        { opacity: 0, transform: `translate3d(${dockSign * 12}px, 8px, 0) scale(0.96)` },
      ],
      {
        duration: 170,
        easing: 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'forwards',
      },
    );
    consoleCloseAnim = dialogAnim;
    dialogAnim.onfinish = finishConsoleClose;
    dialogAnim.oncancel = finishConsoleClose;
    consoleCloseTimer = setTimeout(finishConsoleClose, 210);
  }

  function selectSlot(slot, thumbEl) {
    const wasClosing = Boolean(closeAnim || closeTimer);
    cancelClosing();
    if (!wasClosing && stagedSlotId === slot.id) {
      closeStage();
      return;
    }
    if (!wasClosing && stagedSlotId !== null && stagedSlotId !== slot.id) {
      spawnStageExitGhost(stagedSlotId);
    }
    const sourceRect = thumbEl?.getBoundingClientRect?.() ?? getSlotRect(slot.id);
    lastClickRect = sourceRect;
    stagedSlotId = slot.id;
    stagedItemId = slot.lead.id;
    render();
    animateStageEntrance(sourceRect);
  }

  function applySummaryResponse(data) {
    if (data && data.ok && Array.isArray(data.items)) {
      backendSummary = data;
      lastSummaryFetchedAt = Date.now();
      return true;
    }
    return false;
  }

  async function fetchSummary({ silent = true } = {}) {
    if (!currentCtx?.backend?.request || refreshing) return;
    refreshing = true;
    renderStageOnlyIfOpen();
    if (consoleOpen) renderConsole({ preserveEditor: true });
    try {
      const response = await currentCtx.backend.request(
        'summary',
        abortController ? { signal: abortController.signal } : undefined,
      );
      if (!active) return;
      if (response.ok) {
        const data = await response.json();
        if (!active) return;
        if (applySummaryResponse(data)) {
          render();
        }
      } else if (!silent) {
        currentCtx.toast?.(`刷新状态失败（HTTP ${response.status}）`, 'warn');
      }
    } catch {
      if (!silent && active) {
        currentCtx.toast?.('无法连接监控后端服务', 'warn');
      }
    } finally {
      refreshing = false;
      if (active) {
        renderStageOnlyIfOpen();
        if (consoleOpen) renderConsole({ preserveEditor: true });
      }
    }
  }

  async function renewItem(item) {
    if (!currentCtx?.backend?.request || renewingId) return;
    renewingId = item.id;
    renderStageOnlyIfOpen();
    if (consoleOpen) renderConsole({ preserveEditor: true });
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
        currentCtx.toast?.(data?.error || `顺延失败（HTTP ${response.status}）`, 'error');
        return;
      }
      if (data.summary && Array.isArray(data.summary.items)) {
        backendSummary = {
          ...(backendSummary || {}),
          ...data.summary,
        };
      }
      currentCtx.toast?.(data.message || `已顺延至 ${data.expireDate}`, 'success');
      render();
      void fetchSummary({ silent: true });
    } catch (error) {
      if (active) {
        currentCtx.toast?.(error instanceof Error ? error.message : '续费顺延失败', 'error');
      }
    } finally {
      renewingId = null;
      if (active) {
        renderStageOnlyIfOpen();
        if (consoleOpen) renderConsole({ preserveEditor: true });
      }
    }
  }

  async function saveItemDraft(draft) {
    if (consoleBusy) return;
    const validated = validateItemDraft(draft, getAiProvidersMap());
    if (!validated.ok) {
      consoleError = validated.error;
      renderConsole({ preserveEditor: false });
      return;
    }
    if (!currentCtx?.backend?.request) {
      consoleError = '当前环境未连接监控后端服务，无法保存。';
      renderConsole({ preserveEditor: false });
      return;
    }

    consoleBusy = true;
    consoleError = '';
    renderConsole({ preserveEditor: true });
    try {
      const response = await currentCtx.backend.request('items/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(validated.payload),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        consoleError = data?.error || `保存失败（HTTP ${response.status}）`;
        consoleBusy = false;
        renderConsole({ preserveEditor: false });
        return;
      }
      if (data.summary) applySummaryResponse(data.summary);
      const savedId = data.item?.id || validated.payload?.id || consoleEditingId || null;
      consoleBusy = false;
      exitEditorView({ savedItemId: savedId });
      currentCtx.toast?.(data.message || '监控项已保存', 'success');
      render();
    } catch (error) {
      if (!active) return;
      consoleBusy = false;
      consoleError = error instanceof Error ? error.message : '保存监控项失败';
      renderConsole({ preserveEditor: false });
    }
  }

  async function deleteItemById(id) {
    if (consoleBusy || !id) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    consoleBusy = true;
    consoleError = '';
    renderConsole({ preserveEditor: true });
    try {
      const response = await currentCtx.backend.request('items/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id }),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        const errMsg = data?.error || `删除失败（HTTP ${response.status}）`;
        if (consoleView === 'editor') consoleError = errMsg;
        currentCtx.toast?.(errMsg, 'error');
        consoleBusy = false;
        renderConsole({ preserveEditor: false });
        return;
      }
      if (data.summary) applySummaryResponse(data.summary);
      if (stagedItemId === id) {
        stagedItemId = null;
        stagedSlotId = null;
      }
      consoleBusy = false;
      consoleView = 'list';
      consoleDetailId = null;
      consoleReturnToDetailId = null;
      consoleEditingId = null;
      consoleDraft = null;
      consoleError = '';
      consoleParsePreview = null;
      clearConfirmDelete();
      currentCtx.toast?.(data.message || '监控项已删除', 'success');
      render();
    } catch (error) {
      if (!active) return;
      consoleBusy = false;
      const errMsg = error instanceof Error ? error.message : '删除监控项失败';
      if (consoleView === 'editor') consoleError = errMsg;
      currentCtx.toast?.(errMsg, 'error');
      renderConsole({ preserveEditor: false });
    }
  }

  async function toggleItemEnabled(item) {
    if (consoleBusy || !item?.id) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    consoleBusy = true;
    renderConsole({ preserveEditor: true });
    try {
      const response = await currentCtx.backend.request('items/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: item.id, enabled: !item.enabled }),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        currentCtx.toast?.(data?.error || `切换状态失败（HTTP ${response.status}）`, 'error');
        consoleBusy = false;
        renderConsole({ preserveEditor: true });
        return;
      }
      if (data.summary) applySummaryResponse(data.summary);
      consoleBusy = false;
      currentCtx.toast?.(data.message || '状态已更新', 'success');
      render();
    } catch (error) {
      if (!active) return;
      consoleBusy = false;
      currentCtx.toast?.(error instanceof Error ? error.message : '切换状态失败', 'error');
      renderConsole({ preserveEditor: true });
    }
  }

  async function syncSubscription(id = '') {
    if (id ? syncingId || consoleSyncBusy : consoleSyncBusy) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    if (id) syncingId = id;
    else consoleSyncBusy = true;
    renderStageOnlyIfOpen();
    if (consoleOpen) renderConsole({ preserveEditor: true });

    try {
      const response = await currentCtx.backend.request('subscriptions/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(id ? { id } : {}),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (data?.summary) applySummaryResponse(data.summary);
      const tone = data?.tone || (response.ok && data?.ok ? 'success' : 'error');
      const message =
        data?.message || data?.error || (response.ok ? '订阅同步完成' : `订阅同步失败（HTTP ${response.status}）`);
      currentCtx.toast?.(message, tone);
      render();
    } catch (error) {
      if (active) {
        currentCtx.toast?.(error instanceof Error ? error.message : '订阅同步失败', 'error');
      }
    } finally {
      if (id) syncingId = null;
      else consoleSyncBusy = false;
      if (active) {
        renderStageOnlyIfOpen();
        if (consoleOpen) renderConsole({ preserveEditor: true });
      }
    }
  }

  async function parseSubscriptionDraft(draft) {
    if (consoleParseBusy || !draft) return;
    const rawUrl = typeof draft.subscriptionUrl === 'string' ? draft.subscriptionUrl.trim() : '';
    if (rawUrl && !safeHttpUrl(rawUrl)) {
      consoleParsePreview = { tone: 'warn', lines: ['订阅链接仅支持 http:// 或 https:// 开头的有效地址。'] };
      renderConsole({ preserveEditor: false });
      return;
    }
    if (!rawUrl && !(draft.id && draft.hasSubscriptionUrl && !draft.subscriptionUrlLoaded)) {
      consoleParsePreview = { tone: 'warn', lines: ['请先粘贴订阅链接，再点击读取。'] };
      renderConsole({ preserveEditor: false });
      return;
    }
    if (!currentCtx?.backend?.request) {
      consoleParsePreview = { tone: 'warn', lines: ['当前环境未连接监控后端服务。'] };
      renderConsole({ preserveEditor: false });
      return;
    }

    consoleParseBusy = true;
    consoleParsePreview = null;
    consoleError = '';
    renderConsole({ preserveEditor: false });

    try {
      const response = await currentCtx.backend.request('subscriptions/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          ...(rawUrl ? { url: rawUrl } : { itemId: draft.id }),
          ...(draft.subscriptionUserAgent ? { userAgent: draft.subscriptionUserAgent } : {}),
        }),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok || !data?.parsed) {
        const err = data?.error || `读取订阅失败（HTTP ${response.status}）`;
        consoleParsePreview = { tone: 'warn', lines: [err] };
        if (data?.partial) {
          if (!draft.name.trim() && data.partial.profileTitle) {
            draft.name = data.partial.profileTitle;
          }
          if (!draft.renewUrl.trim() && data.partial.profileWebPageUrl) {
            draft.renewUrl = data.partial.profileWebPageUrl;
          }
        }
        return;
      }

      const parsed = data.parsed;
      draft.parsedSubscription = parsed;
      if (!draft.name.trim() && parsed.profileTitle) {
        draft.name = parsed.profileTitle;
      }
      if (parsed.expireDate) {
        draft.expireDate = parsed.expireDate;
      } else if (parsed.neverExpires) {
        draft.expireDate = '';
      }
      if (!draft.renewUrl.trim() && parsed.profileWebPageUrl) {
        draft.renewUrl = parsed.profileWebPageUrl;
      }

      const lines = [];
      lines.push(data.message || '订阅解析成功');
      if (parsed.expireDate) lines.push(`到期日期：${parsed.expireDate}`);
      else if (parsed.neverExpires) lines.push('到期日期：长期有效（不限时）');
      if (parsed.trafficText) lines.push(`流量信息：${parsed.trafficText}`);
      if (parsed.profileTitle) lines.push(`订阅名称：${parsed.profileTitle}`);
      if (parsed.profileWebPageUrl) lines.push(`官网链接：${parsed.profileWebPageUrl}`);
      consoleParsePreview = { tone: 'ok', lines };
      currentCtx.toast?.(data.message || '订阅信息读取成功', 'success');
    } catch (error) {
      if (active) {
        consoleParsePreview = {
          tone: 'warn',
          lines: [error instanceof Error ? error.message : '读取订阅失败'],
        };
      }
    } finally {
      consoleParseBusy = false;
      if (active && consoleOpen) {
        renderConsole({ preserveEditor: false });
      }
    }
  }

  async function syncAi(id = '') {
    if (id ? syncingId || consoleAiSyncBusy : consoleAiSyncBusy) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    if (id) syncingId = id;
    else consoleAiSyncBusy = true;
    renderStageOnlyIfOpen();
    if (consoleOpen) renderConsole({ preserveEditor: true });

    try {
      const response = await currentCtx.backend.request('ai/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(id ? { id } : {}),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (data?.summary) applySummaryResponse(data.summary);
      const tone = data?.tone || (response.ok && data?.ok ? 'success' : 'error');
      const message =
        data?.message || data?.error || (response.ok ? 'AI 监控同步完成' : `AI 同步失败（HTTP ${response.status}）`);
      currentCtx.toast?.(message, tone);
      render();
    } catch (error) {
      if (active) {
        currentCtx.toast?.(error instanceof Error ? error.message : 'AI 监控同步失败', 'error');
      }
    } finally {
      if (id) syncingId = null;
      else consoleAiSyncBusy = false;
      if (active) {
        renderStageOnlyIfOpen();
        if (consoleOpen) renderConsole({ preserveEditor: true });
      }
    }
  }

  async function syncExternal(id = '') {
    if (id ? syncingId || consoleExtSyncBusy : consoleExtSyncBusy) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    if (id) syncingId = id;
    else consoleExtSyncBusy = true;
    renderStageOnlyIfOpen();
    if (consoleOpen) renderConsole({ preserveEditor: true });

    try {
      const response = await currentCtx.backend.request('external/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(id ? { id } : {}),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (data?.summary) applySummaryResponse(data.summary);
      const tone = data?.tone || (response.ok && data?.ok ? 'success' : 'error');
      const message =
        data?.message || data?.error || (response.ok ? '外部监控同步完成' : `同步失败（HTTP ${response.status}）`);
      currentCtx.toast?.(message, tone);
      render();
    } catch (error) {
      if (active) {
        currentCtx.toast?.(error instanceof Error ? error.message : '外部监控同步失败', 'error');
      }
    } finally {
      if (id) syncingId = null;
      else consoleExtSyncBusy = false;
      if (active) {
        renderStageOnlyIfOpen();
        if (consoleOpen) renderConsole({ preserveEditor: true });
      }
    }
  }

  async function syncAllSources() {
    if (consoleSyncAllBusy || consoleSyncBusy || consoleAiSyncBusy || consoleExtSyncBusy || syncingId) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    const evaluated = getEvaluated();
    const routes = [];
    if (evaluated.counts.subscriptions > 0) routes.push({ route: 'subscriptions/sync', label: '订阅' });
    if (evaluated.counts.ai > 0) routes.push({ route: 'ai/sync', label: 'AI' });
    if (
      Array.isArray(backendSummary?.externalSources) &&
      backendSummary.externalSources.some(src => src.canSync)
    ) {
      routes.push({ route: 'external/sync', label: '外部监控' });
    }
    if (routes.length === 0) return;

    consoleSyncAllBusy = true;
    renderStageOnlyIfOpen();
    if (consoleOpen) renderConsole({ preserveEditor: true });

    const messages = [];
    let hasError = false;
    let hasWarn = false;
    try {
      for (const entry of routes) {
        if (!active) return;
        try {
          const response = await currentCtx.backend.request(entry.route, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({}),
            ...(abortController ? { signal: abortController.signal } : {}),
          });
          if (!active) return;
          const data = await response.json().catch(() => null);
          if (data?.summary) applySummaryResponse(data.summary);
          const ok = Boolean(response.ok && data?.ok);
          if (!ok) hasError = true;
          else if (data?.tone === 'warn') hasWarn = true;
          messages.push(data?.message || data?.error || `${entry.label}${ok ? '同步完成' : '同步失败'}`);
        } catch (error) {
          hasError = true;
          messages.push(
            `${entry.label}同步失败${error instanceof Error && error.message ? `：${error.message}` : ''}`,
          );
        }
      }
      if (!active) return;
      const tone = hasError ? 'error' : hasWarn ? 'warn' : 'success';
      currentCtx.toast?.(messages.join('；'), tone);
      render();
    } finally {
      consoleSyncAllBusy = false;
      if (active) {
        renderStageOnlyIfOpen();
        if (consoleOpen) renderConsole({ preserveEditor: true });
      }
    }
  }

  async function parseAiDraft(draft) {
    if (consoleParseBusy || !draft) return;
    const provider = typeof draft.aiProvider === 'string' ? draft.aiProvider.trim() : '';
    const spec = getAiProviderSpecClient(provider);
    if (!spec) {
      consoleParsePreview = { tone: 'warn', lines: ['请选择有效的 AI 平台。'] };
      renderConsole({ preserveEditor: false });
      return;
    }
    const rawKey = typeof draft.aiApiKey === 'string' ? draft.aiApiKey.trim() : '';
    if (!rawKey && !(draft.id && draft.hasAiApiKey && !draft.aiApiKeyLoaded)) {
      consoleParsePreview = { tone: 'warn', lines: [`请先输入 ${spec.label} API Key，再点击读取。`] };
      renderConsole({ preserveEditor: false });
      return;
    }
    if (!currentCtx?.backend?.request) {
      consoleParsePreview = { tone: 'warn', lines: ['当前环境未连接监控后端服务。'] };
      renderConsole({ preserveEditor: false });
      return;
    }

    consoleParseBusy = true;
    consoleParsePreview = null;
    consoleError = '';
    renderConsole({ preserveEditor: false });

    try {
      const response = await currentCtx.backend.request('ai/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          provider: spec.id,
          ...(rawKey ? { apiKey: rawKey } : { itemId: draft.id }),
        }),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok || !data?.parsed) {
        const err = data?.error || `读取 ${spec.label} 状态失败（HTTP ${response.status}）`;
        consoleParsePreview = { tone: 'warn', lines: [err] };
        return;
      }

      const parsed = data.parsed;
      draft.parsedAi = parsed;
      if (!draft.name.trim() && parsed.defaultName) {
        draft.name = parsed.defaultName;
      }
      if (!draft.renewUrl.trim() && parsed.consoleUrl) {
        draft.renewUrl = parsed.consoleUrl;
      }

      const lines = Array.isArray(parsed.summaryLines) && parsed.summaryLines.length > 0
        ? [...parsed.summaryLines]
        : [data.message || `${spec.label} 账号状态读取成功`];
      consoleParsePreview = { tone: 'ok', lines };
      currentCtx.toast?.(data.message || `${spec.label} 状态读取成功`, 'success');
    } catch (error) {
      if (active) {
        consoleParsePreview = {
          tone: 'warn',
          lines: [error instanceof Error ? error.message : '读取 AI 账号状态失败'],
        };
      }
    } finally {
      consoleParseBusy = false;
      if (active && consoleOpen) {
        renderConsole({ preserveEditor: false });
      }
    }
  }

  async function triggerCheckNow() {
    if (consoleCheckBusy) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    consoleCheckBusy = true;
    renderConsole({ preserveEditor: true });
    try {
      const response = await currentCtx.backend.request('check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({}),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      const tone = data?.tone || (data?.ok ? 'success' : 'error');
      const message = data?.message || data?.error || (response.ok ? '巡检完成' : `巡检失败（HTTP ${response.status}）`);
      currentCtx.toast?.(message, tone);
      void fetchSummary({ silent: true });
    } catch (error) {
      if (active) {
        currentCtx.toast?.(error instanceof Error ? error.message : '执行巡检失败', 'error');
      }
    } finally {
      consoleCheckBusy = false;
      if (active && consoleOpen) renderConsole({ preserveEditor: true });
    }
  }

  async function saveDefaultNotifyProfile(profile) {
    if (consoleDefaultProfileBusy) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    consoleDefaultProfileBusy = true;
    renderConsole({ preserveEditor: true });
    try {
      const response = await currentCtx.backend.request('notify/default-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ profile: typeof profile === 'string' ? profile : '' }),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        currentCtx.toast?.(data?.error || `保存默认渠道失败（HTTP ${response.status}）`, 'error');
        return;
      }
      if (data.summary) applySummaryResponse(data.summary);
      currentCtx.toast?.(data.message || '默认通知渠道已更新', 'success');
      render();
    } catch (error) {
      if (active) {
        currentCtx.toast?.(error instanceof Error ? error.message : '保存默认通知渠道失败', 'error');
      }
    } finally {
      consoleDefaultProfileBusy = false;
      if (active && consoleOpen) renderConsole({ preserveEditor: true });
    }
  }

  async function triggerSendSummary() {
    if (consoleSummaryBusy) return;
    if (!currentCtx?.backend?.request) {
      currentCtx?.toast?.('当前环境未连接监控后端服务', 'error');
      return;
    }
    consoleSummaryBusy = true;
    renderConsole({ preserveEditor: true });
    try {
      const response = await currentCtx.backend.request('test-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({}),
        ...(abortController ? { signal: abortController.signal } : {}),
      });
      if (!active) return;
      const data = await response.json().catch(() => null);
      const tone = data?.tone || (data?.ok ? 'success' : 'error');
      const message = data?.message || data?.error || (response.ok ? '汇总已发送' : `汇总发送失败（HTTP ${response.status}）`);
      currentCtx.toast?.(message, tone);
      void fetchSummary({ silent: true });
    } catch (error) {
      if (active) {
        currentCtx.toast?.(error instanceof Error ? error.message : '发送汇总失败', 'error');
      }
    } finally {
      consoleSummaryBusy = false;
      if (active && consoleOpen) renderConsole({ preserveEditor: true });
    }
  }

  function renderLauncher(evaluated) {
    if (!launcherEl) return;
    const { counts } = evaluated;
    const lead = evaluated.items.find(it => it.enabled);
    const hasUrgent = counts.urgent > 0;
    const toneStatus = hasUrgent && lead ? lead.status : 'normal';
    launcherEl.dataset.status = toneStatus;
    launcherEl.dataset.urgent = hasUrgent ? 'true' : 'false';
    if (launcherDotEl) launcherDotEl.dataset.status = toneStatus;
    if (launcherBadgeEl) {
      launcherBadgeEl.textContent = String(hasUrgent ? counts.urgent : counts.enabled);
    }
    launcherEl.setAttribute(
      'aria-label',
      hasUrgent
        ? `打开监控台（${counts.urgent} 项需关注）`
        : `打开监控台（共 ${counts.enabled} 项启用）`,
    );
  }

  function syncStripStagedState() {
    if (!stripEl) return;
    for (const slotEl of stripEl.children || []) {
      const slotId = slotEl?.dataset?.slotId;
      if (!slotId) continue;
      const isStaged = stagedSlotId === slotId;
      slotEl.classList?.toggle?.('is-staged', isStaged);
      const btn = slotEl.querySelector?.('.sm-thumb-btn');
      btn?.setAttribute?.('aria-pressed', String(isStaged));
    }
  }

  function setCssVar(el, name, value) {
    if (!el?.style) return;
    if (typeof el.style.setProperty === 'function') {
      el.style.setProperty(name, value);
    } else {
      el.style[name] = value;
    }
  }

  function renderStrip(slots, evaluated) {
    if (!stripEl) return;
    const doc = stripEl.ownerDocument;
    const sig =
      slots.length === 0
        ? `empty:${evaluated.counts.total}`
        : JSON.stringify(
            slots.map(s => [
              s.id,
              s.kind,
              s.label,
              s.lead.id,
              s.lead.kind || 'manual',
              s.lead.aiProvider || '',
              s.lead.status,
              s.lead.cycleLabel,
              countdownParts(s.lead).compact,
              s.lead.traffic?.usedPercent ?? null,
              s.lead.ai?.compactText || '',
              s.lead.ai?.status || '',
              Math.round(clamp(s.lead.progress, 0, 1) * 100),
              s.items.length,
            ]),
          );

    if (sig === renderedStripSignature && (stripEl.children?.length || 0) > 0) {
      syncStripStagedState();
      return;
    }

    renderedStripSignature = sig;
    stripEl.replaceChildren();

    if (slots.length === 0) {
      const slotEl = doc.createElement('div');
      slotEl.className = 'sm-slot is-empty';
      slotEl.dataset.status = 'normal';
      setCssVar(slotEl, '--slot-i', '0');

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'sm-thumb-btn';
      btn.setAttribute('aria-label', '到期监控：暂无启用的监控项，点击打开监控台');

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
        openConsole({ view: evaluated.counts.total === 0 ? 'editor' : 'list' });
      });
      slotEl.append(btn);
      stripEl.append(slotEl);
      return;
    }

    const display = getDisplay();
    const shouldPlayEntrance =
      !stripEntrancePlayed &&
      !prefersReducedMotion(doc) &&
      display.enabled &&
      !isEffectiveAutoHide(display);
    if (shouldPlayEntrance) {
      stripEntrancePlayed = true;
    }

    const isRight = display.dockSide === 'right';
    const center = (slots.length - 1) / 2;

    if (shouldPlayEntrance && launcherSlotEl && typeof launcherSlotEl.animate === 'function') {
      const edgeX = isRight ? 36 : -36;
      const startTilt = isRight ? -28 : 28;
      const restTilt = isRight ? -18 : 18;
      launcherSlotEl.animate(
        [
          {
            opacity: 0,
            transform: `rotateY(${startTilt}deg) translate3d(${edgeX}px, 10px, -20px) scale(0.88)`,
          },
          {
            opacity: 1,
            transform: `rotateY(${restTilt}deg) translateZ(0)`,
          },
        ],
        {
          duration: 420,
          delay: 0,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'backwards',
        },
      );
    }

    slots.forEach((slot, index) => {
      const lead = slot.lead;
      const countInfo = countdownParts(lead);
      const isStaged = stagedSlotId === slot.id;

      const slotEl = doc.createElement('div');
      slotEl.className = `sm-slot${slot.kind === 'stack' ? ' is-stack' : ''}${isStaged ? ' is-staged' : ''}`;
      slotEl.dataset.status = lead.status;
      slotEl.dataset.slotId = slot.id;
      setCssVar(slotEl, '--slot-i', String(index));
      setCssVar(slotEl, '--slot-offset', String(index - center));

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
      cat.append(dot, doc.createTextNode(slot.kind === 'stack' ? slot.label : statusBadgeText(lead.status)));
      top.append(cat);

      const pill = doc.createElement('span');
      pill.className = 'sm-stack-count';
      pill.textContent =
        slot.kind === 'stack'
          ? `${slot.items.length} 项`
          : lead.badge
            ? lead.badge
            : lead.kind === 'ai'
              ? lead.aiProviderLabel || getAiProviderSpecClient(lead.aiProvider)?.label || lead.aiProvider || 'AI'
              : lead.kind === 'subscription'
                ? '订阅'
                : lead.isCustomKind
                  ? lead.kindLabel || lead.kind
                  : lead.cycleLabel;
      top.append(pill);

      const mid = doc.createElement('div');
      mid.className = 'sm-thumb-mid';
      const name = doc.createElement('span');
      name.className = 'sm-thumb-name';
      const displayName = slot.kind === 'stack' ? lead.name : slot.label;
      name.textContent = displayName;
      name.title = displayName;
      const days = doc.createElement('span');
      days.className = 'sm-thumb-days';
      days.textContent = countInfo.compact;
      mid.append(name, days);

      const bar = doc.createElement('div');
      bar.className = 'sm-thumb-bar';
      const fill = doc.createElement('i');
      fill.style.width = `${Math.round(clamp(lead.progress, 0, 1) * 100)}%`;
      bar.append(fill);

      btn.append(top, mid, bar);
      btn.addEventListener('click', () => selectSlot(slot, btn));
      slotEl.append(btn);
      stripEl.append(slotEl);

      if (shouldPlayEntrance && typeof slotEl.animate === 'function') {
        const edgeX = isRight ? 36 : -36;
        const startTilt = isRight ? -28 : 28;
        const restTilt = isRight ? -18 : 18;
        slotEl.animate(
          [
            {
              opacity: 0,
              transform: `rotateY(${startTilt}deg) translate3d(${edgeX}px, 10px, -20px) scale(0.88)`,
            },
            {
              opacity: isStaged ? 0.48 : 1,
              transform: isStaged
                ? `rotateY(${isRight ? -20 : 20}deg) translate3d(${isRight ? 4 : -4}px, 0, -14px) scale(0.88)`
                : `rotateY(${restTilt}deg) translateZ(0)`,
            },
          ],
          {
            duration: 420,
            delay: (index + 1) * 45,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          },
        );
      }
    });
  }

  function buildAiDetailPanel(doc, item) {
    const ai = item.ai;
    if (!ai || (ai.mode !== 'balance' && ai.mode !== 'quota')) return null;

    const panel = doc.createElement('div');
    panel.className = 'sm-ai-panel';

    if (ai.mode === 'balance') {
      if (typeof ai.totalBalance !== 'number') return null;
      const topRow = doc.createElement('div');
      topRow.className = 'sm-ai-balance-row';

      const balVal = doc.createElement('span');
      balVal.className = 'sm-ai-balance-val';
      balVal.textContent = formatCurrencyAmount(ai.totalBalance, ai.currency);

      const availBadge = doc.createElement('span');
      availBadge.className = 'sm-traffic-rem';
      availBadge.textContent =
        ai.isAvailable === false || ai.totalBalance <= 0
          ? '余额不足'
          : ai.status === 'critical' || ai.status === 'warning'
            ? '低余额预警'
            : '余额可用';
      topRow.append(balVal, availBadge);
      panel.append(topRow);

      const metaRow = doc.createElement('div');
      metaRow.className = 'sm-ai-balance-meta';
      const detailParts = [];
      if (typeof ai.toppedUpBalance === 'number') {
        detailParts.push(`充值 ${formatCurrencyAmount(ai.toppedUpBalance, ai.currency)}`);
      }
      if (typeof ai.grantedBalance === 'number') {
        detailParts.push(`赠金 ${formatCurrencyAmount(ai.grantedBalance, ai.currency)}`);
      }
      if (Array.isArray(ai.balances) && ai.balances.length > 1) {
        const extra = ai.balances
          .filter(b => b.currency !== ai.currency)
          .map(b => `${b.currency} ${formatCurrencyAmount(b.totalBalance, b.currency)}`)
          .join(' · ');
        if (extra) detailParts.push(extra);
      }
      const leftSpan = doc.createElement('span');
      leftSpan.textContent = detailParts.join(' · ') || item.aiProviderLabel || 'DeepSeek';
      const rightSpan = doc.createElement('span');
      const syncShort = formatDateTimeShort(ai.lastSyncAt);
      rightSpan.textContent = syncShort ? `同步于 ${syncShort}` : '尚未同步';
      metaRow.append(leftSpan, rightSpan);
      panel.append(metaRow);
      return panel;
    }

    if (!ai.windows || Object.keys(ai.windows).length === 0) return null;
    const list = doc.createElement('div');
    list.className = 'sm-ai-window-list';

    const windowKeys = [
      ...AI_QUOTA_WINDOW_ORDER.filter(k => Object.hasOwn(ai.windows, k)),
      ...Object.keys(ai.windows).filter(k => !AI_QUOTA_WINDOW_ORDER.includes(k)),
    ];

    for (const winKey of windowKeys) {
      const w = ai.windows[winKey];
      if (!w) continue;
      const row = doc.createElement('div');
      row.className = 'sm-ai-window-row';
      row.dataset.status =
        w.status === 'exhausted' || w.status === 'critical'
          ? 'critical'
          : w.status === 'warning'
            ? 'warning'
            : 'normal';

      const head = doc.createElement('div');
      head.className = 'sm-ai-window-head';

      const left = doc.createElement('span');
      left.className = 'sm-ai-window-label';
      const baseWinLabel = w.label || AI_QUOTA_WINDOW_LABELS[winKey] || winKey;
      left.append(doc.createTextNode(AI_QUOTA_WINDOW_LABELS[winKey] ? `${baseWinLabel}窗口` : baseWinLabel));
      if (w.resetText || w.resetCompact) {
        const resetSpan = doc.createElement('span');
        resetSpan.className = 'sm-ai-window-reset';
        resetSpan.textContent = w.resetText || w.resetCompact;
        left.append(resetSpan);
      }

      const right = doc.createElement('span');
      right.className = 'sm-ai-window-pct';
      right.textContent =
        w.rawStatus && w.rawStatus !== 'ok'
          ? `${Math.round(w.percent)}% · 限流`
          : `${Math.round(w.percent)}%`;

      head.append(left, right);

      const bar = doc.createElement('div');
      bar.className = 'sm-console-traffic-bar';
      const fill = doc.createElement('i');
      fill.style.width = `${Math.round(clamp(w.percent, 0, 100))}%`;
      bar.append(fill);

      row.append(head, bar);
      list.append(row);
    }

    panel.append(list);

    const footMeta = doc.createElement('div');
    footMeta.className = 'sm-ai-balance-meta';
    const leftNote = doc.createElement('span');
    const winLabels = (item.aiQuotaAlertWindows || DEFAULT_AI_QUOTA_ALERT_WINDOWS)
      .map(k => ai.windows[k]?.label || AI_QUOTA_WINDOW_LABELS[k] || k)
      .join(' / ');
    leftNote.textContent = `告警窗口：${winLabels}`;
    const rightNote = doc.createElement('span');
    const syncShort = formatDateTimeShort(ai.lastSyncAt);
    rightNote.textContent = syncShort ? `同步于 ${syncShort}` : '尚未同步';
    footMeta.append(leftNote, rightNote);
    panel.append(footMeta);

    return panel;
  }

  function buildMetricsDetailPanel(doc, item) {
    if (!Array.isArray(item.metrics) || item.metrics.length === 0) return null;
    const panel = doc.createElement('div');
    panel.className = 'sm-ai-panel';

    const list = doc.createElement('div');
    list.className = 'sm-ai-window-list';

    for (const m of item.metrics) {
      if (!m || !m.label) continue;
      const row = doc.createElement('div');
      row.className = 'sm-ai-window-row';
      row.dataset.status =
        m.status === 'exhausted' || m.status === 'critical'
          ? 'critical'
          : m.status === 'warning'
            ? 'warning'
            : 'normal';

      const head = doc.createElement('div');
      head.className = 'sm-ai-window-head';

      const left = doc.createElement('span');
      left.className = 'sm-ai-window-label';
      left.append(doc.createTextNode(m.label));
      if (m.sub) {
        const subSpan = doc.createElement('span');
        subSpan.className = 'sm-ai-window-reset';
        subSpan.textContent = m.sub;
        left.append(subSpan);
      }

      const right = doc.createElement('span');
      right.className = 'sm-ai-window-pct';
      right.textContent = m.value || (typeof m.percent === 'number' ? `${Math.round(m.percent)}%` : '');

      head.append(left, right);
      row.append(head);

      if (typeof m.percent === 'number' && Number.isFinite(m.percent)) {
        const bar = doc.createElement('div');
        bar.className = 'sm-console-traffic-bar';
        const fill = doc.createElement('i');
        fill.style.width = `${Math.round(clamp(m.percent, 0, 100))}%`;
        bar.append(fill);
        row.append(bar);
      }

      list.append(row);
    }

    panel.append(list);

    const sourceText = item.external?.sourceName || item.kindLabel || '';
    const syncShort = formatDateTimeShort(item.sync?.lastSyncAt || item.external?.reportedAt);
    if (sourceText || syncShort) {
      const footMeta = doc.createElement('div');
      footMeta.className = 'sm-ai-balance-meta';
      const leftNote = doc.createElement('span');
      leftNote.textContent = sourceText ? `来源：${sourceText}` : '';
      const rightNote = doc.createElement('span');
      rightNote.textContent = syncShort ? `更新于 ${syncShort}` : '';
      footMeta.append(leftNote, rightNote);
      panel.append(footMeta);
    }

    return panel;
  }

  function renderItemDetailBody(doc, container, item) {
    // Hero Countdown
    const hero = doc.createElement('div');
    hero.className = 'sm-hero';
    const countInfo = countdownParts(item);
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
    statusLine.textContent = item.statusText;
    heroRow.append(countWrap, statusLine);

    const track = doc.createElement('div');
    track.className = 'sm-progress-track';
    const fill = doc.createElement('div');
    fill.className = 'sm-progress-fill';
    fill.style.width = `${Math.round(clamp(item.progress, 0, 1) * 100)}%`;
    track.append(fill);

    const sub = doc.createElement('div');
    sub.className = 'sm-hero-sub';
    const subLeft = doc.createElement('span');
    if (item.progressLabel) {
      subLeft.textContent = item.progressLabel;
    } else if (item.kind === 'subscription') {
      if (item.traffic?.usedPercent !== null && item.traffic?.usedPercent !== undefined) {
        subLeft.textContent = '流量使用进度';
      } else if (item.traffic?.text) {
        subLeft.textContent = item.traffic.text;
      } else if (item.subscription?.lastSyncOk === false) {
        subLeft.textContent = '订阅同步失败';
      } else {
        subLeft.textContent = '等待同步流量';
      }
    } else if (item.primaryTrigger === 'ai' || (!item.validDate && item.kind === 'ai')) {
      subLeft.textContent = item.ai?.text || `${item.aiProviderLabel || 'AI'} 状态`;
    } else if (item.primaryTrigger === 'custom' || ((item.isCustomKind || item.external) && !item.validDate)) {
      subLeft.textContent = item.hero?.compact || item.statusText;
    } else {
      subLeft.textContent = item.cycleMonths > 0 ? '周期进度' : '临期窗口进度';
    }
    const subRight = doc.createElement('span');
    if (item.progressValueText) {
      subRight.textContent = item.progressValueText;
    } else if (
      item.kind === 'subscription' &&
      (item.traffic?.usedPercent === null || item.traffic?.usedPercent === undefined)
    ) {
      subRight.textContent = '--';
    } else {
      subRight.textContent = `${Math.round(clamp(item.progress, 0, 1) * 100)}%`;
    }
    sub.append(subLeft, subRight);

    hero.append(heroRow, track, sub);
    container.append(hero);

    // Subscription Traffic Panel & Sync Status
    if (item.kind === 'subscription' && item.traffic) {
      const tr = item.traffic;
      const panel = doc.createElement('div');
      panel.className = 'sm-traffic-panel';
      if (tr.status === 'exhausted' || tr.status === 'critical') panel.dataset.status = 'critical';
      else if (tr.status === 'warning') panel.dataset.status = 'warning';
      else panel.dataset.status = 'normal';

      const tHead = doc.createElement('div');
      tHead.className = 'sm-traffic-head';
      const tTitle = doc.createElement('span');
      tTitle.className = 'sm-traffic-title';
      tTitle.textContent =
        tr.total !== null && tr.total > 0 && tr.used !== null
          ? `流量：${formatBytes(tr.used)} / ${formatBytes(tr.total)}`
          : tr.text || '流量统计';
      const tRem = doc.createElement('span');
      tRem.className = 'sm-traffic-rem';
      if (tr.total !== null && tr.total > 0 && tr.used !== null) {
        const remBytes = tr.remaining ?? Math.max(0, tr.total - tr.used);
        tRem.textContent =
          tr.used >= tr.total
            ? '已用尽'
            : `剩余 ${formatBytes(remBytes)} (${Math.round(tr.remainingPercent ?? 0)}%)`;
      } else {
        tRem.textContent = tr.compactText || '';
      }
      tHead.append(tTitle, tRem);
      panel.append(tHead);

      const tSub = doc.createElement('div');
      tSub.className = 'sm-traffic-sub';
      const ulDl = [];
      if (tr.upload !== null) ulDl.push(`↑ ${formatBytes(tr.upload)}`);
      if (tr.download !== null) ulDl.push(`↓ ${formatBytes(tr.download)}`);
      const leftSpan = doc.createElement('span');
      leftSpan.textContent = ulDl.length > 0 ? ulDl.join(' · ') : item.subscriptionHost || '';
      const rightSpan = doc.createElement('span');
      const syncShort = formatDateTimeShort(item.subscription?.lastSyncAt);
      rightSpan.textContent = syncShort ? `同步于 ${syncShort}` : '尚未同步';
      tSub.append(leftSpan, rightSpan);
      panel.append(tSub);

      container.append(panel);
    }

    if (item.kind === 'subscription' && item.subscription?.lastSyncOk === false) {
      const warnEl = doc.createElement('div');
      warnEl.className = 'sm-sync-warn';
      const fails = item.subscription.consecutiveFailures || 1;
      warnEl.textContent = `最近同步失败（连续 ${fails} 次）：${item.subscription.lastSyncError || '请求失败'}`;
      container.append(warnEl);
    }

    if (item.kind === 'ai') {
      const aiPanel = buildAiDetailPanel(doc, item);
      if (aiPanel) container.append(aiPanel);
      if (item.ai?.lastSyncOk === false) {
        const warnEl = doc.createElement('div');
        warnEl.className = 'sm-sync-warn';
        const fails = item.ai.consecutiveFailures || 1;
        warnEl.textContent = `最近同步失败（连续 ${fails} 次）：${item.ai.lastSyncError || '请求失败'}`;
        container.append(warnEl);
      }
    }

    const metricsPanel = buildMetricsDetailPanel(doc, item);
    if (metricsPanel) container.append(metricsPanel);

    if (item.kind !== 'subscription' && item.kind !== 'ai' && item.sync?.lastSyncOk === false) {
      const warnEl = doc.createElement('div');
      warnEl.className = 'sm-sync-warn';
      const fails = item.sync.consecutiveFailures || 1;
      warnEl.textContent = `最近同步失败（连续 ${fails} 次）：${item.sync.lastSyncError || '同步失败'}`;
      container.append(warnEl);
    }

    // Metadata Grid
    const notifyState = getNotifyState();
    const chDesc = describeItemChannels(item, notifyState);
    const grid = doc.createElement('div');
    grid.className = 'sm-meta-grid';
    const expireDisplay =
      item.expireDate ||
      (item.kind === 'subscription' && item.subscription?.neverExpires ? '长期有效（不限时）' : '未设置');
    const aiThresholdDisplay =
      item.aiMode === 'quota'
        ? `${(item.aiQuotaRemindPercents || DEFAULT_AI_QUOTA_REMIND_PERCENTS).join('%, ')}%`
        : `${(item.aiBalanceRemindThresholds || DEFAULT_AI_BALANCE_REMIND_THRESHOLDS).join(', ')}`;
    const showGenericExpire = !item.external || Boolean(item.expireDate) || item.subscription?.neverExpires;
    const showGenericCycle = !item.external || item.cycleMonths > 0;
    const showGenericPrice = !item.external || Boolean(item.price);
    const cells = [
      ...(showGenericExpire ? [{ label: '到期日期', value: expireDisplay }] : []),
      ...(showGenericCycle ? [{ label: '续费周期', value: item.cycleLabel }] : []),
      ...(showGenericPrice ? [{ label: '费用', value: item.price || '未填写' }] : []),
      ...(showGenericExpire
        ? [{ label: '提醒阈值', value: item.usesDefaultRemindDays ? '默认' : `${item.remindDays.join(', ')} 天` }]
        : []),
      ...(item.kind === 'subscription'
        ? [
            {
              label: '流量预警',
              value: `${(item.trafficRemindPercents || DEFAULT_TRAFFIC_REMIND_PERCENTS).join('%, ')}%`,
            },
            ...(item.subscriptionUrl || !item.external
              ? [{ label: '订阅来源', value: item.subscriptionHost || '已配置' }]
              : []),
            ...(item.subscriptionUrl
              ? [
                  {
                    label: '订阅链接',
                    value: item.subscriptionUrl,
                    full: true,
                    mono: true,
                    copyValue: item.subscriptionUrl,
                    copyLabel: '订阅链接',
                  },
                ]
              : []),
          ]
        : []),
      ...(item.kind === 'ai'
        ? [
            { label: 'AI 平台', value: item.aiProviderLabel || item.aiProvider },
            { label: item.aiMode === 'quota' ? '配额预警' : '低余额预警', value: aiThresholdDisplay },
            ...(item.aiApiKey || !item.external
              ? [
                  {
                    label: 'API Key',
                    value: item.aiApiKey || item.aiApiKeyMasked || '已配置',
                    full: true,
                    mono: true,
                    copyValue: item.aiApiKey || '',
                    copyLabel: 'API Key',
                  },
                ]
              : []),
          ]
        : []),
      ...(Array.isArray(item.fields) ? item.fields : []),
      ...(item.external
        ? [
            {
              label: '来源插件',
              value: `${item.external.sourceName || item.external.sourceId}${item.external.stale ? '（离线缓存）' : ''}`,
              warn: Boolean(item.external.stale),
            },
          ]
        : []),
      { label: '通知渠道', value: chDesc.text, full: true, warn: chDesc.missing },
    ];
    for (const entry of cells) {
      const cell = doc.createElement('div');
      cell.className = `sm-meta-cell${entry.full ? ' is-full' : ''}`;
      if (entry.copyValue) {
        const headRow = doc.createElement('div');
        headRow.className = 'sm-meta-head';
        const label = doc.createElement('span');
        label.className = 'sm-meta-label';
        label.textContent = entry.label;
        const copyBtn = doc.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'sm-copy-btn';
        copyBtn.textContent = '复制';
        copyBtn.addEventListener('click', () => {
          void copyToClipboard(entry.copyValue, entry.copyLabel || entry.label);
        });
        headRow.append(label, copyBtn);
        cell.append(headRow);
      } else {
        const label = doc.createElement('span');
        label.className = 'sm-meta-label';
        label.textContent = entry.label;
        cell.append(label);
      }
      const val = doc.createElement('span');
      val.className = `sm-meta-val${entry.mono ? ' is-mono' : ''}`;
      if (entry.warn) val.dataset.warn = 'true';
      val.textContent = entry.value;
      cell.append(val);
      grid.append(cell);
    }
    container.append(grid);

    if (item.note) {
      const noteEl = doc.createElement('div');
      noteEl.className = 'sm-note';
      noteEl.textContent = item.note;
      container.append(noteEl);
    }

    return { notifyState };
  }

  function appendItemPrimaryActions(doc, btnGroup, item, { small = false } = {}) {
    const btnClass = small ? 'sm-btn sm-btn-sm' : 'sm-btn';
    const primaryBtnClass = small ? 'sm-btn sm-btn-sm sm-btn-primary' : 'sm-btn sm-btn-primary';

    if (item.external?.canSync) {
      const syncBtn = doc.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = btnClass;
      const isSyncing = syncingId === item.id || consoleExtSyncBusy || consoleSyncAllBusy;
      syncBtn.disabled = Boolean(syncingId) || consoleExtSyncBusy || consoleSyncAllBusy || consoleBusy;
      syncBtn.textContent = isSyncing ? '同步中…' : '立即同步';
      syncBtn.addEventListener('click', () => {
        void syncExternal(item.id);
      });
      btnGroup.append(syncBtn);
    } else if (item.kind === 'subscription' && item.hasSubscriptionUrl) {
      const syncBtn = doc.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = btnClass;
      const isSyncing = syncingId === item.id || consoleSyncBusy || consoleSyncAllBusy;
      syncBtn.disabled = Boolean(syncingId) || consoleSyncBusy || consoleSyncAllBusy || consoleBusy;
      syncBtn.textContent = isSyncing ? '同步中…' : '立即同步';
      syncBtn.addEventListener('click', () => {
        void syncSubscription(item.id);
      });
      btnGroup.append(syncBtn);
    } else if (item.kind === 'ai' && item.hasAiApiKey) {
      const syncBtn = doc.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = btnClass;
      const isSyncing = syncingId === item.id || consoleAiSyncBusy || consoleSyncAllBusy;
      syncBtn.disabled = Boolean(syncingId) || consoleAiSyncBusy || consoleSyncAllBusy || consoleBusy;
      syncBtn.textContent = isSyncing ? '同步中…' : '立即同步';
      syncBtn.addEventListener('click', () => {
        void syncAi(item.id);
      });
      btnGroup.append(syncBtn);
    }

    if (item.renewUrl) {
      const link = doc.createElement('a');
      link.className = btnClass;
      link.href = item.renewUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.actionLabel || (item.kind === 'ai' ? '前往控制台 ↗' : '前往续费 ↗');
      btnGroup.append(link);
    }

    if (item.external?.sourcePluginId) {
      const srcBtn = doc.createElement('button');
      srcBtn.type = 'button';
      srcBtn.className = btnClass;
      srcBtn.textContent = '来源设置';
      srcBtn.disabled = consoleBusy;
      srcBtn.addEventListener('click', () => {
        currentCtx?.openSettings?.('plugin-settings', { pluginId: item.external.sourcePluginId });
      });
      btnGroup.append(srcBtn);
    }

    if (!item.external && item.cycleMonths > 0 && item.validDate) {
      const renewBtn = doc.createElement('button');
      renewBtn.type = 'button';
      renewBtn.className = primaryBtnClass;
      const isBusy = renewingId === item.id;
      renewBtn.disabled = Boolean(renewingId) || consoleBusy;
      renewBtn.textContent = isBusy ? '顺延中…' : '已续费 · 顺延下期';
      renewBtn.addEventListener('click', () => {
        void renewItem(item);
      });
      btnGroup.append(renewBtn);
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
    if (activeItem) {
      const statusPill = doc.createElement('span');
      statusPill.className = 'sm-pill sm-pill-tone';
      const dot = doc.createElement('i');
      dot.className = 'sm-dot';
      statusPill.append(dot, doc.createTextNode(statusBadgeText(activeItem.status)));
      badges.append(statusPill);
      if (activeItem.kind === 'subscription') {
        const kindPill = doc.createElement('span');
        kindPill.className = 'sm-pill';
        kindPill.textContent = '节点订阅';
        badges.append(kindPill);
      } else if (activeItem.kind === 'ai') {
        const kindPill = doc.createElement('span');
        kindPill.className = 'sm-pill';
        kindPill.textContent = `AI · ${activeItem.aiProviderLabel || activeItem.aiProvider}`;
        badges.append(kindPill);
      } else if (activeItem.isCustomKind) {
        const kindPill = doc.createElement('span');
        kindPill.className = 'sm-pill';
        kindPill.textContent = activeItem.kindLabel || activeItem.kind;
        badges.append(kindPill);
      }
      if (activeItem.external) {
        const srcPill = doc.createElement('span');
        srcPill.className = 'sm-pill';
        srcPill.textContent = `来源 · ${activeItem.external.sourceName || activeItem.external.sourceId}${activeItem.external.stale ? '（缓存）' : ''}`;
        badges.append(srcPill);
      }
      if (!activeItem.external || activeItem.cycleMonths > 0) {
        const cyclePill = doc.createElement('span');
        cyclePill.className = 'sm-pill';
        cyclePill.textContent = activeItem.cycleLabel;
        badges.append(cyclePill);
      }
    } else {
      const overviewPill = doc.createElement('span');
      overviewPill.className = 'sm-pill';
      overviewPill.textContent = '到期监控';
      badges.append(overviewPill);
    }

    const title = doc.createElement('h2');
    title.className = 'sm-stage-title';
    title.textContent = activeItem ? activeItem.name : '台前调度 · 到期监控';
    titleGroup.append(badges, title);

    const tools = doc.createElement('div');
    tools.className = 'sm-stage-tools';

    if (activeItem) {
      const editBtn = doc.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'sm-icon-btn';
      editBtn.textContent = activeItem.external ? '配置' : '编辑';
      editBtn.addEventListener('click', () => {
        openConsole({ view: 'editor', item: activeItem });
      });
      tools.append(editBtn);
    }

    if (evaluated.items.length > 0) {
      const allBtn = doc.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'sm-icon-btn';
      allBtn.textContent = '总览';
      allBtn.title = '打开监控台总览';
      allBtn.addEventListener('click', () => {
        openConsole({ view: 'list' });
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

    const body = doc.createElement('div');
    body.className = 'sm-stage-body';
    stageCardEl.append(body);

    // Empty / Disabled State Onboarding
    if (!activeItem) {
      const emptyBox = doc.createElement('div');
      emptyBox.className = 'sm-empty-body';
      const p = doc.createElement('p');
      p.textContent =
        evaluated.counts.total > 0
          ? '当前所有监控项都已停用，可在监控台中重新开启。'
          : '还没有监控项。请在监控台弹窗中添加 VPS、节点订阅、域名或 AI 会员到期日期，台前调度卡片会自动呈现在这里。';
      const btnRow = doc.createElement('div');
      btnRow.className = 'sm-btn-group';
      const goConsoleBtn = doc.createElement('button');
      goConsoleBtn.type = 'button';
      goConsoleBtn.className = 'sm-btn sm-btn-primary';
      goConsoleBtn.textContent = evaluated.counts.total > 0 ? '打开监控台管理' : '打开监控台添加';
      goConsoleBtn.addEventListener('click', () => {
        openConsole({ view: evaluated.counts.total === 0 ? 'editor' : 'list' });
      });
      const goSettingsBtn = doc.createElement('button');
      goSettingsBtn.type = 'button';
      goSettingsBtn.className = 'sm-btn';
      goSettingsBtn.textContent = '基础设置';
      goSettingsBtn.addEventListener('click', () => {
        currentCtx?.openSettings?.('plugin-settings', { pluginId: manifest.id });
      });
      btnRow.append(goConsoleBtn, goSettingsBtn);
      emptyBox.append(p, btnRow);
      body.append(emptyBox);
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
          if (stagedItemId === item.id) return;
          stagedItemId = item.id;
          renderStageOnlyIfOpen();
          animateStageContentShift();
        });
        tabs.append(tab);
      }
      body.append(tabs);
    }

    const { notifyState } = renderItemDetailBody(doc, body, activeItem);

    // Footer Actions
    const foot = doc.createElement('div');
    foot.className = 'sm-stage-foot';
    const btnGroup = doc.createElement('div');
    btnGroup.className = 'sm-btn-group';
    appendItemPrimaryActions(doc, btnGroup, activeItem, { small: false });

    const metaInfo = doc.createElement('span');
    metaInfo.className = 'sm-foot-meta';
    if (notifyState.hasSummary) {
      if (!notifyState.enabled) {
        metaInfo.textContent = '后台提醒已关闭';
      } else if (!notifyState.extNotifyAvailable) {
        metaInfo.textContent = '未连接通知插件';
      } else {
        const effectiveDefault = notifyState.defaultProfile || notifyState.extNotifyDefaultProfile || '';
        metaInfo.textContent = effectiveDefault ? `通知就绪 · 默认：${effectiveDefault}` : '通知就绪';
      }
    }

    if (btnGroup.childNodes.length > 0 || metaInfo.textContent) {
      foot.append(btnGroup, metaInfo);
      stageCardEl.append(foot);
    }
  }

  function consoleGlyph(doc, name) {
    const paths = {
      search: 'M16 16l5 5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
      refresh: 'M20 10a8 8 0 1 0-1 7 M20 4v6h-6',
      settings: 'M3 7h3m5 0h10M3 17h10m5 0h3 M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
      close: 'M6 6l12 12M6 18L18 6',
      manual: 'M4 5h16v16H4z M8 3v4m8-4v4M4 10h16M8 15h3',
      subscription: 'M2 8q10-9 20 0M5 12q7-6 14 0M8 16q4-3 8 0M12 20h.1',
      ai: 'M10 3Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 3ZM19 2v6m-3-3h6',
      external: 'M12 2l10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
    };
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'sm-console-glyph');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }

  function renderConsoleHeader(evaluated) {
    if (!consoleHeadEl) return;
    const doc = consoleHeadEl.ownerDocument;
    consoleHeadEl.replaceChildren();

    const title = doc.createElement('h2');
    title.className = 'sm-console-title';
    title.append(createConsoleIcon(doc), '监控台');

    const actions = doc.createElement('div');
    actions.className = 'sm-console-actions';

    if (consoleView === 'list') {
      const hasSub = evaluated.counts.subscriptions > 0;
      const hasAi = evaluated.counts.ai > 0;
      const hasExt =
        Array.isArray(backendSummary?.externalSources) &&
        backendSummary.externalSources.some(src => src.canSync);
      const syncSourceCount = (hasSub ? 1 : 0) + (hasAi ? 1 : 0) + (hasExt ? 1 : 0);
      const anySyncBusy =
        consoleSyncAllBusy || consoleSyncBusy || consoleAiSyncBusy || consoleExtSyncBusy;

      if (syncSourceCount > 1) {
        const syncAllBtn = doc.createElement('button');
        syncAllBtn.type = 'button';
        syncAllBtn.className = 'sm-icon-btn';
        syncAllBtn.textContent = anySyncBusy ? '同步中…' : '全部同步';
        syncAllBtn.disabled = anySyncBusy || Boolean(syncingId) || consoleBusy;
        syncAllBtn.addEventListener('click', () => {
          void syncAllSources();
        });
        actions.append(syncAllBtn);
      } else if (hasSub) {
        const syncSubBtn = doc.createElement('button');
        syncSubBtn.type = 'button';
        syncSubBtn.className = 'sm-icon-btn';
        syncSubBtn.textContent = anySyncBusy ? '同步中…' : '同步订阅';
        syncSubBtn.disabled = anySyncBusy || Boolean(syncingId) || consoleBusy;
        syncSubBtn.addEventListener('click', () => {
          void syncSubscription('');
        });
        actions.append(syncSubBtn);
      } else if (hasAi) {
        const syncAiBtn = doc.createElement('button');
        syncAiBtn.type = 'button';
        syncAiBtn.className = 'sm-icon-btn';
        syncAiBtn.textContent = anySyncBusy ? '同步中…' : '同步 AI';
        syncAiBtn.disabled = anySyncBusy || Boolean(syncingId) || consoleBusy;
        syncAiBtn.addEventListener('click', () => {
          void syncAi('');
        });
        actions.append(syncAiBtn);
      } else if (hasExt) {
        const syncExtBtn = doc.createElement('button');
        syncExtBtn.type = 'button';
        syncExtBtn.className = 'sm-icon-btn';
        syncExtBtn.textContent = anySyncBusy ? '同步中…' : '同步外部';
        syncExtBtn.disabled = anySyncBusy || Boolean(syncingId) || consoleBusy;
        syncExtBtn.addEventListener('click', () => {
          void syncExternal('');
        });
        actions.append(syncExtBtn);
      }
    }

    const checkBtn = doc.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = 'sm-icon-btn';
    checkBtn.textContent = consoleCheckBusy ? '巡检中…' : '巡检';
    checkBtn.title = '立即巡检并推送到期提醒';
    checkBtn.disabled = consoleCheckBusy;
    checkBtn.addEventListener('click', () => {
      void triggerCheckNow();
    });

    const refreshBtn = doc.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'sm-icon-btn';
    refreshBtn.title = refreshing ? '刷新中' : '刷新';
    refreshBtn.setAttribute('aria-label', refreshBtn.title);
    refreshBtn.append(consoleGlyph(doc, 'refresh'));
    refreshBtn.disabled = refreshing;
    refreshBtn.addEventListener('click', () => {
      void fetchSummary({ silent: false });
    });

    const settingsBtn = doc.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'sm-icon-btn';
    settingsBtn.title = '设置';
    settingsBtn.setAttribute('aria-label', settingsBtn.title);
    settingsBtn.append(consoleGlyph(doc, 'settings'));
    settingsBtn.addEventListener('click', () => {
      currentCtx?.openSettings?.('plugin-settings', { pluginId: manifest.id });
    });

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sm-icon-btn';
    closeBtn.title = '关闭监控台';
    closeBtn.setAttribute('aria-label', closeBtn.title);
    closeBtn.append(consoleGlyph(doc, 'close'));
    closeBtn.addEventListener('click', () => closeConsole());

    actions.append(checkBtn, refreshBtn, settingsBtn, closeBtn);
    consoleHeadEl.append(title, actions);
  }

  function renderConsoleFooter() {
    if (!consoleFootEl) return;
    const doc = consoleFootEl.ownerDocument;
    consoleFootEl.replaceChildren();

    const notifyState = getNotifyState();
    const left = doc.createElement('span');
    let linkStatus;
    if (notifyState.hasSummary) {
      if (!notifyState.enabled) {
        linkStatus = '后台提醒已关闭';
      } else if (!notifyState.extNotifyAvailable) {
        linkStatus = '未连接通知插件';
      } else if (notifyState.extNotifyChannelsReadable && !notifyState.extNotifyConfigured) {
        linkStatus = '通知插件未配渠道';
      } else {
        const effectiveDefault = notifyState.defaultProfile || notifyState.extNotifyDefaultProfile || '';
        linkStatus = effectiveDefault ? `通知已连接 · 默认：${effectiveDefault}` : '通知已连接';
      }
      const checkTime = formatDateTimeShort(notifyState.lastCheckAt);
      left.textContent = checkTime ? `${linkStatus} · 最近检查 ${checkTime}` : linkStatus;
    } else {
      left.textContent = notifyState.enabled ? '后台提醒已开启' : '后台提醒已关闭';
    }

    const right = doc.createElement('span');
    right.textContent = `默认提前提醒：${getDefaultRemindDays().join(', ')} 天`;
    consoleFootEl.append(left, right);
  }

  function matchesStatusFilter(item, filterStatus) {
    if (filterStatus === 'all') return true;
    if (filterStatus === 'expired') return item.status === 'expired';
    if (filterStatus === 'urgent') return item.status === 'critical' || item.status === 'warning';
    if (filterStatus === 'normal') return item.status === 'normal';
    if (filterStatus === 'disabled') return item.status === 'disabled';
    return true;
  }

  function buildConsoleNotifyBar(doc) {
    const notifyState = getNotifyState();
    const bar = doc.createElement('div');
    bar.className = 'sm-notify-bar';
    bar.dataset.role = 'notify-bar';

    const statusWrap = doc.createElement('div');
    statusWrap.className = 'sm-notify-status';
    const dot = doc.createElement('span');
    dot.className = 'sm-notify-dot';

    let state = 'off';
    let statusText = '正在读取通知渠道…';
    if (notifyState.hasSummary) {
      if (!notifyState.enabled) {
        state = 'off';
        statusText = '后台提醒已关闭';
      } else if (!notifyState.extNotifyAvailable) {
        state = 'warn';
        statusText = '未检测到「通知」插件（需安装并开启后端发送）';
      } else if (!notifyState.extNotifyChannelsReadable) {
        state = 'warn';
        statusText = '「通知」插件版本较旧，无法读取渠道列表（请升级至 2.2.0+）';
      } else if (!notifyState.extNotifyConfigured || notifyState.channels.length === 0) {
        state = 'warn';
        statusText = '通知插件尚未配置渠道';
      } else {
        state = 'ready';
        statusText = `通知已连接 · ${notifyState.channels.length} 个渠道`;
      }
    }
    dot.dataset.state = state;
    bar.dataset.state = state;
    statusWrap.append(dot, doc.createTextNode(statusText));

    const controls = doc.createElement('div');
    controls.className = 'sm-notify-controls';

    if (notifyState.channels.length > 0) {
      const selLabel = doc.createElement('span');
      selLabel.className = 'sm-notify-select-label';
      selLabel.textContent = '默认渠道';

      const select = doc.createElement('select');
      select.className = 'sm-select sm-notify-select';
      select.name = 'defaultNotifyProfile';
      select.setAttribute('aria-label', '默认通知渠道');
      select.disabled = consoleDefaultProfileBusy;

      const followOpt = doc.createElement('option');
      followOpt.value = '';
      followOpt.textContent = notifyState.extNotifyDefaultProfile
        ? `跟随默认 · ${notifyState.extNotifyDefaultProfile}`
        : '默认未指定';
      select.append(followOpt);

      let foundSelected = notifyState.defaultProfile === '';
      for (const ch of notifyState.channels) {
        const opt = doc.createElement('option');
        opt.value = ch.id;
        opt.textContent =
          ch.available === false
            ? `${ch.id}（${ch.presetLabel} · 扩展未启用）`
            : `${ch.id}（${ch.presetLabel}）`;
        if (ch.id === notifyState.defaultProfile) foundSelected = true;
        select.append(opt);
      }

      if (notifyState.defaultProfile && !foundSelected) {
        const missingOpt = doc.createElement('option');
        missingOpt.value = notifyState.defaultProfile;
        missingOpt.textContent = `${notifyState.defaultProfile}（未在通知插件中找到）`;
        select.append(missingOpt);
      }

      select.value = notifyState.defaultProfile;
      select.addEventListener('change', () => {
        void saveDefaultNotifyProfile(select.value);
      });
      controls.append(selLabel, select);
    }

    if (notifyState.extNotifyAvailable && notifyState.extNotifyConfigured) {
      const summaryBtn = doc.createElement('button');
      summaryBtn.type = 'button';
      summaryBtn.className = 'sm-btn sm-btn-sm';
      summaryBtn.textContent = consoleSummaryBusy ? '发送中…' : '发汇总测试';
      summaryBtn.disabled = consoleSummaryBusy;
      summaryBtn.addEventListener('click', () => {
        void triggerSendSummary();
      });
      controls.append(summaryBtn);
    }

    const notifySettingsBtn = doc.createElement('button');
    notifySettingsBtn.type = 'button';
    notifySettingsBtn.className = 'sm-btn sm-btn-sm';
    notifySettingsBtn.textContent = '通知插件设置';
    notifySettingsBtn.addEventListener('click', () => {
      currentCtx?.openSettings?.('plugin-settings', { pluginId: 'ext-notify' });
    });
    controls.append(notifySettingsBtn);

    bar.append(statusWrap, controls);
    return bar;
  }

  function renderConsoleListView(evaluated) {
    const doc = consoleBodyEl.ownerDocument;
    consoleBodyEl.replaceChildren();
    consoleBodyEl.dataset.view = 'list';

    const { items, counts } = evaluated;
    const notifyBar = buildConsoleNotifyBar(doc);

    const sidebar = doc.createElement('aside');
    sidebar.className = 'sm-console-sidebar';
    const caption = doc.createElement('h3');
    caption.textContent = '监控状态';

    const pills = doc.createElement('div');
    pills.className = 'sm-filter-pills';
    const filterSpecs = [
      ['all', '全部', counts.total],
      ['expired', '已过期', counts.expired],
      ['urgent', '临期 / 紧急', counts.critical + counts.warning],
      ['normal', '正常', counts.normal],
      ['disabled', '已停用', counts.disabled],
    ];
    for (const [key, label, count] of filterSpecs) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'sm-filter-pill';
      btn.dataset.filter = key;
      btn.setAttribute('aria-pressed', String(consoleFilterStatus === key));
      const number = doc.createElement('strong');
      number.textContent = String(count);
      btn.append(label, number);
      btn.addEventListener('click', () => {
        consoleFilterStatus = key;
        renderConsole({ preserveEditor: false, resetScroll: true });
      });
      pills.append(btn);
    }

    const filterRow = doc.createElement('div');
    filterRow.className = 'sm-filter-inputs';

    const searchInput = doc.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'sm-input sm-search-input';
    searchInput.placeholder = '搜索名称、费用、渠道或备注…';
    searchInput.value = consoleSearch;
    searchInput.setAttribute('aria-label', '搜索监控项');
    searchInput.addEventListener('input', () => {
      consoleSearch = searchInput.value;
      renderConsoleListOnly(getEvaluated());
    });

    const addBtn = doc.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'sm-btn sm-btn-primary';
    addBtn.textContent = '+ 新建监控';
    addBtn.disabled = consoleBusy;
    addBtn.addEventListener('click', () => openConsole({ view: 'editor', item: null }));

    sidebar.append(caption, pills, notifyBar);
    filterRow.append(consoleGlyph(doc, 'search'), searchInput, addBtn);

    const listWrap = doc.createElement('div');
    listWrap.className = 'sm-overview-list';
    listWrap.dataset.role = 'console-list';

    consoleBodyEl.append(sidebar, filterRow, listWrap);
    populateConsoleList(listWrap, items);
  }

  function renderConsoleListOnly(evaluated) {
    if (!consoleBodyEl) return;
    const listWrap = consoleBodyEl.querySelector?.('[data-role="console-list"]');
    if (!listWrap) return;
    populateConsoleList(listWrap, evaluated.items);
  }

  function buildOverviewRow(doc, item, notifyState) {
    const row = doc.createElement('div');
    row.className = 'sm-overview-row';
    row.dataset.status = item.status;
    row.dataset.enabled = item.enabled ? 'true' : 'false';
    row.dataset.itemId = item.id;

    const hitBtn = doc.createElement('button');
    hitBtn.type = 'button';
    hitBtn.className = 'sm-overview-hit';
    hitBtn.setAttribute('aria-label', `${item.name}，${item.statusText}，点击查看详情`);
    hitBtn.addEventListener('click', () => {
      clearConfirmDelete();
      consoleView = 'detail';
      consoleDetailId = item.id;
      renderConsole({ preserveEditor: false, resetScroll: true });
    });

    const lead = doc.createElement('div');
    lead.className = 'sm-overview-lead';

    const icon = doc.createElement('span');
    icon.className = 'sm-overview-icon';
    icon.dataset.kind = item.external || item.isCustomKind ? 'external' : item.kind;
    icon.append(consoleGlyph(doc, icon.dataset.kind));

    const main = doc.createElement('div');
    main.className = 'sm-overview-main';

    const titleLine = doc.createElement('div');
    titleLine.className = 'sm-overview-title-line';

    const rName = doc.createElement('span');
    rName.className = 'sm-overview-name';
    rName.textContent = item.name;
    titleLine.append(rName);

    let tagText = '';
    if (item.kind === 'subscription') {
      tagText = item.subscriptionHost ? `订阅 · ${item.subscriptionHost}` : '节点订阅';
    } else if (item.kind === 'ai') {
      tagText = item.aiProviderLabel || item.aiProvider || 'AI';
    } else if (item.isCustomKind) {
      tagText = item.kindLabel || item.kind;
    } else if (item.external) {
      tagText = item.external.sourceName || item.external.sourceId;
    }
    if (tagText) {
      const tag = doc.createElement('span');
      tag.className = 'sm-overview-tag';
      tag.textContent = tagText;
      titleLine.append(tag);
    }

    const rSub = doc.createElement('div');
    rSub.className = 'sm-overview-sub';
    const datePart =
      item.expireDate ||
      (item.subscription?.neverExpires
        ? '长期有效'
        : item.kind === 'ai'
          ? item.aiProviderLabel || 'AI 订阅'
          : item.isCustomKind
            ? item.kindLabel || item.kind
            : '未设日期');
    const chDesc = describeItemChannels(item, notifyState);
    const chPart = chDesc.missing
      ? `渠道异常：${chDesc.text}`
      : Array.isArray(item.notifyProfiles) && item.notifyProfiles.length > 0
        ? `渠道：${chDesc.text}`
        : '';
    rSub.textContent = [
      datePart,
      item.traffic?.compactText || item.ai?.compactText || item.hero?.compact,
      item.external ? `${item.external.sourceName || item.external.sourceId}${item.external.stale ? '（缓存）' : ''}` : '',
      !item.external || item.cycleMonths > 0 ? item.cycleLabel : '',
      item.price,
      chPart,
    ]
      .filter(Boolean)
      .join(' · ');

    rSub.title = rSub.textContent;
    main.append(titleLine, rSub);
    lead.append(icon, main);

    if (!item.enabled) {
      const disabledBadge = doc.createElement('span');
      disabledBadge.className = 'sm-disabled-badge';
      disabledBadge.textContent = '已停用';
      hitBtn.append(lead, disabledBadge);
    } else {
      const right = doc.createElement('span');
      right.className = 'sm-overview-right';
      right.textContent = countdownParts(item).compact;
      right.title = item.statusText;
      hitBtn.append(lead, right);
    }

    const actions = doc.createElement('div');
    actions.className = 'sm-overview-actions';

    const switchBtn = doc.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = `sm-row-switch${item.enabled ? ' is-on' : ''}`;
    switchBtn.setAttribute('role', 'switch');
    switchBtn.setAttribute('aria-checked', String(item.enabled));
    switchBtn.setAttribute('aria-label', item.enabled ? `停用 ${item.name}` : `启用 ${item.name}`);
    switchBtn.title = item.enabled ? '点击停用' : '点击启用';
    switchBtn.disabled = consoleBusy;
    const thumb = doc.createElement('span');
    thumb.className = 'sm-row-switch-thumb';
    switchBtn.append(thumb);
    switchBtn.addEventListener('click', () => {
      void toggleItemEnabled(item);
    });

    const editBtn = doc.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'sm-row-act-btn';
    editBtn.textContent = item.external ? '配置' : '编辑';
    editBtn.disabled = consoleBusy;
    editBtn.addEventListener('click', () => {
      openConsole({ view: 'editor', item });
    });

    actions.append(switchBtn, editBtn);
    row.append(hitBtn, actions);
    return row;
  }

  function populateConsoleList(listWrap, allItems) {
    const doc = listWrap.ownerDocument;
    listWrap.replaceChildren();

    const notifyState = getNotifyState();
    const query = consoleSearch.trim().toLowerCase();
    const filtered = allItems.filter(item => {
      if (!matchesStatusFilter(item, consoleFilterStatus)) return false;
      if (query) {
        const chQuery = Array.isArray(item.notifyProfiles) ? item.notifyProfiles.join(' ') : '';
        const kindQuery =
          item.kind === 'subscription'
            ? `节点订阅 ${item.subscriptionHost || ''} ${item.subscriptionUrl || ''}`
            : item.kind === 'ai'
              ? `AI 订阅 ${item.aiProviderLabel || ''} ${item.aiProvider || ''} ${item.ai?.currency || ''} ${item.aiApiKey || ''}`
              : `${item.kindLabel || ''} ${item.badge || ''}`;
        const extQuery = item.external
          ? `${item.external.sourceName || ''} ${item.external.sourceId || ''} ${item.external.sourcePluginId || ''}`
          : '';
        const fieldsQuery = Array.isArray(item.fields)
          ? item.fields.map(f => `${f.label || ''} ${f.value || ''}`).join(' ')
          : '';
        const hay = `${item.name}\n${item.price}\n${item.note}\n${item.cycleLabel}\n${chQuery}\n${kindQuery}\n${extQuery}\n${fieldsQuery}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    if (allItems.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'sm-empty-body';
      const p = doc.createElement('p');
      p.textContent = '监控台暂无任何监控项目。点击下方按钮添加你的第一个 VPS、订阅、域名或会员到期监控。';
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'sm-btn sm-btn-primary';
      btn.textContent = '+ 新建第一个监控项';
      btn.addEventListener('click', () => {
        openConsole({ view: 'editor', item: null });
      });
      empty.append(p, btn);
      listWrap.append(empty);
      return;
    }

    if (filtered.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'sm-empty-body';
      const p = doc.createElement('p');
      p.textContent = '没有符合当前筛选条件的监控项。';
      const resetBtn = doc.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'sm-btn sm-btn-sm';
      resetBtn.textContent = '清除筛选';
      resetBtn.addEventListener('click', () => {
        consoleFilterStatus = 'all';
        consoleSearch = '';
        renderConsole({ preserveEditor: false, resetScroll: true });
      });
      empty.append(p, resetBtn);
      listWrap.append(empty);
      return;
    }

    const enabledItems = filtered.filter(it => it.enabled);
    const disabledItems = filtered.filter(it => !it.enabled);
    const showGroupHeads = enabledItems.length > 0 && disabledItems.length > 0;

    if (enabledItems.length > 0) {
      if (showGroupHeads) {
        const secHead = doc.createElement('div');
        secHead.className = 'sm-list-section-head';
        secHead.textContent = `启用中 · ${enabledItems.length}`;
        listWrap.append(secHead);
      }
      for (const item of enabledItems) {
        listWrap.append(buildOverviewRow(doc, item, notifyState));
      }
    }

    if (disabledItems.length > 0) {
      if (showGroupHeads) {
        const secHead = doc.createElement('div');
        secHead.className = 'sm-list-section-head is-disabled';
        secHead.textContent = `已停用 · ${disabledItems.length}`;
        listWrap.append(secHead);
      }
      for (const item of disabledItems) {
        listWrap.append(buildOverviewRow(doc, item, notifyState));
      }
    }
  }

  function renderConsoleDetailView(evaluated) {
    const item = evaluated.items.find(it => it.id === consoleDetailId) || null;
    if (!item) {
      consoleView = 'list';
      consoleDetailId = null;
      renderConsoleListView(evaluated);
      return;
    }

    const doc = consoleBodyEl.ownerDocument;
    consoleBodyEl.replaceChildren();
    consoleBodyEl.dataset.view = 'detail';

    const wrap = doc.createElement('div');
    wrap.className = 'sm-detail-wrap';
    wrap.dataset.status = item.status;

    const head = doc.createElement('div');
    head.className = 'sm-detail-head';

    const headMain = doc.createElement('div');
    headMain.className = 'sm-detail-head-main';

    const badges = doc.createElement('div');
    badges.className = 'sm-stage-badges';
    if (!item.enabled) {
      const disabledPill = doc.createElement('span');
      disabledPill.className = 'sm-pill is-disabled';
      disabledPill.textContent = '已停用';
      badges.append(disabledPill);
    } else {
      const statusPill = doc.createElement('span');
      statusPill.className = 'sm-pill sm-pill-tone';
      const dot = doc.createElement('i');
      dot.className = 'sm-dot';
      statusPill.append(dot, doc.createTextNode(statusBadgeText(item.status)));
      badges.append(statusPill);
    }

    if (item.kind === 'subscription') {
      const kindPill = doc.createElement('span');
      kindPill.className = 'sm-pill';
      kindPill.textContent = item.subscriptionHost ? `节点订阅 · ${item.subscriptionHost}` : '节点订阅';
      badges.append(kindPill);
    } else if (item.kind === 'ai') {
      const kindPill = doc.createElement('span');
      kindPill.className = 'sm-pill';
      kindPill.textContent = `AI · ${item.aiProviderLabel || item.aiProvider}`;
      badges.append(kindPill);
    } else if (item.isCustomKind) {
      const kindPill = doc.createElement('span');
      kindPill.className = 'sm-pill';
      kindPill.textContent = item.kindLabel || item.kind;
      badges.append(kindPill);
    }

    if (item.external) {
      const srcPill = doc.createElement('span');
      srcPill.className = 'sm-pill';
      srcPill.textContent = `来源 · ${item.external.sourceName || item.external.sourceId}${item.external.stale ? '（离线缓存）' : ''}`;
      badges.append(srcPill);
    }

    if (!item.external || item.cycleMonths > 0) {
      const cyclePill = doc.createElement('span');
      cyclePill.className = 'sm-pill';
      cyclePill.textContent = item.cycleLabel;
      badges.append(cyclePill);
    }

    const titleRow = doc.createElement('div');
    titleRow.className = 'sm-detail-title-row';

    const backBtn = doc.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'sm-icon-btn';
    backBtn.textContent = '← 返回总览';
    backBtn.disabled = consoleBusy;
    backBtn.addEventListener('click', () => {
      clearConfirmDelete();
      consoleView = 'list';
      consoleDetailId = null;
      renderConsole({ preserveEditor: false, resetScroll: true });
    });

    const title = doc.createElement('h3');
    title.className = 'sm-detail-title';
    title.textContent = item.name;

    titleRow.append(backBtn, title);
    headMain.append(titleRow, badges);
    head.append(headMain);
    wrap.append(head);

    if (!item.enabled) {
      const banner = doc.createElement('div');
      banner.className = 'sm-disabled-banner';
      const msg = doc.createElement('span');
      msg.textContent = '该监控项当前已停用，不参与首页台前调度展示与后台提醒。';
      const enableBtn = doc.createElement('button');
      enableBtn.type = 'button';
      enableBtn.className = 'sm-btn sm-btn-sm sm-btn-primary';
      enableBtn.textContent = '立即启用';
      enableBtn.disabled = consoleBusy;
      enableBtn.addEventListener('click', () => {
        void toggleItemEnabled(item);
      });
      banner.append(msg, enableBtn);
      wrap.append(banner);
    }

    const detailBody = doc.createElement('div');
    detailBody.className = 'sm-detail-body';
    renderItemDetailBody(doc, detailBody, item);
    wrap.append(detailBody);

    const actionsRow = doc.createElement('div');
    actionsRow.className = 'sm-detail-actions';

    const leftBtns = doc.createElement('div');
    leftBtns.className = 'sm-btn-group';
    appendItemPrimaryActions(doc, leftBtns, item, { small: true });

    const rightBtns = doc.createElement('div');
    rightBtns.className = 'sm-btn-group';

    const toggleBtn = doc.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'sm-btn sm-btn-sm';
    toggleBtn.textContent = item.enabled ? '停用' : '启用';
    toggleBtn.disabled = consoleBusy;
    toggleBtn.addEventListener('click', () => {
      void toggleItemEnabled(item);
    });
    rightBtns.append(toggleBtn);

    const editBtn = doc.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'sm-btn sm-btn-sm';
    editBtn.textContent = item.external ? '通知配置' : '编辑';
    editBtn.disabled = consoleBusy;
    editBtn.addEventListener('click', () => {
      openConsole({ view: 'editor', item, returnToDetailId: item.id });
    });
    rightBtns.append(editBtn);

    if (!item.external || item.external.persisted || item.external.stale) {
      const isConfirming = confirmDeleteId === item.id;
      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'sm-btn sm-btn-sm sm-btn-danger';
      delBtn.textContent = isConfirming ? '确认删除？' : '删除';
      delBtn.disabled = consoleBusy;
      delBtn.addEventListener('click', () => {
        if (confirmDeleteId === item.id) {
          clearConfirmDelete();
          void deleteItemById(item.id);
        } else {
          armConfirmDelete(item.id);
          renderConsole({ preserveEditor: true });
        }
      });
      rightBtns.append(delBtn);
    }

    actionsRow.append(leftBtns, rightBtns);
    wrap.append(actionsRow);
    consoleBodyEl.append(wrap);
  }

  function populateEditorChannelPicker(pickerEl, draft) {
    if (!pickerEl) return;
    const doc = pickerEl.ownerDocument;
    pickerEl.replaceChildren();

    if (!Array.isArray(draft.notifyProfiles)) {
      draft.notifyProfiles = [];
    }

    const notifyState = getNotifyState();
    const selected = draft.notifyProfiles;
    const selectedSet = new Set(selected);
    const knownIds = new Set(notifyState.channels.map(ch => ch.id));
    const canValidateKnown = notifyState.extNotifyChannelsReadable || notifyState.channels.length > 0;

    const pills = doc.createElement('div');
    pills.className = 'sm-channel-pills';

    const effectiveDefault = notifyState.defaultProfile || notifyState.extNotifyDefaultProfile || '';
    const defaultBtn = doc.createElement('button');
    defaultBtn.type = 'button';
    defaultBtn.className = `sm-channel-pill${selected.length === 0 ? ' is-selected' : ''}`;
    defaultBtn.setAttribute('aria-pressed', String(selected.length === 0));
    defaultBtn.dataset.channelOption = '__default__';
    defaultBtn.textContent = effectiveDefault ? `跟随默认（${effectiveDefault}）` : '跟随默认';
    defaultBtn.addEventListener('click', () => {
      draft.notifyProfiles = [];
      populateEditorChannelPicker(pickerEl, draft);
    });
    pills.append(defaultBtn);

    for (const ch of notifyState.channels) {
      const isSelected = selectedSet.has(ch.id);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `sm-channel-pill${isSelected ? ' is-selected' : ''}${ch.available === false ? ' is-warn' : ''}`;
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.dataset.channelOption = ch.id;

      const nameSpan = doc.createElement('span');
      nameSpan.textContent = ch.id;
      const subSpan = doc.createElement('span');
      subSpan.className = 'sm-channel-pill-sub';
      subSpan.textContent = ch.available === false ? `${ch.presetLabel} · 扩展未启用` : ch.presetLabel;

      btn.append(nameSpan, subSpan);
      btn.addEventListener('click', () => {
        const current = Array.isArray(draft.notifyProfiles) ? draft.notifyProfiles : [];
        if (current.includes(ch.id)) {
          draft.notifyProfiles = current.filter(id => id !== ch.id);
        } else {
          draft.notifyProfiles = [...current, ch.id];
        }
        populateEditorChannelPicker(pickerEl, draft);
      });
      pills.append(btn);
    }

    for (const savedId of selected) {
      if (knownIds.has(savedId)) continue;
      const missingBtn = doc.createElement('button');
      missingBtn.type = 'button';
      missingBtn.className = `sm-channel-pill is-selected${canValidateKnown ? ' is-missing' : ''}`;
      missingBtn.setAttribute('aria-pressed', 'true');
      missingBtn.dataset.channelOption = savedId;
      missingBtn.textContent = canValidateKnown ? `${savedId}（未找到） ×` : `${savedId}（已选） ×`;
      missingBtn.addEventListener('click', () => {
        draft.notifyProfiles = (draft.notifyProfiles || []).filter(id => id !== savedId);
        populateEditorChannelPicker(pickerEl, draft);
      });
      pills.append(missingBtn);
    }

    pickerEl.append(pills);

    if (!notifyState.hasSummary || !notifyState.extNotifyAvailable || !notifyState.extNotifyChannelsReadable || notifyState.channels.length === 0) {
      const note = doc.createElement('div');
      note.className = 'sm-channel-empty-note';

      const textSpan = doc.createElement('span');
      if (!notifyState.hasSummary) {
        textSpan.textContent = '正在读取通知插件已配置的渠道列表…';
      } else if (!notifyState.extNotifyAvailable) {
        textSpan.textContent = '尚未检测到「通知」插件或未开启后端发送，暂时无法读取可选渠道。';
      } else if (!notifyState.extNotifyChannelsReadable) {
        textSpan.textContent = '当前「通知」插件版本无法读取渠道列表（请升级至 2.2.0+），目前会使用默认渠道。';
      } else {
        textSpan.textContent = '「通知」插件中还没有任何已配置的发送渠道，请先添加目标渠道。';
      }

      const btnGroup = doc.createElement('div');
      btnGroup.className = 'sm-btn-group';

      const reloadBtn = doc.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'sm-btn sm-btn-sm';
      reloadBtn.textContent = refreshing ? '读取中…' : '重新读取';
      reloadBtn.disabled = refreshing;
      reloadBtn.addEventListener('click', () => {
        void fetchSummary({ silent: false });
      });

      const goNotifyBtn = doc.createElement('button');
      goNotifyBtn.type = 'button';
      goNotifyBtn.className = 'sm-btn sm-btn-sm';
      goNotifyBtn.textContent = '前往通知插件配置';
      goNotifyBtn.addEventListener('click', () => {
        currentCtx?.openSettings?.('plugin-settings', { pluginId: 'ext-notify' });
      });

      btnGroup.append(reloadBtn, goNotifyBtn);
      note.append(textSpan, btnGroup);
      pickerEl.append(note);
    }
  }

  function syncEditorChannelPicker() {
    if (!consoleOpen || consoleView !== 'editor' || !consoleBodyEl || !consoleDraft) return;
    const pickerEl = consoleBodyEl.querySelector?.('[data-role="editor-channel-picker"]');
    if (pickerEl) {
      populateEditorChannelPicker(pickerEl, consoleDraft);
    }
  }

  function renderConsoleEditorView() {
    const doc = consoleBodyEl.ownerDocument;
    consoleBodyEl.replaceChildren();
    consoleBodyEl.dataset.view = 'editor';

    const draft = consoleDraft || emptyDraft(null);
    consoleDraft = draft;
    const isEdit = Boolean(consoleEditingId);

    const head = doc.createElement('div');
    head.className = 'sm-editor-head';
    const titleWrap = doc.createElement('div');
    titleWrap.className = 'sm-editor-title-wrap';
    const backBtn = doc.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'sm-icon-btn';
    backBtn.textContent = consoleReturnToDetailId ? '← 返回详情' : '← 返回总览';
    backBtn.disabled = consoleBusy;
    backBtn.addEventListener('click', () => {
      exitEditorView();
      renderConsole({ preserveEditor: false, resetScroll: true });
    });

    const heading = doc.createElement('h3');
    heading.className = 'sm-editor-title';
    heading.textContent = draft.external ? '配置外部监控项' : isEdit ? '编辑监控项' : '新建监控项';
    titleWrap.append(backBtn, heading);
    head.append(titleWrap);

    const form = doc.createElement('form');
    form.className = 'sm-console-form';
    form.noValidate = true;

    const makeField = (labelText, { required = false, full = false, hint = '' } = {}) => {
      const wrap = doc.createElement('div');
      wrap.className = `sm-form-field${full ? ' is-full' : ''}`;
      const label = doc.createElement('label');
      label.className = 'sm-form-label';
      label.append(doc.createTextNode(labelText));
      if (required) {
        const star = doc.createElement('i');
        star.textContent = '*';
        label.append(star);
      }
      wrap.append(label);
      const attachHint = () => {
        if (hint) {
          const hintEl = doc.createElement('span');
          hintEl.className = 'sm-form-hint';
          hintEl.textContent = hint;
          wrap.append(hintEl);
        }
      };
      return { wrap, label, attachHint };
    };

    if (draft.external) {
      const infoBox = doc.createElement('div');
      infoBox.className = 'sm-sub-preview';
      infoBox.dataset.tone = draft.external.stale ? 'warn' : 'ok';
      const infoLines = [
        `名称：${draft.name || draft.id}`,
        `类型：${draft.kindLabel || draft.kind}`,
        `来源：${draft.external.sourceName || draft.external.sourceId}${draft.external.stale ? '（来源插件当前未活跃，展示离线缓存）' : ''}`,
        draft.statusText ? `当前状态：${draft.statusText}` : '',
        draft.expireDate ? `到期日期：${draft.expireDate}` : '',
      ].filter(Boolean);
      for (const line of infoLines) {
        const span = doc.createElement('span');
        span.textContent = line;
        infoBox.append(span);
      }
      if (draft.external.sourcePluginId) {
        const srcRow = doc.createElement('div');
        srcRow.style.marginTop = '4px';
        const srcSettingsBtn = doc.createElement('button');
        srcSettingsBtn.type = 'button';
        srcSettingsBtn.className = 'sm-btn sm-btn-sm';
        srcSettingsBtn.textContent = '前往来源插件设置';
        srcSettingsBtn.addEventListener('click', () => {
          currentCtx?.openSettings?.('plugin-settings', { pluginId: draft.external.sourcePluginId });
        });
        srcRow.append(srcSettingsBtn);
        infoBox.append(srcRow);
      }
      form.append(infoBox);

      const grid = doc.createElement('div');
      grid.className = 'sm-form-grid';

      const channelField = makeField('通知渠道', {
        full: true,
        hint: '可为该外部监控项单独指定 1 个或多个发送渠道；选择「跟随默认」则使用监控台顶部设置的默认渠道。',
      });
      const channelPicker = doc.createElement('div');
      channelPicker.className = 'sm-channel-picker';
      channelPicker.dataset.role = 'editor-channel-picker';
      populateEditorChannelPicker(channelPicker, draft);
      channelField.wrap.append(channelPicker);
      channelField.attachHint();
      grid.append(channelField.wrap);

      if (draft.expireDate) {
        const remindField = makeField('提前提醒天数', {
          full: true,
          hint: `留空则继承全局默认（${getDefaultRemindDays().join(', ')} 天）`,
        });
        const remindInput = doc.createElement('input');
        remindInput.type = 'text';
        remindInput.className = 'sm-input';
        remindInput.name = 'remindDays';
        remindInput.placeholder = '例如 30, 7, 1';
        remindInput.value = draft.remindDays;
        remindInput.addEventListener('input', () => {
          draft.remindDays = remindInput.value;
        });
        remindField.wrap.append(remindInput);
        remindField.attachHint();
        grid.append(remindField.wrap);
      }

      const enabledField = doc.createElement('div');
      enabledField.className = 'sm-form-field is-full';
      const switchLabel = doc.createElement('label');
      switchLabel.className = 'sm-switch-row';
      const enabledInput = doc.createElement('input');
      enabledInput.type = 'checkbox';
      enabledInput.name = 'enabled';
      enabledInput.checked = draft.enabled !== false;
      enabledInput.addEventListener('change', () => {
        draft.enabled = enabledInput.checked;
      });
      switchLabel.append(enabledInput, doc.createTextNode('启用该监控项（参与首页展示与后台到期提醒）'));
      enabledField.append(switchLabel);
      grid.append(enabledField);
      form.append(grid);

      const errBanner = doc.createElement('div');
      errBanner.className = 'sm-form-error';
      errBanner.setAttribute('role', 'alert');
      errBanner.hidden = !consoleError;
      errBanner.textContent = consoleError || '';
      form.append(errBanner);

      const foot = doc.createElement('div');
      foot.className = 'sm-editor-foot';
      const leftGroup = doc.createElement('div');
      leftGroup.className = 'sm-btn-group';
      if (draft.external.persisted || draft.external.stale) {
        const isConfirming = confirmDeleteId === consoleEditingId;
        const delBtn = doc.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'sm-btn sm-btn-danger';
        delBtn.textContent = isConfirming ? '确认删除此项？' : '删除缓存项';
        delBtn.disabled = consoleBusy;
        delBtn.addEventListener('click', () => {
          if (confirmDeleteId === consoleEditingId) {
            clearConfirmDelete();
            void deleteItemById(consoleEditingId);
          } else {
            armConfirmDelete(consoleEditingId);
            delBtn.textContent = '确认删除此项？';
          }
        });
        leftGroup.append(delBtn);
      }

      const rightGroup = doc.createElement('div');
      rightGroup.className = 'sm-btn-group';
      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'sm-btn';
      cancelBtn.textContent = '取消';
      cancelBtn.disabled = consoleBusy;
      cancelBtn.addEventListener('click', () => {
        exitEditorView();
        renderConsole({ preserveEditor: false, resetScroll: true });
      });

      const submitBtn = doc.createElement('button');
      submitBtn.type = 'submit';
      submitBtn.className = 'sm-btn sm-btn-primary';
      submitBtn.disabled = consoleBusy;
      submitBtn.textContent = consoleBusy ? '保存中…' : '保存配置';

      rightGroup.append(cancelBtn, submitBtn);
      foot.append(leftGroup, rightGroup);
      form.append(foot);

      form.addEventListener('submit', event => {
        event.preventDefault();
        void saveItemDraft({
          ...draft,
          ...(consoleEditingId ? { id: consoleEditingId } : {}),
        });
      });

      consoleBodyEl.append(head, form);
      return;
    }

    const kindSwitch = doc.createElement('div');
    kindSwitch.className = 'sm-kind-switch';
    kindSwitch.setAttribute('role', 'tablist');
    kindSwitch.setAttribute('aria-label', '监控类型');
    const isSub = draft.kind === 'subscription';
    const isAi = draft.kind === 'ai';
    for (const [kindVal, kindLabel] of [
      ['manual', '手动到期'],
      ['subscription', '机场 / 节点订阅'],
      ['ai', 'AI 订阅'],
    ]) {
      const kBtn = doc.createElement('button');
      kBtn.type = 'button';
      kBtn.className = `sm-kind-btn${(draft.kind || 'manual') === kindVal ? ' is-active' : ''}`;
      kBtn.setAttribute('role', 'tab');
      kBtn.setAttribute('aria-selected', String((draft.kind || 'manual') === kindVal));
      kBtn.append(consoleGlyph(doc, kindVal), kindLabel);
      kBtn.disabled = consoleBusy || consoleParseBusy;
      kBtn.addEventListener('click', () => {
        if ((draft.kind || 'manual') === kindVal) return;
        draft.kind = kindVal;
        if (kindVal === 'ai' && !isEdit && draft.cycle === 'monthly') {
          draft.cycle = 'none';
        }
        consoleError = '';
        consoleParsePreview = null;
        renderConsole({ preserveEditor: false, resetScroll: true });
      });
      kindSwitch.append(kBtn);
    }
    form.append(kindSwitch);

    const grid = doc.createElement('div');
    grid.className = 'sm-form-grid';

    if (isSub) {
      const subUrlRequired = !(draft.id && draft.hasSubscriptionUrl && !draft.subscriptionUrlLoaded);
      const subUrlHint = '支持 Clash / V2Ray 等标准订阅链接，支持查看与直接修改；通知消息中不会输出原始订阅链接。';
      const subUrlField = makeField('订阅链接', {
        required: subUrlRequired,
        full: true,
        hint: subUrlHint,
      });
      const subRow = doc.createElement('div');
      subRow.className = 'sm-sub-url-row';
      const subUrlInput = doc.createElement('input');
      subUrlInput.type = 'url';
      subUrlInput.spellcheck = false;
      subUrlInput.className = 'sm-input';
      subUrlInput.name = 'subscriptionUrl';
      subUrlInput.required = subUrlRequired;
      subUrlInput.placeholder = 'https://example.com/api/v1/client/subscribe?token=…';
      subUrlInput.value = draft.subscriptionUrl || '';
      subUrlInput.addEventListener('input', () => {
        draft.subscriptionUrl = subUrlInput.value;
        draft.parsedSubscription = null;
      });
      const copySubBtn = doc.createElement('button');
      copySubBtn.type = 'button';
      copySubBtn.className = 'sm-btn sm-btn-sm';
      copySubBtn.textContent = '复制';
      copySubBtn.disabled = consoleBusy;
      copySubBtn.addEventListener('click', () => {
        void copyToClipboard(subUrlInput.value, '订阅链接');
      });
      const parseBtn = doc.createElement('button');
      parseBtn.type = 'button';
      parseBtn.className = 'sm-btn sm-btn-sm';
      parseBtn.textContent = consoleParseBusy ? '读取中…' : '读取订阅信息';
      parseBtn.disabled = consoleParseBusy || consoleBusy;
      parseBtn.addEventListener('click', () => {
        void parseSubscriptionDraft(draft);
      });
      subRow.append(subUrlInput, copySubBtn, parseBtn);
      subUrlField.wrap.append(subRow);
      subUrlField.attachHint();

      if (consoleParsePreview && Array.isArray(consoleParsePreview.lines) && consoleParsePreview.lines.length > 0) {
        const previewEl = doc.createElement('div');
        previewEl.className = 'sm-sub-preview';
        previewEl.dataset.tone = consoleParsePreview.tone === 'warn' ? 'warn' : 'ok';
        for (const line of consoleParsePreview.lines) {
          const span = doc.createElement('span');
          span.textContent = line;
          previewEl.append(span);
        }
        subUrlField.wrap.append(previewEl);
      }

      grid.append(subUrlField.wrap);
    }

    if (isAi) {
      const aiProvidersMap = getAiProvidersMap();
      const currentProviderId = Object.hasOwn(aiProvidersMap, draft.aiProvider)
        ? draft.aiProvider
        : 'deepseek';
      draft.aiProvider = currentProviderId;
      const providerSpec = aiProvidersMap[currentProviderId] || AI_PROVIDERS.deepseek;

      const providerField = makeField('AI 平台', {
        required: true,
        full: true,
        hint: providerSpec.description || '',
      });
      const providerPills = doc.createElement('div');
      providerPills.className = 'sm-provider-pills';
      for (const spec of Object.values(aiProvidersMap)) {
        const isSelected = currentProviderId === spec.id;
        const pBtn = doc.createElement('button');
        pBtn.type = 'button';
        pBtn.className = `sm-channel-pill${isSelected ? ' is-selected' : ''}`;
        pBtn.setAttribute('aria-pressed', String(isSelected));
        pBtn.disabled = consoleBusy || consoleParseBusy;

        const nameSpan = doc.createElement('span');
        nameSpan.textContent = spec.label;
        const modeSpan = doc.createElement('span');
        modeSpan.className = 'sm-channel-pill-sub';
        modeSpan.textContent = spec.modeTag || (spec.mode === 'quota' ? '配额监控' : '按量余额');
        pBtn.append(nameSpan, modeSpan);

        pBtn.addEventListener('click', () => {
          if (draft.aiProvider === spec.id) return;
          draft.aiProvider = spec.id;
          draft.parsedAi = null;
          consoleParsePreview = null;
          consoleError = '';
          renderConsole({ preserveEditor: false, resetScroll: true });
        });
        providerPills.append(pBtn);
      }
      providerField.wrap.append(providerPills);
      providerField.attachHint();
      grid.append(providerField.wrap);

      const keyRequired = !(draft.id && draft.hasAiApiKey && !draft.aiApiKeyLoaded);
      const keyHint = '用于定时查询平台余额或配额，支持明文查看与直接修改；通知消息中不会输出 API Key。';
      const keyField = makeField('API Key', {
        required: keyRequired,
        full: true,
        hint: keyHint,
      });
      const keyRow = doc.createElement('div');
      keyRow.className = 'sm-sub-url-row';
      const keyInput = doc.createElement('input');
      keyInput.type = 'text';
      keyInput.spellcheck = false;
      keyInput.autocomplete = 'off';
      keyInput.className = 'sm-input';
      keyInput.name = 'aiApiKey';
      keyInput.required = keyRequired;
      keyInput.placeholder = providerSpec.keyPlaceholder;
      keyInput.value = draft.aiApiKey || '';
      keyInput.addEventListener('input', () => {
        draft.aiApiKey = keyInput.value;
        draft.parsedAi = null;
      });
      const copyKeyBtn = doc.createElement('button');
      copyKeyBtn.type = 'button';
      copyKeyBtn.className = 'sm-btn sm-btn-sm';
      copyKeyBtn.textContent = '复制';
      copyKeyBtn.disabled = consoleBusy;
      copyKeyBtn.addEventListener('click', () => {
        void copyToClipboard(keyInput.value, 'API Key');
      });
      const parseAiBtn = doc.createElement('button');
      parseAiBtn.type = 'button';
      parseAiBtn.className = 'sm-btn sm-btn-sm';
      parseAiBtn.textContent = consoleParseBusy ? '读取中…' : '读取账号信息';
      parseAiBtn.disabled = consoleParseBusy || consoleBusy;
      parseAiBtn.addEventListener('click', () => {
        void parseAiDraft(draft);
      });
      keyRow.append(keyInput, copyKeyBtn, parseAiBtn);
      keyField.wrap.append(keyRow);
      keyField.attachHint();

      if (consoleParsePreview && Array.isArray(consoleParsePreview.lines) && consoleParsePreview.lines.length > 0) {
        const previewEl = doc.createElement('div');
        previewEl.className = 'sm-sub-preview';
        previewEl.dataset.tone = consoleParsePreview.tone === 'warn' ? 'warn' : 'ok';
        for (const line of consoleParsePreview.lines) {
          const span = doc.createElement('span');
          span.textContent = line;
          previewEl.append(span);
        }
        keyField.wrap.append(previewEl);
      }
      grid.append(keyField.wrap);
    }

    const sectionTitle = text => {
      const title = doc.createElement('h4');
      title.className = 'sm-form-section';
      title.textContent = text;
      grid.append(title);
    };

    sectionTitle('基本信息');
    const nameField = makeField('名称', { required: true, full: true });
    const nameInput = doc.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'sm-input';
    nameInput.name = 'name';
    nameInput.required = true;
    nameInput.placeholder = isSub
      ? '例如 主力机场 / IEPL 专线（读取订阅后可自动预填）'
      : isAi
        ? '例如 DeepSeek 主力账号 / OpenCode Go（读取后可自动预填）'
        : '例如 香港 VPS / Claude Pro / 主域名';
    nameInput.value = draft.name;
    nameInput.addEventListener('input', () => {
      draft.name = nameInput.value;
    });
    nameField.wrap.append(nameInput);
    grid.append(nameField.wrap);

    // Expire Date + quick shift buttons
    const dateField = makeField('到期日期', {
      full: true,
      required: !isSub && !isAi,
      hint: isSub ? '自动同步；按量不限时套餐可留空' : isAi ? '可选；按余额/配额监控时可留空' : '',
    });
    const dateRow = doc.createElement('div');
    dateRow.className = 'sm-date-row';
    const dateInput = doc.createElement('input');
    dateInput.type = 'date';
    dateInput.className = 'sm-input';
    dateInput.name = 'expireDate';
    dateInput.required = !isSub && !isAi;
    dateInput.value = draft.expireDate;
    dateInput.addEventListener('input', () => {
      draft.expireDate = dateInput.value;
    });
    dateRow.append(dateInput);

    for (const [months, label] of [[1, '+1月'], [3, '+3月'], [12, '+1年']]) {
      const qBtn = doc.createElement('button');
      qBtn.type = 'button';
      qBtn.className = 'sm-quick-btn';
      qBtn.textContent = label;
      qBtn.addEventListener('click', () => {
        const base = parseCalendarDate(dateInput.value) || formatLocalDate();
        const shifted = shiftCalendarMonths(base, months);
        draft.expireDate = shifted.key;
        dateInput.value = shifted.key;
      });
      dateRow.append(qBtn);
    }
    dateField.wrap.append(dateRow);
    dateField.attachHint();
    grid.append(dateField.wrap);

    // Cycle
    const cycleField = makeField('续费周期');
    const cycleSelect = doc.createElement('select');
    cycleSelect.className = 'sm-select';
    cycleSelect.name = 'cycle';
    for (const [key, spec] of Object.entries(CYCLES)) {
      const opt = doc.createElement('option');
      opt.value = key;
      opt.textContent = spec.label;
      cycleSelect.append(opt);
    }
    cycleSelect.value = Object.hasOwn(CYCLES, draft.cycle) ? draft.cycle : 'monthly';
    cycleSelect.addEventListener('change', () => {
      draft.cycle = cycleSelect.value;
    });
    cycleField.wrap.append(cycleSelect);
    grid.append(cycleField.wrap);

    // Price
    const priceField = makeField('费用');
    const priceInput = doc.createElement('input');
    priceInput.type = 'text';
    priceInput.className = 'sm-input';
    priceInput.name = 'price';
    priceInput.placeholder = '可选，例如 $5/月 或 ¥68/年';
    priceInput.value = draft.price;
    priceInput.addEventListener('input', () => {
      draft.price = priceInput.value;
    });
    priceField.wrap.append(priceInput);
    grid.append(priceField.wrap);

    // Remind Days
    sectionTitle('提醒与通知');
    const remindField = makeField('提前提醒天数', {
      hint: `留空则继承全局默认（${getDefaultRemindDays().join(', ')} 天）`,
    });
    const remindInput = doc.createElement('input');
    remindInput.type = 'text';
    remindInput.className = 'sm-input';
    remindInput.name = 'remindDays';
    remindInput.placeholder = '例如 30, 7, 1';
    remindInput.value = draft.remindDays;
    remindInput.addEventListener('input', () => {
      draft.remindDays = remindInput.value;
    });
    remindField.wrap.append(remindInput);
    remindField.attachHint();
    grid.append(remindField.wrap);

    if (isSub) {
      const defaultPctList = getDefaultTrafficPercents().join(',');
      const trafficField = makeField('流量预警阈值（已用 %）', {
        hint: `留空继承全局默认（${defaultPctList}%）`,
      });
      const trafficInput = doc.createElement('input');
      trafficInput.type = 'text';
      trafficInput.className = 'sm-input';
      trafficInput.name = 'trafficRemindPercents';
      trafficInput.placeholder = `留空使用全局默认（${defaultPctList}）`;
      trafficInput.value = draft.trafficRemindPercents || '';
      trafficInput.addEventListener('input', () => {
        draft.trafficRemindPercents = trafficInput.value;
      });
      trafficField.wrap.append(trafficInput);
      trafficField.attachHint();
      grid.append(trafficField.wrap);

      const uaField = makeField('请求 User-Agent（可选）', {
        hint: `留空使用全局默认（${getDefaultUserAgent()}）`,
      });
      const uaInput = doc.createElement('input');
      uaInput.type = 'text';
      uaInput.className = 'sm-input';
      uaInput.name = 'subscriptionUserAgent';
      uaInput.placeholder = getDefaultUserAgent();
      uaInput.value = draft.subscriptionUserAgent || '';
      uaInput.addEventListener('input', () => {
        draft.subscriptionUserAgent = uaInput.value;
      });
      const uaPresets = doc.createElement('div');
      uaPresets.className = 'sm-ua-presets';
      for (const preset of SUBSCRIPTION_UA_PRESETS) {
        const pBtn = doc.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'sm-quick-btn';
        pBtn.textContent = preset.label;
        pBtn.addEventListener('click', () => {
          draft.subscriptionUserAgent = preset.value;
          uaInput.value = preset.value;
        });
        uaPresets.append(pBtn);
      }
      uaField.wrap.append(uaInput, uaPresets);
      uaField.attachHint();
      grid.append(uaField.wrap);
    }

    if (isAi) {
      const aiMode = getAiProviderSpecClient(draft.aiProvider)?.mode || 'balance';
      if (aiMode === 'balance') {
        const defaultBalList = getDefaultAiBalanceThresholds().join(',');
        const balField = makeField('低余额预警阈值', {
          full: true,
          hint: `留空继承全局默认（${defaultBalList}），支持小数，余额低于阈值或耗尽时告警。`,
        });
        const balInput = doc.createElement('input');
        balInput.type = 'text';
        balInput.className = 'sm-input';
        balInput.name = 'aiBalanceRemindThresholds';
        balInput.placeholder = `留空使用全局默认（${defaultBalList}）`;
        balInput.value = draft.aiBalanceRemindThresholds || '';
        balInput.addEventListener('input', () => {
          draft.aiBalanceRemindThresholds = balInput.value;
        });
        balField.wrap.append(balInput);
        balField.attachHint();
        grid.append(balField.wrap);
      } else {
        const defaultQuotaList = getDefaultAiQuotaPercents().join(',');
        const quotaField = makeField('配额预警阈值（已用 %）', {
          hint: `留空继承全局默认（${defaultQuotaList}%）`,
        });
        const quotaInput = doc.createElement('input');
        quotaInput.type = 'text';
        quotaInput.className = 'sm-input';
        quotaInput.name = 'aiQuotaRemindPercents';
        quotaInput.placeholder = `留空使用全局默认（${defaultQuotaList}）`;
        quotaInput.value = draft.aiQuotaRemindPercents || '';
        quotaInput.addEventListener('input', () => {
          draft.aiQuotaRemindPercents = quotaInput.value;
        });
        quotaField.wrap.append(quotaInput);
        quotaField.attachHint();
        grid.append(quotaField.wrap);

        const winField = makeField('配额告警推送窗口', {
          hint: '未单独勾选时默认仅推送「周 / 月」窗口告警（5小时窗口仍在卡片展示，避免高频提醒）。',
        });
        const winPills = doc.createElement('div');
        winPills.className = 'sm-window-pills';
        const selectedWins = Array.isArray(draft.aiQuotaAlertWindows) ? draft.aiQuotaAlertWindows : [];
        const renderWinPills = () => {
          winPills.replaceChildren();
          const cur = Array.isArray(draft.aiQuotaAlertWindows) ? draft.aiQuotaAlertWindows : [];
          const knownWinMap = draft.parsedAi?.windows || draft.aiWindows || {};
          const extraWinKeys = [
            ...Object.keys(knownWinMap),
            ...cur,
          ].filter((k, idx, arr) => !AI_QUOTA_WINDOW_ORDER.includes(k) && arr.indexOf(k) === idx);
          const allWinKeys =
            extraWinKeys.length > 0 && Object.keys(knownWinMap).length > 0 && !AI_QUOTA_WINDOW_ORDER.some(k => Object.hasOwn(knownWinMap, k))
              ? extraWinKeys
              : [...AI_QUOTA_WINDOW_ORDER, ...extraWinKeys];

          const defaultWinBtn = doc.createElement('button');
          defaultWinBtn.type = 'button';
          defaultWinBtn.className = `sm-channel-pill${cur.length === 0 ? ' is-selected' : ''}`;
          defaultWinBtn.setAttribute('aria-pressed', String(cur.length === 0));
          defaultWinBtn.textContent = extraWinKeys.length > 0 ? '默认' : '默认（周 / 月）';
          defaultWinBtn.addEventListener('click', () => {
            draft.aiQuotaAlertWindows = [];
            renderWinPills();
          });
          winPills.append(defaultWinBtn);

          for (const winKey of allWinKeys) {
            const isSel = cur.includes(winKey);
            const wBtn = doc.createElement('button');
            wBtn.type = 'button';
            wBtn.className = `sm-channel-pill${isSel ? ' is-selected' : ''}`;
            wBtn.setAttribute('aria-pressed', String(isSel));
            const winLabel = knownWinMap[winKey]?.label || AI_QUOTA_WINDOW_LABELS[winKey] || winKey;
            wBtn.textContent = AI_QUOTA_WINDOW_LABELS[winKey] ? `${winLabel}窗口` : winLabel;
            wBtn.addEventListener('click', () => {
              const base = Array.isArray(draft.aiQuotaAlertWindows) && draft.aiQuotaAlertWindows.length > 0
                ? [...draft.aiQuotaAlertWindows]
                : [...DEFAULT_AI_QUOTA_ALERT_WINDOWS];
              if (cur.length === 0) {
                draft.aiQuotaAlertWindows = base.includes(winKey)
                  ? base.filter(k => k !== winKey)
                  : [...base, winKey];
              } else if (cur.includes(winKey)) {
                draft.aiQuotaAlertWindows = cur.filter(k => k !== winKey);
              } else {
                draft.aiQuotaAlertWindows = allWinKeys.filter(
                  k => k === winKey || cur.includes(k),
                );
              }
              renderWinPills();
            });
            winPills.append(wBtn);
          }
        };
        void selectedWins;
        renderWinPills();
        winField.wrap.append(winPills);
        winField.attachHint();
        grid.append(winField.wrap);
      }
    }

    // Notify Channels Picker (full width)
    const channelField = makeField('通知渠道', {
      full: true,
      hint: '可为该监控项单独指定 1 个或多个发送渠道；选择「跟随默认」则使用监控台顶部设置的默认渠道。',
    });
    const channelPicker = doc.createElement('div');
    channelPicker.className = 'sm-channel-picker';
    channelPicker.dataset.role = 'editor-channel-picker';
    populateEditorChannelPicker(channelPicker, draft);
    channelField.wrap.append(channelPicker);
    channelField.attachHint();
    grid.append(channelField.wrap);

    // Renew URL
    sectionTitle('链接与备注');
    const urlField = makeField(isAi ? '控制台 / 充值链接' : '续费链接', { full: true });
    const urlInput = doc.createElement('input');
    urlInput.type = 'url';
    urlInput.className = 'sm-input';
    urlInput.name = 'renewUrl';
    urlInput.placeholder = '可选，https://…';
    urlInput.value = draft.renewUrl;
    urlInput.addEventListener('input', () => {
      draft.renewUrl = urlInput.value;
    });
    urlField.wrap.append(urlInput);
    grid.append(urlField.wrap);

    // Note
    const noteField = makeField('备注', { full: true });
    const noteInput = doc.createElement('textarea');
    noteInput.className = 'sm-textarea';
    noteInput.name = 'note';
    noteInput.rows = 2;
    noteInput.placeholder = '可选，账号、IP 或续费说明';
    noteInput.value = draft.note;
    noteInput.addEventListener('input', () => {
      draft.note = noteInput.value;
    });
    noteField.wrap.append(noteInput);
    grid.append(noteField.wrap);

    // Enabled switch
    const enabledField = doc.createElement('div');
    enabledField.className = 'sm-form-field is-full';
    const switchLabel = doc.createElement('label');
    switchLabel.className = 'sm-switch-row';
    const enabledInput = doc.createElement('input');
    enabledInput.type = 'checkbox';
    enabledInput.name = 'enabled';
    enabledInput.checked = draft.enabled !== false;
    enabledInput.addEventListener('change', () => {
      draft.enabled = enabledInput.checked;
    });
    switchLabel.append(enabledInput, doc.createTextNode('启用该监控项（参与首页展示与后台到期提醒）'));
    enabledField.append(switchLabel);
    grid.append(enabledField);

    form.append(grid);

    const errBanner = doc.createElement('div');
    errBanner.className = 'sm-form-error';
    errBanner.setAttribute('role', 'alert');
    errBanner.hidden = !consoleError;
    errBanner.textContent = consoleError || '';
    form.append(errBanner);

    const foot = doc.createElement('div');
    foot.className = 'sm-editor-foot';

    const leftGroup = doc.createElement('div');
    leftGroup.className = 'sm-btn-group';
    if (isEdit) {
      const isConfirming = confirmDeleteId === consoleEditingId;
      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'sm-btn sm-btn-danger';
      delBtn.textContent = isConfirming ? '确认删除此项？' : '删除此项';
      delBtn.disabled = consoleBusy;
      delBtn.addEventListener('click', () => {
        if (confirmDeleteId === consoleEditingId) {
          clearConfirmDelete();
          void deleteItemById(consoleEditingId);
        } else {
          armConfirmDelete(consoleEditingId);
          delBtn.textContent = '确认删除此项？';
        }
      });
      leftGroup.append(delBtn);
    }

    const rightGroup = doc.createElement('div');
    rightGroup.className = 'sm-btn-group';
    const cancelBtn = doc.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'sm-btn';
    cancelBtn.textContent = '取消';
    cancelBtn.disabled = consoleBusy;
    cancelBtn.addEventListener('click', () => {
      exitEditorView();
      renderConsole({ preserveEditor: false, resetScroll: true });
    });

    const submitBtn = doc.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'sm-btn sm-btn-primary';
    submitBtn.disabled = consoleBusy;
    submitBtn.textContent = consoleBusy ? '保存中…' : isEdit ? '保存修改' : '添加监控项';

    rightGroup.append(cancelBtn, submitBtn);
    foot.append(leftGroup, rightGroup);
    form.append(foot);

    form.addEventListener('submit', event => {
      event.preventDefault();
      void saveItemDraft({
        ...draft,
        ...(consoleEditingId ? { id: consoleEditingId } : {}),
      });
    });

    consoleBodyEl.append(head, form);
  }

  function renderConsole({ preserveEditor = false, resetScroll = false } = {}) {
    if (!consoleBackdropEl || !consoleOpen) return;
    const prevView = consoleBodyEl?.dataset?.view || '';
    const viewChanged = prevView !== consoleView;
    const evaluated = getEvaluated();
    renderConsoleHeader(evaluated);
    renderConsoleFooter();

    if (consoleView === 'editor') {
      if (preserveEditor && consoleBodyEl?.dataset?.view === 'editor') {
        syncEditorChannelPicker();
        if (resetScroll) resetConsoleScroll();
        return;
      }
      renderConsoleEditorView();
      if (viewChanged || resetScroll) resetConsoleScroll();
      return;
    }

    if (consoleView === 'detail') {
      renderConsoleDetailView(evaluated);
      if (viewChanged || resetScroll) resetConsoleScroll();
      return;
    }

    renderConsoleListView(evaluated);
    if (viewChanged || resetScroll) resetConsoleScroll();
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

    const leadStatus = evaluated.items.find(it => it.enabled)?.status || 'normal';
    if (grabberDotEl) {
      grabberDotEl.dataset.status = leadStatus;
    }

    renderLauncher(evaluated);
    renderStrip(slots, evaluated);
    renderStageCard(slots, evaluated);
    if (consoleOpen) {
      renderConsole({ preserveEditor: true });
    }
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
      grabberEl = grabber;
      grabber.type = 'button';
      grabber.className = 'sm-grabber';
      grabber.setAttribute('aria-label', '呼出到期监控卡片');
      grabber.setAttribute('aria-expanded', 'false');
      grabberDotEl = doc.createElement('span');
      grabberDotEl.className = 'sm-grabber-dot';
      grabber.append(grabberDotEl);
      sensorEl.append(grabber);

      dockEl = doc.createElement('div');
      dockEl.className = 'sm-dock';

      launcherSlotEl = doc.createElement('div');
      launcherSlotEl.className = 'sm-launcher-slot';

      launcherEl = doc.createElement('button');
      launcherEl.type = 'button';
      launcherEl.className = 'sm-console-launcher';
      launcherEl.setAttribute('aria-haspopup', 'dialog');
      launcherEl.setAttribute('aria-expanded', 'false');
      launcherDotEl = doc.createElement('span');
      launcherDotEl.className = 'sm-launcher-icon';
      launcherDotEl.append(createConsoleIcon(doc));
      const launcherLabel = doc.createElement('span');
      launcherLabel.className = 'sm-launcher-label';
      launcherLabel.textContent = '监控台';
      launcherBadgeEl = doc.createElement('span');
      launcherBadgeEl.className = 'sm-launcher-badge';
      launcherBadgeEl.textContent = '0';
      launcherEl.append(launcherDotEl, launcherLabel, launcherBadgeEl);
      launcherSlotEl.append(launcherEl);

      stripEl = doc.createElement('aside');
      stripEl.className = 'sm-strip';
      stripEl.setAttribute('aria-label', '到期监控台前调度列表');

      dockEl.append(launcherSlotEl, stripEl);

      stageWrapEl = doc.createElement('div');
      stageWrapEl.className = 'sm-stage-wrap';
      stageWrapEl.hidden = true;

      stageCardEl = doc.createElement('section');
      stageCardEl.className = 'sm-stage-card';
      stageCardEl.setAttribute('role', 'dialog');
      stageCardEl.setAttribute('aria-label', '到期监控详情');
      stageWrapEl.append(stageCardEl);

      consoleBackdropEl = doc.createElement('div');
      consoleBackdropEl.className = 'sm-console-backdrop';
      consoleBackdropEl.hidden = true;

      consoleDialogEl = doc.createElement('section');
      consoleDialogEl.className = 'sm-console-dialog';
      consoleDialogEl.setAttribute('role', 'dialog');
      consoleDialogEl.setAttribute('aria-modal', 'true');
      consoleDialogEl.setAttribute('aria-label', '到期监控台');

      consoleHeadEl = doc.createElement('header');
      consoleHeadEl.className = 'sm-console-head';
      consoleBodyEl = doc.createElement('div');
      consoleBodyEl.className = 'sm-console-body';
      consoleFootEl = doc.createElement('footer');
      consoleFootEl.className = 'sm-console-foot';

      consoleDialogEl.append(consoleHeadEl, consoleBodyEl, consoleFootEl);
      consoleBackdropEl.append(consoleDialogEl);

      rootEl.append(sensorEl, dockEl, stageWrapEl, consoleBackdropEl);
      container.append(rootEl);

      launcherEl.addEventListener('click', () => {
        if (consoleOpen) closeConsole();
        else openConsole({ view: 'list' });
      });

      consoleBackdropEl.addEventListener('pointerdown', event => {
        const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
        if (path.includes(consoleDialogEl) || event.target === consoleDialogEl) return;
        if (event.target === consoleBackdropEl || !path.includes(consoleDialogEl)) {
          closeConsole();
        }
      });

      const onPointerEnter = event => {
        if (event?.pointerType === 'touch') return;
        showPeek();
      };
      const onPointerLeave = event => {
        if (event?.pointerType === 'touch') return;
        schedulePeekHide();
      };
      sensorEl.addEventListener('pointerenter', onPointerEnter);
      sensorEl.addEventListener('pointerleave', onPointerLeave);
      grabber.addEventListener('click', () => {
        if (peekVisible && peekPinned) {
          hidePeek();
        } else {
          showPeek({ pin: true });
        }
      });
      grabber.addEventListener('focus', () => {
        if (grabber.matches?.(':focus-visible')) showPeek();
      });
      launcherSlotEl.addEventListener('pointerenter', event => {
        if (event?.pointerType === 'touch') return;
        if (isNarrowViewport() || peekVisible) showPeek();
      });
      launcherSlotEl.addEventListener('pointerleave', event => {
        if (event?.pointerType === 'touch') return;
        if (isNarrowViewport() || peekVisible) schedulePeekHide();
      });
      launcherSlotEl.addEventListener('focusin', () => {
        if (!peekPinned && (isNarrowViewport() || peekVisible)) showPeek();
      });
      launcherSlotEl.addEventListener('focusout', e => {
        if (!dockEl.contains(e.relatedTarget) && !sensorEl.contains(e.relatedTarget)) {
          schedulePeekHide();
        }
      });
      stripEl.addEventListener('pointerenter', onPointerEnter);
      stripEl.addEventListener('pointerleave', onPointerLeave);
      stripEl.addEventListener('focusin', () => {
        if (!peekPinned) showPeek();
      });
      stripEl.addEventListener('focusout', e => {
        if (!dockEl.contains(e.relatedTarget) && !sensorEl.contains(e.relatedTarget)) {
          schedulePeekHide();
        }
      });

      const onDocPointerDown = event => {
        if (!active || (stagedSlotId === null && !peekVisible)) return;
        const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
        if (
          path.includes(stageCardEl) ||
          path.includes(stripEl) ||
          path.includes(sensorEl) ||
          path.includes(launcherSlotEl) ||
          path.includes(launcherEl) ||
          path.includes(consoleDialogEl)
        ) {
          return;
        }
        if (stagedSlotId !== null) {
          closeStage();
        } else if (peekVisible) {
          hidePeek();
        }
      };
      const onKeyDown = event => {
        if (event.key !== 'Escape') return;
        if (consoleOpen) {
          if (consoleView === 'editor') {
            exitEditorView();
            renderConsole({ preserveEditor: false, resetScroll: true });
          } else if (consoleView === 'detail') {
            clearConfirmDelete();
            consoleView = 'list';
            consoleDetailId = null;
            renderConsole({ preserveEditor: false, resetScroll: true });
          } else {
            closeConsole();
          }
          return;
        }
        if (stagedSlotId !== null) {
          closeStage();
          return;
        }
        if (peekVisible) {
          hidePeek();
        }
      };
      const onResize = () => {
        syncVisibilityAttributes();
      };

      doc.addEventListener('pointerdown', onDocPointerDown);
      doc.addEventListener('keydown', onKeyDown);
      doc.defaultView?.addEventListener('resize', onResize);

      systemTheme = doc.defaultView.matchMedia('(prefers-color-scheme: dark)');
      systemTheme.addEventListener('change', syncVisibilityAttributes);
      const offTheme = ctx.theme?.onChange?.(theme => {
        currentHostTheme = theme || 'light';
        if (rootEl) {
          rootEl.dataset.theme = currentHostTheme;
          syncVisibilityAttributes();
        }
      });

      const aiRefreshTimer = doc.defaultView?.setInterval?.(() => {
        if (!active) return;
        if (doc.visibilityState && doc.visibilityState !== 'visible') return;
        if (consoleOpen && consoleView === 'editor') return;
        if ((backendSummary?.counts?.ai || 0) === 0) return;
        const intervalMs = Math.max(60_000, Math.min(getAiSyncIntervalMinutes(), 10) * 30_000);
        if (Date.now() - lastSummaryFetchedAt >= intervalMs) {
          void fetchSummary({ silent: true });
        }
      }, 60_000);

      cleanups = [
        () => systemTheme.removeEventListener('change', syncVisibilityAttributes),
        () => doc.removeEventListener('pointerdown', onDocPointerDown),
        () => doc.removeEventListener('keydown', onKeyDown),
        () => doc.defaultView?.removeEventListener('resize', onResize),
        () => {
          if (aiRefreshTimer) doc.defaultView?.clearInterval?.(aiRefreshTimer);
        },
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
      cancelConsoleClosing();
      clearAllGhosts();
      clearPeekTimer();
      clearConfirmDelete();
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
      grabberEl = null;
      grabberDotEl = null;
      dockEl = null;
      launcherSlotEl = null;
      launcherEl = null;
      launcherDotEl = null;
      launcherBadgeEl = null;
      stripEl = null;
      stageWrapEl = null;
      stageCardEl = null;
      consoleBackdropEl = null;
      consoleDialogEl = null;
      consoleHeadEl = null;
      consoleBodyEl = null;
      consoleFootEl = null;
      styleEl = null;
      backendSummary = null;
      currentHostTheme = 'light';
      stagedSlotId = null;
      stagedItemId = null;
      peekVisible = false;
      peekPinned = false;
      renderedStripSignature = null;
      stripEntrancePlayed = false;
      consoleOpen = false;
      consoleView = 'list';
      consoleDetailId = null;
      consoleReturnToDetailId = null;
      consoleEditingId = null;
      consoleDraft = null;
      consoleFilterStatus = 'all';
      consoleSearch = '';
      consoleError = '';
      peekTimer = null;
      renewingId = null;
      syncingId = null;
      consoleBusy = false;
      consoleCheckBusy = false;
      consoleSyncBusy = false;
      consoleAiSyncBusy = false;
      consoleExtSyncBusy = false;
      consoleSyncAllBusy = false;
      consoleParseBusy = false;
      consoleParsePreview = null;
      consoleDefaultProfileBusy = false;
      consoleSummaryBusy = false;
      lastSummaryFetchedAt = 0;
      currentCtx = null;
    },
  };
}

export default createMonitorFrontend();
