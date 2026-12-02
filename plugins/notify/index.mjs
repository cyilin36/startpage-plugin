// Startpage renders this settings schema; the plugin has no home-page UI.
const presets = [
  ['resend', '邮件 · Resend'], ['brevo', '邮件 · Brevo'], ['postmark', '邮件 · Postmark'],
  ['feishu', '飞书机器人'], ['dingtalk', '钉钉机器人'], ['wecom', '企业微信机器人'],
  ['slack', 'Slack'], ['discord', 'Discord'], ['generic-json', '通用 Webhook · JSON'],
  ['generic-text', '通用 Webhook · 文本'], ['push-lite', 'AstrBot Push Lite（需扩展）'],
].map(([value, label]) => ({ value, label }));

export const manifest = {
  id: 'ext-notify', name: '通知', version: '1.0.0', identifiers: [],
  description: '在服务端投递邮件和 Webhook 通知。',
  settings: { version: 1, sections: [
    {
      id: 'delivery', title: '通知目标',
      description: '此处填写的密钥和 Webhook 地址会随 Startpage 设置导出。请勿分享含密钥的导出文件。',
      fields: [
        { key: 'delivery.targets', type: 'list', label: '目标列表', itemLabel: '目标', fields: [
          { key: 'name', type: 'text', label: '目标名称', required: true, maxLength: 48, pattern: '^[a-z][a-z0-9-]{0,47}$', placeholder: '例如 mail' },
          { key: 'preset', type: 'select', label: '渠道预设', options: presets },
          { key: 'url', type: 'text', label: 'Webhook 地址（机器人与通用 Webhook）', maxLength: 4096, placeholder: 'https://…' },
          { key: 'token', type: 'text', label: 'API 密钥（邮件必填，通用 Webhook 可选）', maxLength: 4096 },
          { key: 'secret', type: 'text', label: '签名密钥（飞书、钉钉可选）', maxLength: 4096 },
          { key: 'from', type: 'text', label: '发件邮箱（邮件）', maxLength: 254, placeholder: 'notify@example.com' },
          { key: 'to', type: 'textarea', label: '收件邮箱（邮件，逗号或换行分隔）', maxLength: 2600, rows: 2 },
          { key: 'allowHosts', type: 'text', label: '允许的主机名（通用 Webhook，逗号分隔）', maxLength: 5120, placeholder: 'hook.example.com' },
        ] },
        { key: 'delivery.defaultProfile', type: 'select', label: '默认目标', options: [{ value: '@auto', label: '自动（仅有一个目标时）' }],
          optionsSource: { key: 'delivery.targets', labelKey: 'name', valueKey: 'name' } },
      ],
    },
    {
      id: 'access', title: '调用授权', fields: [
        { key: 'delivery.allowInProcess', type: 'boolean', label: '允许其他后端插件发送' },
        { key: 'delivery.allowBrowser', type: 'boolean', label: '允许通过 HTTP 接口发送', description: '仅在 Startpage 已设置登录密码时启用。' },
      ],
    },
  ] },
};

export default { manifest, mount() {} };
