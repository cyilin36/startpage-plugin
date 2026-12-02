# Push Lite 通知扩展

`ext-notify-push-lite` 为[通知渠道](../notify/README.md)增加一个 AstrBot 文本推送目标。它依赖 `ext-notify`，不提供独立发送接口。

## 准备

1. 安装并启用「通知渠道」和「Push Lite 通知扩展」。
2. 在 AstrBot 安装 [astrbot_plugin_push_lite](https://github.com/Raven95676/astrbot_plugin_push_lite)，获取 API 令牌，在目标会话执行 `/sid` 获取会话 ID。
3. 使用公网 HTTPS 域名将 `/send` 反向代理到 Push Lite 的 HTTP 服务（默认端口 `9966`），保留 `Authorization` 请求头。不要将裸 HTTP 端口直接暴露到公网。

## 配置

1. 进入「设置 → 插件设置 → Push Lite 通知扩展」，填写推送地址（如 `https://push.example.com/send`）、允许的主机名（如 `push.example.com`）、API 令牌和目标会话 ID，点击「保存」。
2. 在「插件设置 → 通知」中添加名为 `bot` 的目标，选择「AstrBot Push Lite」预设并保存。

表单数据保存在 Startpage 插件设置中，API 令牌会随设置导出。无需填写「后端配置」JSON 编辑器。

按[通知渠道的发送方式](../notify/README.md#发送通知)调用，指定 `profile: 'bot'` 即可。返回成功表示 Push Lite 已将消息入队，不代表聊天平台已送达。
