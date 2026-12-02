// Startpage renders this settings schema; the plugin has no home-page UI.
export const manifest = {
  id: 'ext-notify-push-lite', name: 'Push Lite 通知扩展', version: '1.0.0', identifiers: [],
  description: '为通知插件提供 AstrBot Push Lite 的文本推送适配。',
  prerequisites: [{ id: 'ext-notify', name: '通知' }],
  settings: { version: 1, sections: [
    {
      id: 'connection', title: 'AstrBot Push Lite',
      description: 'API 令牌会随 Startpage 设置导出。请勿分享含令牌的导出文件。',
      fields: [
        { key: 'connection.endpoint', type: 'text', label: '推送地址', maxLength: 4096, placeholder: 'https://push.example.com/send' },
        { key: 'connection.allowHosts', type: 'text', label: '允许的主机名（逗号分隔）', maxLength: 5120, placeholder: 'push.example.com' },
        { key: 'connection.token', type: 'text', label: 'API 令牌', maxLength: 4096, pattern: '^[\\x21-\\x7e]*$' },
        { key: 'connection.umo', type: 'text', label: '目标会话 ID', maxLength: 1024 },
      ],
    },
  ] },
};

export default { manifest, mount() {} };
