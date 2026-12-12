import {
  DEFAULT_AI_BALANCE_REMIND_THRESHOLDS,
  DEFAULT_AI_QUOTA_REMIND_PERCENTS,
  DEFAULT_AI_SYNC_INTERVAL_MINUTES,
} from './ai.mjs';
import {
  DEFAULT_REMIND_DAYS,
  DEFAULT_TRAFFIC_REMIND_PERCENTS,
  parseBalanceThresholds,
  parseQuotaThresholds,
  parseRemindDays,
  parseTrafficThresholds,
  safeHttpUrl,
} from './core.mjs';
import { DEFAULT_SUBSCRIPTION_USER_AGENT } from './subscription.mjs';

export const settingsSchema = {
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
};

export const manifest = {
  id: 'ext-monitor',
  name: '到期监控',
  version: '1.6.1',
  identifiers: ['ext-monitor.stage'],
  permissions: ['data.storage'],
  prerequisites: [{ id: 'ext-notify', name: '通知' }],
  workArea: { anchor: 'fullscreen' },
  dynamicWorkArea: true,
  description: '监控 VPS、机场/节点订阅（自动同步到期时间与流量余量）、AI 订阅（DeepSeek / OpenCode Go 等平台余额与配额）、域名及外部插件上报服务到期状态，提供独立监控台配置与 macOS 台前调度风格首页卡片并联动通知插件告警。',
  settings: settingsSchema,
};

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clampInt(value, min, max, fallback) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function readLegacyItems(rawConfig) {
  const root = isObject(rawConfig) ? rawConfig : {};
  const rawItems = isObject(root.items) ? root.items : {};
  return Array.isArray(rawItems.list) ? rawItems.list.filter(isObject) : [];
}

export function readMonitorConfig(rawConfig) {
  const root = isObject(rawConfig) ? rawConfig : {};
  const rawDisplay = isObject(root.display) ? root.display : {};
  const dockSide = rawDisplay.dockSide === 'right' ? 'right' : 'left';
  const cardTheme = ['glass-dark', 'glass-light', 'auto', 'system'].includes(rawDisplay.cardTheme)
    ? rawDisplay.cardTheme
    : 'auto';

  const display = {
    enabled: rawDisplay.enabled !== false,
    dockSide,
    cardTheme,
    consoleTheme: rawDisplay.consoleTheme ?? 'auto',
    autoHide: rawDisplay.autoHide === true,
    defaultExpanded: rawDisplay.defaultExpanded === true,
    maxSlots: clampInt(rawDisplay.maxSlots, 2, 8, 5),
  };

  const rawSubscription = isObject(root.subscription) ? root.subscription : {};
  const rawUa = typeof rawSubscription.defaultUserAgent === 'string' ? rawSubscription.defaultUserAgent.trim() : '';
  const defaultUserAgent = rawUa && !/[\r\n]/.test(rawUa) ? rawUa.slice(0, 200) : DEFAULT_SUBSCRIPTION_USER_AGENT;
  const subscription = {
    syncIntervalHours: clampInt(rawSubscription.syncIntervalHours, 1, 168, 6),
    defaultTrafficRemindPercents: parseTrafficThresholds(
      rawSubscription.defaultTrafficRemindPercents,
      DEFAULT_TRAFFIC_REMIND_PERCENTS,
    ),
    defaultUserAgent,
    proxyUrl: safeHttpUrl(rawSubscription.proxyUrl),
  };

  const rawAi = isObject(root.ai) ? root.ai : {};
  const ai = {
    syncIntervalMinutes: clampInt(rawAi.syncIntervalMinutes, 1, 1440, DEFAULT_AI_SYNC_INTERVAL_MINUTES),
    defaultBalanceRemindThresholds: parseBalanceThresholds(
      rawAi.defaultBalanceRemindThresholds,
      DEFAULT_AI_BALANCE_REMIND_THRESHOLDS,
    ),
    defaultQuotaRemindPercents: parseQuotaThresholds(
      rawAi.defaultQuotaRemindPercents,
      DEFAULT_AI_QUOTA_REMIND_PERCENTS,
    ),
  };

  const rawNotify = isObject(root.notify) ? root.notify : {};
  const digestMode = ['off', 'daily', 'weekly'].includes(rawNotify.digestMode)
    ? rawNotify.digestMode
    : 'off';
  const defaultRemindDays = parseRemindDays(rawNotify.defaultRemindDays, DEFAULT_REMIND_DAYS);

  const notify = {
    enabled: rawNotify.enabled !== false,
    profile: typeof rawNotify.profile === 'string' ? rawNotify.profile.trim() : '',
    defaultRemindDays,
    checkIntervalMinutes: clampInt(rawNotify.checkIntervalMinutes, 5, 1440, 60),
    digestMode,
    digestHour: clampInt(rawNotify.digestHour, 0, 23, 9),
  };

  return {
    display,
    subscription,
    ai,
    notify,
  };
}
