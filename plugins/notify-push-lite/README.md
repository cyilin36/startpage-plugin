# Push Lite 通知扩展

`ext-notify-push-lite` 为[通知渠道](../notify/README.md)增加一个 AstrBot 文本推送目标。它依赖 `ext-notify`，不提供独立发送接口。

## 准备

1. 安装或更新「通知渠道」，再安装并启用「Push Lite 通知扩展」。
2. 在 AstrBot 安装 [astrbot_plugin_push_lite](https://github.com/Raven95676/astrbot_plugin_push_lite)，获取 API 令牌，在目标会话执行 `/sid` 获取会话 ID。
3. 使用公网 HTTPS 域名将 `/send` 反向代理到 Push Lite 的 HTTP 服务（默认端口 `9966`），保留 `Authorization` 请求头。不要将裸 HTTP 端口直接暴露到公网。

## 配置

在「Push Lite 通知扩展」的**后端私有配置**中填写：

```json
{
  "endpoint": "https://push.example.com/send",
  "allowHosts": ["push.example.com"],
  "token": "YOUR_PUSH_LITE_TOKEN",
  "umo": "YOUR_SESSION_ID"
}
```

在「通知渠道」的后端私有配置中，将以下成员加入现有 `profiles`，保留已有的邮件及 Webhook 目标：

```json
{ "bot": { "preset": "push-lite" } }
```

按[通知渠道的发送方式](../notify/README.md#发送通知)调用，指定 `profile: 'bot'` 即可。返回成功表示 Push Lite 已将消息入队，不代表聊天平台已送达。
