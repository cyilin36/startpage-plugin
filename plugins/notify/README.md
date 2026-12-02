# 通知渠道

`ext-notify` 是适用于 Startpage 1.3.0+ 的纯服务端通知插件，在服务端投递邮件和 Webhook 通知，不向首页注入任何前端界面。

## 配置目标

进入「设置 → 插件设置 → 通知」，添加目标、选择渠道预设并填写相应参数，其他渠道的字段留空。配置多个目标时，可选择默认目标；目标名称用于接口调用。

| 预设 | 参数 |
| --- | --- |
| Resend、Brevo、Postmark | API 密钥、发件邮箱、收件邮箱。发件地址须经服务商验证。 |
| 飞书、钉钉 | Webhook 地址；机器人启用签名时填写签名密钥。 |
| 企业微信、Slack、Discord | Webhook 地址。 |
| 通用 Webhook | Webhook 地址；可选 Bearer 令牌。 |
| [AstrBot Push Lite](../notify-push-lite/README.md) | 在扩展中配置参数，通知目标只需选择预设。 |

Webhook 支持任意 `http://` 或 `https://` 地址（包括本机、内网、Docker 容器名、自定义端口或反向代理地址）。Webhook 地址、API 密钥与签名密钥已标记为敏感字段，单独保存在服务端敏感配置（`plugin-secrets`）中，**不会进入页面状态，也不会随设置导出**；将设置导入新实例后，需重新填写这些敏感字段。

## 发送通知

请求示例：`{ profile: 'mail', title: '备份完成', message: '今日备份已保存。' }`（`title` 可省略）。

- **后端插件**：默认允许其他后端插件发送（可在「调用授权」关闭），通过 Node 的 `diagnostics_channel` 向 `startpage.ext-notify.send` 发布 `{ request, respond }`。
- **HTTP 客户端**：默认允许通过 HTTP 接口发送（可在「调用授权」关闭），使用 Startpage 登录会话向 `POST /api/plugins/ext-notify/backend/send` 提交 JSON 请求；可通过 `GET /api/plugins/ext-notify/backend/status` 查看可用目标与授权状态（不含敏感信息）。
