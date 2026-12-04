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
| [AstrBot Push Lite](../notify-push-lite/README.md) | 启用扩展后，直接填写推送地址、目标会话 ID（必填）和 API 令牌（可选）。 |

Webhook 支持任意 `http://` 或 `https://` 地址（包括本机、内网、Docker 容器名、自定义端口或反向代理地址）。Webhook 地址、API 密钥与签名密钥已标记为敏感字段，单独保存在服务端敏感配置（`plugin-secrets`）中，**不会进入页面状态，也不会随设置导出**；将设置导入新实例后，需重新填写这些敏感字段。

## 测试通知

在「设置 → 插件设置 → 通知」的「测试通知」分组中，填好目标参数后可直接点击「发送测试消息」验证渠道连通性，无需先点击保存；只有一个目标时自动选中，多个目标时可在「测试目标」中选择要验证的目标。测试发送不受「允许通过 HTTP 接口发送」开关限制。

也可以通过登录后的 HTTP 接口 `POST /api/plugins/ext-notify/backend/test` 发起测试（支持空请求体测默认目标、`{ profile }` 指定已保存目标，或 `{ target }` 直接传入临时目标参数）。

## 发送通知

请求示例：`{ profile: 'mail', title: '备份完成', message: '今日备份已保存。' }`（`title` 可省略）。

- **后端插件**：默认允许其他后端插件调用（可在「调用授权」关闭）：
  - 发送通知：通过 Node 的 `diagnostics_channel` 向 `startpage.ext-notify.send` 发布 `{ request, respond }`。
  - 读取已配置目标：向 `startpage.ext-notify.status` 发布 `{ respond }`，同步获取可用目标列表、默认目标与授权状态（不含任何敏感字段）。
- **HTTP 客户端**：默认允许通过 HTTP 接口发送（可在「调用授权」关闭），使用 Startpage 登录会话向 `POST /api/plugins/ext-notify/backend/send` 提交 JSON 请求；可通过 `GET /api/plugins/ext-notify/backend/status` 查看可用目标与授权状态（不含敏感信息）。
