# 通知渠道

`ext-notify` 为 Startpage 和其他插件提供统一的发送接口，实际投递在后端执行，无需保持页面打开。

| 渠道 | 预设 |
| --- | --- |
| 邮件 API | `resend`、`brevo`、`postmark` |
| Webhook | `feishu`、`dingtalk`、`wecom`、`slack`、`discord`、`generic-json`、`generic-text` |
| 可选扩展 | [`push-lite`](../notify-push-lite/README.md)（需安装 Push Lite 通知扩展） |

## 配置目标

先为 Startpage 设置登录密码，再在「插件设置 → 通知」的**后端私有配置**中填写目标。以下示例将 `mail` 设为默认目标；替换密钥和邮箱，并在邮件服务商处验证发件地址。

```json
{
  "allowBrowser": true,
  "defaultProfile": "mail",
  "profiles": {
    "mail": { "preset": "resend", "token": "YOUR_API_KEY", "from": "notify@example.com", "to": ["owner@example.com"] },
    "team": { "preset": "feishu", "url": "https://open.feishu.cn/open-apis/bot/v2/hook/YOUR_BOT_ID" }
  }
}
```

只保留需要的目标。钉钉和飞书启用签名时填写 `secret`；通用 Webhook 需在 `allowHosts` 中列出 `url` 的精确主机名。目标仅支持公网 HTTPS 443。密钥和机器人地址不要填入普通设置。

## 发送通知

在通知面板选择目标并发送测试消息。前端插件也可通过事件总线发起同一请求：

```js
ctx.bus.emit('ext-notify:service', {
  method: 'send',
  request: { profile: 'mail', title: '备份完成', message: '今日备份已保存。' },
  respond: result => ctx.toast(result.ok ? '通知已受理' : result.error)
});
```

- **HTTP 调用**：启用 `allowBrowser`，使用宿主登录会话向 `POST /api/plugins/ext-notify/backend/send` 提交上述 `request` 对象（JSON）。不要在无密码部署中启用此选项。
- **后台插件**：启用 `allowInProcess`，通过 Node 的 `diagnostics_channel` 向 `startpage.ext-notify.send` 发布 `{ request, respond }`。仅需后台调用时无需启用 `allowBrowser`。
