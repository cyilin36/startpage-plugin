# Startpage 插件仓库

适用于 [Startpage](https://github.com/cyilin36/startpage)（1.3.0 及以上版本）的多插件集合仓库，收录各类可按需独立安装的插件。

## 插件目录

| 插件 | 用途 | 前置插件 |
| --- | --- | --- |
| [通知渠道](plugins/notify/README.md) | 供 Startpage 和其他插件通过邮件或 Webhook 发送通知。 | 无 |
| [Push Lite 通知扩展](plugins/notify-push-lite/README.md) | 为通知渠道增加 AstrBot 文本推送。 | 通知渠道 |
| [到期监控](plugins/monitor/README.md) | 监控服务到期时间，以台前调度卡片展示并联动通知告警。 | 通知渠道（可选） |
| [服务器监控](plugins/server-monitor/README.md) | 通过 SSH 按每台服务器的采集间隔监控 CPU、内存、系统盘、网络速率与运行时间。 | 到期监控 1.7.0-beta1 |
| [全局代理](plugins/proxy/README.md) | 在插件设置中配置 HTTP / HTTPS / SOCKS5 代理，为全项目提供统一代理与分流。 | 无 |

## 安装

在 Startpage 打开「设置 → 插件管理 → 安装插件」，粘贴本仓库的 HTTPS Git 地址，按需勾选所需插件。若插件依赖其他前置插件，请先安装并启用表中列出的前置插件。
