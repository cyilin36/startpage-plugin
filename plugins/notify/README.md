# 通知渠道

`ext-notify` 在服务端投递邮件和 Webhook 通知，首页不显示通知面板。

## 配置目标

进入「设置 → 插件设置 → 通知」，添加目标、选择渠道预设并填写相应参数。其他渠道的字段留空。配置多个目标时，可选择默认目标；目标名称用于接口调用。

| 预设 | 参数 |
| --- | --- |
| Resend、Brevo、Postmark | API 密钥、发件邮箱、收件邮箱。发件地址须经服务商验证。 |
| 飞书、钉钉 | Webhook 地址；机器人启用签名时填写签名密钥。 |
| 企业微信、Slack、Discord | Webhook 地址。 |
| 通用 Webhook | Webhook 地址及允许的精确主机名；可选 Bearer 令牌。 |
| [AstrBot Push Lite](../notify-push-lite/README.md) | 在扩展中配置参数，通知目标只需选择预设。 |

目标仅支持公网 HTTPS 443。表单数据保存在 Startpage 插件设置中，**密钥和 Webhook 地址会随设置导出**，请勿分享含凭据的导出文件。

部分 Startpage 版本仍显示独立的「后端配置」编辑器，配置通知目标无需填写该编辑器。

## 发送通知

请求示例：`{ profile: 'mail', title: '备份完成', message: '今日备份已保存。' }`。

- **后端插件**：开启「允许其他后端插件发送」，通过 Node 的 `diagnostics_channel` 向 `startpage.ext-notify.send` 发布 `{ request, respond }`。
- **HTTP 客户端**：为 Startpage 设置登录密码，开启「允许通过 HTTP 接口发送」，使用登录会话向 `POST /api/plugins/ext-notify/backend/send` 提交 JSON 请求。
