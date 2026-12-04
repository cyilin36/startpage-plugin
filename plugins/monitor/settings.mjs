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
          description: '立即把监控台中的监控状态汇总发送到通知渠道，可用于验证联动。',
        },
      ],
    },
  ],
};

export const manifest = {
  id: 'ext-monitor',
  name: '到期监控',
  version: '1.1.0',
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
  const groupMode = ['auto', 'category', 'flat'].includes(rawDisplay.groupMode)
    ? rawDisplay.groupMode
    : 'auto';

  const display = {
    enabled: rawDisplay.enabled !== false,
    dockSide,
    cardTheme,
    autoHide: rawDisplay.autoHide === true,
    defaultExpanded: rawDisplay.defaultExpanded === true,
    groupMode,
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
