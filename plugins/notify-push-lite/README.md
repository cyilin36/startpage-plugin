# Push Lite 通知扩展

`ext-notify-push-lite` 是适用于 Startpage 1.3.0+ 的纯服务端扩展插件，为[通知渠道](../notify/README.md)注入 AstrBot Push Lite 渠道预设。它依赖 `ext-notify`，自身**不包含插件设置**，也不提供独立发送接口。

## 准备

1. 安装并启用「通知」和「Push Lite 通知扩展」。
2. 在 AstrBot 安装 [astrbot_plugin_push_lite](https://github.com/Raven95676/astrbot_plugin_push_lite)，获取 API 令牌（可选），在目标会话执行 `/sid` 获取会话 ID。

## 配置与测试

1. 进入「设置 → 插件设置 → 通知」，添加一个通知目标（如 `bot`），渠道预设选择「AstrBot Push Lite（需扩展）」。
2. 在该目标中填写推送地址（如 `http://127.0.0.1:9966/send`、`http://astrbot:9966/send` 或反代地址）、API 令牌（可选）和目标会话 ID。支持添加多个不同的 Push Lite 目标。
3. 可直接在「通知」插件的「测试通知」分组中点击「发送测试消息」验证连通性，确认无误后点击「保存」。

推送地址与 API 令牌均已标记为敏感字段，单独保存在服务端敏感配置中，**不会进入页面状态或随设置导出**；将设置导入新实例后，需重新填写这些敏感字段。

按[通知渠道的发送方式](../notify/README.md#发送通知)调用，指定对应的 `profile` 即可。返回成功表示 Push Lite 已将消息入队，不代表聊天平台已送达。
