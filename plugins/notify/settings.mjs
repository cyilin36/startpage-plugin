import { PRESETS, failure } from './core.mjs';

const mailPresets = new Set(['resend', 'brevo', 'postmark']);
const signedPresets = new Set(['feishu', 'dingtalk']);
const genericPresets = new Set(['generic-json', 'generic-text']);
const allPresets = new Set([...PRESETS, 'push-lite']);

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
            { key: 'url', type: 'text', label: 'Webhook / 推送地址（机器人、通用 Webhook、Push Lite）', placeholder: 'http:// 或 https://…', secret: true },
            { key: 'token', type: 'text', label: 'API 密钥 / 令牌（邮件必填，通用 Webhook、Push Lite 可选）', secret: true },
            { key: 'secret', type: 'text', label: '签名密钥（飞书、钉钉可选）', secret: true },
            { key: 'umo', type: 'text', label: '目标会话 ID（Push Lite）', placeholder: '在 AstrBot 目标会话执行 /sid 获取' },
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
      id: 'test',
      title: '测试通知',
      description: '填写通知目标后可直接发送测试消息验证渠道可行性，无需先保存。',
      fields: [
        {
          key: 'test.target',
          type: 'select',
          label: '测试目标',
          default: '@default',
          options: [{ value: '@default', label: '默认目标（单目标时自动选择）' }],
          optionsSource: { key: 'delivery.targets', labelKey: 'name', valueKey: 'name' },
        },
        {
          key: 'test.send',
          type: 'action',
          label: '发送测试',
          buttonLabel: '发送测试消息',
          busyLabel: '发送中…',
          actionId: 'test-notify',
          backendRoute: 'test',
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

function fail(code, detail) {
  const { error } = failure(code, detail);
  throw Object.assign(new Error(error), { code });
}

function invalid(detail) {
  fail('invalid-config', detail);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function list(value, { allowArray = false } = {}) {
  if (allowArray && Array.isArray(value)) {
    return value.map(item => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
  }
  if (typeof value !== 'string') invalid();
  return value.split(/[\r\n,，]+/).map(item => item.trim()).filter(Boolean);
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function findFallbackRow(row, savedTargets) {
  if (!isObject(row) || savedTargets.length === 0) return undefined;
  if (hasText(row.id)) {
    const byId = savedTargets.find(item => isObject(item) && item.id === row.id);
    if (byId) return byId;
  }
  if (hasText(row.name)) {
    const name = row.name.trim();
    const byName = savedTargets.find(item => isObject(item) && typeof item.name === 'string' && item.name.trim() === name);
    if (byName) return byName;
  }
  return undefined;
}

function buildProfileFromRow(row, fallbackRow, { allowToArray = false } = {}) {
  if (!isObject(row)) invalid();
  const { preset } = row;
  if (typeof preset !== 'string' || !allPresets.has(preset)) invalid();

  const target = { preset };
  if (mailPresets.has(preset)) {
    if (row.token !== undefined && typeof row.token !== 'string') invalid();
    target.token = hasText(row.token)
      ? row.token
      : hasText(fallbackRow?.token)
        ? fallbackRow.token
        : row.token;
    target.from = row.from;
    target.to = list(row.to, { allowArray: allowToArray });
    return target;
  }

  if (preset === 'push-lite') {
    if (row.url !== undefined && typeof row.url !== 'string') invalid();
    target.url = hasText(row.url)
      ? row.url
      : hasText(fallbackRow?.url)
        ? fallbackRow.url
        : row.url;
    if (row.token !== undefined && typeof row.token !== 'string') invalid();
    const rawToken = row.token === undefined ? fallbackRow?.token : row.token;
    if (hasText(rawToken)) target.token = rawToken;
    if (row.umo !== undefined && typeof row.umo !== 'string') invalid();
    const rawUmo = row.umo === undefined ? fallbackRow?.umo : row.umo;
    if (hasText(rawUmo)) target.umo = rawUmo.trim();
    return target;
  }

  if (row.url !== undefined && typeof row.url !== 'string') invalid();
  target.url = hasText(row.url)
    ? row.url
    : hasText(fallbackRow?.url)
      ? fallbackRow.url
      : row.url;

  if (signedPresets.has(preset)) {
    if (row.secret !== undefined && typeof row.secret !== 'string') invalid();
    const rawSecret = row.secret === undefined ? fallbackRow?.secret : row.secret;
    if (hasText(rawSecret)) target.secret = rawSecret;
  }
  if (genericPresets.has(preset)) {
    if (row.token !== undefined && typeof row.token !== 'string') invalid();
    const rawToken = row.token === undefined ? fallbackRow?.token : row.token;
    if (hasText(rawToken)) target.token = rawToken;
  }
  return target;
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
    profiles[name] = buildProfileFromRow(row);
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

function selectTargetRow(targets, selectedName) {
  if (selectedName) {
    const matches = targets.filter(row => isObject(row) && typeof row.name === 'string' && row.name.trim() === selectedName);
    if (matches.length === 0) fail('not-configured', '未找到所选的测试目标，请检查目标名称。');
    if (matches.length > 1) invalid(`存在重复的目标名称「${selectedName}」，请修改后再测试。`);
    return matches[0];
  }
  if (targets.length === 1) {
    if (!isObject(targets[0])) invalid();
    return targets[0];
  }
  fail('not-configured', '当前有多个通知目标，请先在「测试目标」中选择要测试的目标。');
}

export function resolveTestTarget(payload, savedSettings) {
  if (payload !== undefined && !isObject(payload)) fail('invalid-request');
  const input = payload ?? {};
  const savedTargets = Array.isArray(savedSettings?.delivery?.targets) ? savedSettings.delivery.targets : [];

  if (input.target !== undefined) {
    if (!isObject(input.target)) fail('invalid-request');
    const row = input.target;
    const fallbackRow = findFallbackRow(row, savedTargets);
    const name = hasText(row.name) ? row.name.trim() : hasText(row.preset) ? row.preset.trim() : '测试目标';
    return { name, profile: buildProfileFromRow(row, fallbackRow, { allowToArray: true }) };
  }

  if (input.draft !== undefined) {
    if (!isObject(input.draft)) fail('invalid-request');
    const draft = input.draft;
    const delivery = isObject(draft.delivery) ? draft.delivery : {};
    const targets = Array.isArray(delivery.targets) ? delivery.targets : [];
    if (targets.length === 0) fail('not-configured', '请先至少添加一个通知目标。');

    const testTarget = isObject(draft.test) && typeof draft.test.target === 'string' ? draft.test.target.trim() : '';
    const defaultProfile = typeof delivery.defaultProfile === 'string' ? delivery.defaultProfile.trim() : '';
    const selectedName =
      testTarget && testTarget !== '@default'
        ? testTarget
        : defaultProfile && defaultProfile !== '@auto'
          ? defaultProfile
          : '';

    const selectedRow = selectTargetRow(targets, selectedName);
    const fallbackRow = findFallbackRow(selectedRow, savedTargets);
    const name = hasText(selectedRow.name)
      ? selectedRow.name.trim()
      : hasText(selectedRow.preset)
        ? selectedRow.preset.trim()
        : '测试目标';
    return { name, profile: buildProfileFromRow(selectedRow, fallbackRow) };
  }

  if (input.profile !== undefined && input.profile !== null && typeof input.profile !== 'string') {
    fail('invalid-request');
  }
  if (savedTargets.length === 0) {
    fail('not-configured', '请先配置通知目标或指定要测试的目标。');
  }
  const requestedProfile = typeof input.profile === 'string' ? input.profile.trim() : '';
  const savedDefault =
    typeof savedSettings?.delivery?.defaultProfile === 'string' ? savedSettings.delivery.defaultProfile.trim() : '';
  const selectedName = requestedProfile || (savedDefault && savedDefault !== '@auto' ? savedDefault : '');
  const selectedRow = selectTargetRow(savedTargets, selectedName);
  const name = hasText(selectedRow.name) ? selectedRow.name.trim() : '测试目标';
  return { name, profile: buildProfileFromRow(selectedRow) };
}
