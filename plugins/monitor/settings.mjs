import { DEFAULT_REMIND_DAYS, parseRemindDays } from './core.mjs';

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
          label: '界面材质风格',
          description: '作用于监控台入口、监控台弹窗与台前调度卡片。',
          default: 'glass-dark',
          options: [
            { value: 'glass-dark', label: '深色毛玻璃（推荐，适配壁纸首页）' },
            { value: 'glass-light', label: '浅色毛玻璃' },
            { value: 'auto', label: '跟随系统明暗主题' },
          ],
        },
        {
          key: 'display.autoHide',
          type: 'boolean',
          label: '自动隐藏（鼠标贴边呼出）',
          description: '开启后侧边台前调度卡片默认收起，鼠标移至停靠边缘时滑出预览；监控台入口按钮始终保持可见。',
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
      id: 'notify',
      title: '到期提醒与通知',
      description: '联动「通知」插件自动推送到期提醒与汇总简报。请先在「通知」插件中配置好发送渠道，再到首页「监控台」弹窗中为默认或单个监控项选择接收渠道。',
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
  version: '1.2.0',
  identifiers: ['ext-monitor.stage'],
  permissions: ['data.storage'],
  prerequisites: [{ id: 'ext-notify', name: '通知' }],
  workArea: { anchor: 'fullscreen' },
  dynamicWorkArea: true,
  description: '监控 VPS、订阅、域名等服务到期日期，提供独立监控台配置与 macOS 台前调度风格首页卡片并联动通知插件告警。',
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
  const cardTheme = ['glass-dark', 'glass-light', 'auto'].includes(rawDisplay.cardTheme)
    ? rawDisplay.cardTheme
    : 'glass-dark';

  const display = {
    enabled: rawDisplay.enabled !== false,
    dockSide,
    cardTheme,
    autoHide: rawDisplay.autoHide === true,
    defaultExpanded: rawDisplay.defaultExpanded === true,
    maxSlots: clampInt(rawDisplay.maxSlots, 2, 8, 5),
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
    notify,
  };
}
