# 全局代理

`ext-proxy` 是适用于 Startpage 1.3.0+ 的纯服务端网络代理插件，在插件设置页填写简单代理参数后，即可为整个 Startpage 服务端进程及所有已安装插件提供统一的境外网络代理能力，无需将项目部署在海外服务器或给整台宿主机挂载系统代理。

## 覆盖范围

启用并配置有效代理后，`ext-proxy` 在服务端进程内自动接管以下出站链路：

- **Startpage 核心服务**：图标代理（`/api/icons/proxy`）、远程单文件插件镜像、Git 插件仓库预览与安装/更新（通过同步 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` / `NO_PROXY` 环境变量）。
- **全部后端插件**：无论是使用内置 `fetch`（如 `ext-notify` 推送 Discord / Slack / Resend / Brevo / Postmark 等境外渠道），还是使用 `node:http` / `node:https`（如 `ext-monitor` 拉取境外订阅），均可自动走代理，无需逐个插件重复配置。
- **独立运行与完整还原**：插件禁用、关闭代理开关或卸载时，立即清理并还原 `fetch` 调度器、`http.globalAgent` / `https.globalAgent` 与进程代理环境变量。

## 支持协议

- `http://`（HTTP 正向代理 + HTTPS `CONNECT` 隧道）
- `https://`（TLS 加密代理隧道）
- `socks5://` / `socks5h://`（RFC 1928 / RFC 1929 无认证与用户名密码认证，域名默认由代理端远程解析）

## 配置说明

进入「设置 → 插件设置 → 全局代理」即可配置：

### 1. 代理配置

- **启用全局代理**：随时一键启停代理，关闭后立即恢复直连。
- **代理模式**：
  - **全局代理**（默认）：除直连名单与本机/局域网地址外，所有出站 HTTP/HTTPS 请求统一走代理。
  - **仅代理指定域名**：仅命中「走代理的域名列表」的请求走代理，其余默认直连。
- **代理地址**：如 `http://127.0.0.1:7890` 或 `socks5://127.0.0.1:1080`（也支持在地址中携带账号密码）。标记为服务端敏感字段，**不会进入页面状态，也不会随普通设置导出**。
- **代理用户名 / 代理密码**：可选，若代理需要认证且未写入代理地址，可在此单独填写（密码同样作为敏感字段保存在服务端）。

### 2. 分流与作用范围

- **走代理的域名列表**（仅「仅代理指定域名」模式显示）：支持精确域名（`github.com`）、通配符或后缀（`*.google.com`、`.googleapis.com`）、`host:port` 及 IP / CIDR（如 `104.16.0.0/12`），每行或用逗号分隔。
- **自动直连本机与局域网地址**（默认开启）：自动绕过 `localhost`、`127.0.0.1`、`::1`、`.local` 及私有网段（`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`fc00::/7`、`fe80::/10`），防止内网服务与本地推送被误代理。
- **直连白名单（不走代理）**：优先级高于代理规则，适合放入国内通知机器人或内网域名（如 `open.feishu.cn`、`oapi.dingtalk.com`、`*.cn`）。
- **同步到进程环境变量**（全局模式下默认开启）：自动同步 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY`（并将 `socks5://` 规范化为 `socks5h://` 供 `git` 远程解析域名）。
- **代理握手超时（毫秒）**：默认 `15000` 毫秒（范围 `2000–60000`）。

### 3. 连通性测试

在「连通性测试」分组中填写测试目标地址（默认 `https://www.google.com/generate_204`），点击 **测试代理连通性** 即可验证代理是否畅通及耗时；未点击保存的草稿参数也可直接测试。

## 后端接口

所有接口位于 `/api/plugins/ext-proxy/backend/` 下（沿用 Startpage 登录鉴权，且不回传任何明文密码）：

- `GET status`：获取代理启用状态、当前模式、脱敏代理地址（`protocol://***@host:port`）及各层挂载状态（`fetch`、`httpAgent`、`httpsAgent`、`env`）。
- `POST test`：发起代理连通性测试，支持空请求体（测已保存配置）、`{ draft }`（测设置页未保存草稿）或 `{ proxyUrl, username?, password?, url?, connectTimeoutMs? }`。
- `POST check-route`：传入 `{ url }`，查询该地址在当前配置下是否走代理及命中原因（`global`、`rule-match`、`local`、`no-proxy`、`proxy-self`、`rule-miss`、`disabled`）。
- **进程内状态通道**：其他后端插件可通过 `node:diagnostics_channel` 向 `startpage.ext-proxy.status` 发布 `{ respond }` 同步获取当前代理脱敏状态。
