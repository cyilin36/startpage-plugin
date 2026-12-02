import { failure } from './core.mjs';

const mailPresets = new Set(['resend', 'brevo', 'postmark']);
const signedPresets = new Set(['feishu', 'dingtalk']);
const genericPresets = new Set(['generic-json', 'generic-text']);

const presetOptions = [
  ['resend', '邮件 · Resend'],
  ['brevo', '邮件 · Brevo'],
  ['postmark', '邮件 · Postmark'],
  ['feishu', '飞书机器人'],
  ['dingtalk', '钉钉机器人'],
  ['wecom', '企业微信机器人'],
  ['slack', 'Slack'],
  ['discord', 'Discord'],
  ['generic-json', '通用 Webhook · JSON'],
  ['generic-text', '通用 Webhook · 文本'],
  ['push-lite', 'AstrBot Push Lite（需扩展）'],
].map(([value, label]) => ({ value, label }));

export const settingsSchema = {
  version: 1,
  sections: [
    {
      id: 'delivery',
      title: '通知目标',
      description: 'Webhook 地址、API 密钥与签名密钥保存在服务端敏感配置中，不会进入页面状态或普通设置导出。',
      fields: [
        {
          key: 'delivery.targets',
          type: 'list',
          label: '目标列表',
          itemLabel: '目标',
          fields: [
            { key: 'name', type: 'text', label: '目标名称', required: true, placeholder: '例如 mail 或 飞书通知' },
            { key: 'preset', type: 'select', label: '渠道预设', options: presetOptions },
            { key: 'url', type: 'text', label: 'Webhook 地址（机器人与通用 Webhook）', placeholder: 'http:// 或 https://…', secret: true },
            { key: 'token', type: 'text', label: 'API 密钥（邮件必填，通用 Webhook 可选）', secret: true },
            { key: 'secret', type: 'text', label: '签名密钥（飞书、钉钉可选）', secret: true },
            { key: 'from', type: 'text', label: '发件邮箱（邮件）', placeholder: 'notify@example.com' },
            { key: 'to', type: 'textarea', label: '收件邮箱（邮件，逗号或换行分隔）', rows: 2 },
          ],
        },
        {
          key: 'delivery.defaultProfile',
          type: 'select',
          label: '默认目标',
          default: '@auto',
          options: [{ value: '@auto', label: '自动（仅有一个目标时）' }],
          optionsSource: { key: 'delivery.targets', labelKey: 'name', valueKey: 'name' },
        },
      ],
    },
    {
      id: 'access',
      title: '调用授权',
      fields: [
        { key: 'delivery.allowInProcess', type: 'boolean', label: '允许其他后端插件发送', default: true },
        { key: 'delivery.allowBrowser', type: 'boolean', label: '允许通过 HTTP 接口发送', default: true },
      ],
    },
  ],
};

function invalid() {
  const { code, error } = failure('invalid-config');
  throw Object.assign(new Error(error), { code });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function list(value) {
  if (typeof value !== 'string') invalid();
  return value.split(/[\r\n,，]+/).map(item => item.trim()).filter(Boolean);
}

export function readDeliveryConfig(settings) {
  if (settings === undefined) return {};
  if (!isObject(settings)) invalid();
  if (!Object.hasOwn(settings, 'delivery')) return {};
  const { delivery } = settings;
  if (!isObject(delivery)) invalid();
  const targets = delivery.targets ?? [];
  if (!Array.isArray(targets)) invalid();

  const profiles = {};
  for (const row of targets) {
    if (!isObject(row) || typeof row.name !== 'string') invalid();
    const name = row.name.trim();
    if (!name || Object.hasOwn(profiles, name)) invalid();
    const { preset } = row;
    const target = { preset };
    if (mailPresets.has(preset)) {
      target.token = row.token;
      target.from = row.from;
      target.to = list(row.to);
    } else if (preset !== 'push-lite') {
      target.url = row.url;
      if (signedPresets.has(preset) && typeof row.secret === 'string' && row.secret.trim()) target.secret = row.secret;
      if (genericPresets.has(preset) && typeof row.token === 'string' && row.token.trim()) target.token = row.token;
    }
    profiles[name] = target;
  }

  const defaultProfile =
    typeof delivery.defaultProfile === 'string' && delivery.defaultProfile.trim() && delivery.defaultProfile !== '@auto'
      ? delivery.defaultProfile.trim()
      : undefined;

  return {
    profiles,
    allowBrowser: delivery.allowBrowser !== false,
    allowInProcess: delivery.allowInProcess !== false,
    defaultProfile,
  };
}
