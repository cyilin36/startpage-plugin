# 到期监控

`ext-monitor` 是适用于 Startpage 1.3.0+ 的前后端一体监控插件：支持手动到期监控、**机场 / 节点订阅自动监控**、**AI 订阅 / 额度监控**（内置 DeepSeek 与 OpenCode Go，并支持其他插件动态扩展新平台）以及**跨插件监控项上报与自定义监控种类扩展**，通过「插件设置页」配置基础外观、订阅与 AI 同步参数及后台通知策略，通过首页侧边独立的「监控台」弹窗管理监控项目，并在首页以参考 macOS **台前调度（Stage Manager）** 的侧边 3D 透视叠卡与平滑切卡交互展示倒计时、流量余量、AI 余额/配额使用率及外部插件上报指标，同时在服务端后台定时同步与巡检、自动去重后联动[通知渠道](../notify/README.md)（`ext-notify`）推送告警。

## 核心能力

- **独立监控台入口与配置弹窗**：
  - 侧边「监控台」弹窗按钮固定位于台前调度卡片上方，跟随「侧边停靠位置」在屏幕左侧或右侧切换，并采用与台前调度卡片一致的 3D 透视倾角与聚光灯悬停动画。
  - 宽屏下即使关闭首页台前调度卡片（`在首页显示台前调度卡片` 设为关闭）或开启台前卡片「自动隐藏」，监控台入口按钮仍保持可见；窄屏/手机端会自动与台前调度卡片一同收起至侧边，通过边缘滑条点击或悬停即可一并呼出。
  - 监控台按启用状态分组展示监控项，已停用项带有删除线标题和「已停用」徽章。桌面端左侧显示状态筛选与通知设置，右侧显示搜索和列表，窄屏下切换为单栏布局；支持行内一键启停、快速编辑、点击查看完整详情（倒计时、流量/AI 面板、明文凭据复制、同步/顺延/删除），以及搜索、按状态筛选、新建、全部同步与立即巡检；监控项数据保存在服务端 `plugin-storage` 中（从 v1.0.x 升级时会自动将原插件设置中的 `items.list` 迁移至服务端私有存储，避免重复导入）。
- **机场 / 节点订阅自动监控**：
  - 在监控台新建/编辑时支持切换为「机场 / 节点订阅」，粘贴订阅链接后点击「读取订阅信息」即可自动解析并预填名称、到期日期与官网续费链接。
  - 优先解析面板标准响应头 `subscription-userinfo`（提取上传/下载/总流量及到期时间戳，拿到响应头即主动断流省流量）、`profile-title` / `content-disposition`、`profile-web-page-url`；若面板未返回响应头，则自动扫描前 64 KB 节点列表正文（支持 Clash YAML、URI `#remark`、Base64 `vmess://`）进行正则兜底识别。
  - 兼容**按量不限时套餐**（`expire=0` 或无到期日期时，以流量余量与使用比例作为主状态和进度展示）。
  - 服务端按配置间隔（默认 6 小时）自动后台同步订阅，支持自定义请求 `User-Agent`（内置 Clash Verge / Mihomo / Shadowrocket 预设）与可选 HTTP/HTTPS 代理；同步失败时保留上次缓存数据，连续失败 3 次后推送异常告警。
  - 监控台编辑表单、监控列表及台前调度详情卡均支持明文查看订阅链接与一键复制；通知正文与异常提示仍不会泄漏原始订阅链接。
- **AI 订阅 / 额度自动监控（DeepSeek & OpenCode Go）**：
  - 在监控台新建/编辑时切换为「AI 订阅」，选择平台并粘贴 API Key 后点击「读取账号信息」即可校验 Key 并自动预填名称与控制台/充值链接；到期日期为可选项。
  - **DeepSeek**（`GET https://api.deepseek.com/user/balance`）：监控总余额、充值余额、赠金余额与账户可用状态，支持配置阶梯低余额预警阈值（默认 `10, 5, 1`）与余额耗尽告警，充值回升后自动重置对应去重状态。
  - **OpenCode Go**（`GET https://opencode.ai/zen/go/v1/usage`，404 时自动回退 `/inference/go/v1/usage`）：同时展示 **5小时 / 周 / 月** 三个配额窗口的使用率进度条与重置倒计时，支持配置百分比预警阈值（默认 `80, 90, 95`%）与告警推送窗口（默认仅推送周 / 月窗口，避免 5 小时窗口高频打扰），窗口重置后自动清空已通知记录。
  - 服务端默认每 **10 分钟**自动检测一次（可在插件设置页调整），监控台编辑表单、监控列表与台前调度详情卡均支持明文查看 API Key 与一键复制，日志与通知正文仍不输出明文。
- **台前调度首页卡片**：
  - 侧边缩略卡列以 3D 透视倾角停靠屏幕左侧或右侧，按紧急程度自动排序（综合到期紧急度与流量预警级别，已过期 → 紧急 → 临期 → 正常）。
  - 超出最大槽位数时自动将剩余项目错位叠放（Stack）至「更多监控」叠卡；支持聚光灯悬停展平窥视、卡间飞入飞出并发切换（Ghost 退场 + 主卡入场）、点击收起归位原缩略槽位，以及「自动隐藏、阶梯滑出」模式。
  - 台前主卡展示剩余天数倒计时、周期进度、**流量已用/剩余进度条与上下行明细**、续费周期、费用、备注，支持**一键直达续费链接**、**已续费顺延下期**（自动跳过大月/闰年边界，例如 `2026-01-31` 月付顺延至 `2026-02-28`）、**立即同步订阅**、快速跳转监控台编辑，以及一键打开监控台总览。
  - 严格遵循指针穿透，不遮挡起始页搜索框与导航点击；默认跟随 Startpage 明暗主题。
- **实时读取通知渠道与按项分流路由**：
  - 自动通过 `startpage.ext-notify.status`（需「通知」插件 `2.2.0+`）实时读取已配置好的发送渠道与预设类型，无需手动输入目标名称。
  - 在监控台的通知渠道栏可直接选择全局「默认渠道」、一键发送汇总测试或跳转通知插件配置；新建/编辑任意监控项时，可为其单独选择 **1 个或多个通知渠道**，也可保持「跟随默认」。
  - 到期告警、流量阈值告警与订阅连续同步异常均按实际接收渠道分组批量合并投递（同一渠道合并为一条通知）；若部分渠道投递失败，仅成功渠道对应的去重状态会被记录，失败项会在下次检查自动重试。
- **后台定时巡检与防刷屏告警**：
  - 服务端按配置间隔自动检查，到达提醒阈值（默认到期提前 `30, 7, 3, 1, 0` 天；默认流量已用 `80, 90, 95`%）或已过期/用尽时，通过 `startpage.ext-notify.send` 同进程通道批量推送提醒。
  - 提醒状态持久化在服务端 `plugin-storage` 中，同一到期日或流量档位只会触发一次通知，避免重复骚扰；续费顺延、修改到期日或月度流量重置后自动重置对应去重记录。
  - 支持每天 / 每周一汇总简报，并在设置页提供「立即同步全部订阅」「立即检查并推送提醒」与「立即发送一条汇总消息」动作按钮。
- **跨插件适配与直接上报扩展**：
  - 支持其他同进程后端插件通过 `node:diagnostics_channel` 向监控插件直接上报或提供监控项（主动推送 `startpage.ext-monitor.report.v1` + 声明式数据源 `startpage.ext-monitor.sources.v1` + 就绪广播 `startpage.ext-monitor.ready.v1`），既可上报已有的 `manual` / `subscription` / `ai` 监控项（无需暴露敏感订阅链接或 API Key），也可上报全新自定义 `kind`（支持自定义分类名、角标、主视觉指标、进度条、多行通用指标 `metrics`、附加字段 `fields` 与自定义告警 `alerts`）。
  - 支持其他后端插件通过 `startpage.ext-monitor.ai-providers.v1` 注入新的 AI 订阅平台预设（类似 `ext-notify-push-lite`），动态呈现在监控台新建/编辑表单中并接入统一的同步、解析与阈值告警引擎。
  - 用户可在监控台中为任意外部上报项单独覆盖「通知渠道」「提前提醒天数」与「启停状态」，且支持在来源插件暂未活跃时查看/清理持久化离线缓存。

## 配置说明

### 1. 插件基础设置（设置 → 插件设置 → 到期监控）

- **外观与台前调度**：配置是否在首页显示台前调度卡片、侧边停靠位置（左/右，同时控制监控台入口按钮与台前调度卡片）、自动贴边隐藏、默认展开及最大槽位数。台前调度（含侧边入口）和监控台弹窗可独立选择深色、浅色、跟随 Startpage 或跟随操作系统，两者默认均为「跟随 Startpage」。
- **节点订阅同步**：配置订阅自动同步间隔（小时，默认 6）、默认流量预警阈值（默认 `80,90,95`%）、默认请求 `User-Agent`（默认 `clash-verge/v2.0.0`）、可选订阅请求代理（`secret` 敏感字段，仅服务端使用），以及「立即同步全部订阅」动作按钮。
- **AI 订阅监控**：配置 AI 自动检测间隔（分钟，默认 10）、默认低余额预警阈值（默认 `10,5,1`）、默认配额预警阈值（默认 `80,90,95`%），以及「立即同步全部 AI 监控」动作按钮。
- **到期提醒与通知**：配置是否开启到期提醒通知、默认提前提醒天数、自动检查频率（分钟）、定期汇总简报与汇总发送时间，以及「立即检查并推送提醒」「立即发送一条汇总消息」动作按钮（发送渠道直接在首页「监控台」弹窗中可视化下拉/点选，无需手填）。

### 2. 监控项目管理（首页侧边「监控台」弹窗）

点击屏幕左侧或右侧台前调度卡片上方的 **监控台** 按钮打开弹窗：

- 通知渠道栏：实时显示与「通知」插件的连接状态及可用渠道数，可直接在下拉框中切换「默认渠道」、点击「发汇总测试」或一键前往「通知插件设置」。
- 新建或编辑监控项：
  - **手动到期**：填写名称、到期日期（`YYYY-MM-DD`，支持 `+1月` / `+3月` / `+1年` 快捷推算）、续费周期、费用、提前提醒天数（留空继承全局默认）、**通知渠道**（可点选 1 个或多个渠道，或选「跟随默认」）、续费链接、备注与启用开关。
  - **机场 / 节点订阅**：贴入订阅链接并点击「读取订阅信息」预览并自动预填到期日期/官网链接，可配置流量预警阈值（留空继承全局默认）与自定义请求 `User-Agent`；编辑已有订阅项时会自动回填已保存的订阅链接，支持明文查看、复制与修改。
  - **AI 订阅**：选择平台（DeepSeek / OpenCode Go）、输入 API Key 并点击「读取账号信息」预览实时余额或配额并自动预填名称与控制台链接，可按平台覆盖低余额阈值、配额阈值或告警推送窗口；编辑时会自动回填已保存的 API Key，支持明文查看、复制与修改。
- 列表总览与详情：采用紧凑总览列表按「启用中 / 已停用」分组呈现，支持按状态（全部 / 已过期 / 临期·紧急 / 正常 / 已停用）与关键词（支持按渠道名称、订阅域名搜索）检索、行内快速启停开关与直达编辑；点击任意监控项可进入内置详情页查看完整指标并执行同步、顺延下期、跳转续费、启停与删除确认。

> 若未安装 `ext-notify`，首页台前调度卡片、监控台弹窗、订阅同步与一键顺延等功能仍可正常使用；触发推送告警或汇总时会提示未检测到通知插件。

## 跨插件适配与上报协议

`ext-monitor` 通过 Node.js 内置 `node:diagnostics_channel` 暴露 4 个同进程扩展通道，供其他后端插件（例如长期通、NAS 状态、SSL 证书、新 AI 平台扩展等）零耦合接入：

### 1. 主动推送监控项：`startpage.ext-monitor.report.v1`

外部插件向 `channel('startpage.ext-monitor.report.v1')` 发布消息，支持以下 `action`：

- `status`：查询监控插件当前是否就绪及已注册的外部源、AI 平台列表。
- `replace`：按 `source` 原子替换该来源的全部监控项（单来源最多 100 项，全局外部项合计最多 500 项）。
- `upsert`：按 `source` 增量新增或更新单条（`item`）或多条（`items`）监控项。
- `remove`：按 `ids`（或 `all: true`）移除指定来源的监控项。

通用控制参数：

- `version`: 固定为 `1`。
- `source`: 字符串或 `{ id, name?, pluginId? }`（`pluginId` 用于在卡片与监控台提供「来源设置」直达按钮）。
- `persist`: 布尔值，设为 `true` 时将上报项快照持久化至 `ext-monitor` 存储；来源插件未挂载时仍可在界面展示为「离线缓存」并允许用户手动删除。
- `triggerCheck`: 布尔值，设为 `true` 时在上报完成后立刻触发一次巡检与告警推送。
- `signal`: 可选 `AbortSignal`（通常传入插件自身的生命周期信号），信号中止时自动卸载内存中的上报项。
- `sync`: 可选 `(externalId, { signal, nowMs }) => Promise<void | { ok?: boolean, items?: object[], error?: string }>` 回调，支持用户在卡片/监控台点击「立即同步」触发刷新。
- `syncIntervalMinutes`: 可选正整数（1–1440），配合后台巡检周期自动触发 `sync()`。
- `respond`: 可选回调 `(result) => void`。

示例（自定义种类 + 通用指标 + 自定义告警）：

```js
import { channel } from 'node:diagnostics_channel';

const reportCh = channel('startpage.ext-monitor.report.v1');
reportCh.publish({
  version: 1,
  action: 'replace',
  source: { id: 'ext-ssl', name: 'SSL 证书助手', pluginId: 'ext-ssl' },
  persist: true,
  triggerCheck: true,
  signal: lifecycle.signal,
  items: [
    {
      externalId: 'example.com',
      kind: 'ssl',
      kindLabel: 'SSL 证书',
      badge: 'TLS',
      name: 'example.com 主站证书',
      expireDate: '2027-01-15',
      status: 'warning',
      statusText: '即将到期',
      hero: { value: '12', unit: '天有效', compact: '剩 12 天' },
      progress: 0.85,
      metrics: [
        { key: 'days', label: '剩余有效期', value: '12 天', percent: 85, status: 'warning' },
      ],
      fields: [
        { label: '签发机构', value: "Let's Encrypt" },
        { label: '绑定域名', value: 'example.com', mono: true, copyValue: 'example.com' },
      ],
      alerts: [
        { key: 'expiring-14d', level: 'warning', tag: '[证书临期]', message: '证书将在 12 天后过期' },
      ],
    },
  ],
  respond(res) {
    // { ok: true, sourceId: 'ext-ssl', count: 1, ids: ['ext:ext-ssl:example.com'], skipped: [] }
  },
});
```

也支持直接上报已有种类，且不要求提供原始敏感凭据：
- `kind: 'subscription'`：`subscriptionUrl` 可省略，直接上报 `subscription: { upload, download, used, total, remaining, expireTimestamp, neverExpires, lastSyncAt, lastSyncOk }` 即可参与流量进度展示与阈值告警。
- `kind: 'ai'`：`aiApiKey` 可省略，`aiProvider` 可使用任意自定义平台标识，直接上报 `ai: { mode: 'balance' | 'quota', totalBalance, currency, windows, ... }` 即可展示余额/配额窗口并触发告警。

### 2. 拉取式数据源适配器：`startpage.ext-monitor.sources.v1`

外部插件订阅 `channel('startpage.ext-monitor.sources.v1')`，在 `query?.version === 1` 时调用 `query.provide(...)` 注册数据源：

```js
import { channel } from 'node:diagnostics_channel';

channel('startpage.ext-monitor.sources.v1').subscribe(query => {
  if (query?.version !== 1 || typeof query.provide !== 'function') return;
  query.provide({
    source: { id: 'ext-nas', name: 'NAS 监控', pluginId: 'ext-nas' },
    signal: lifecycle.signal,
    syncIntervalMinutes: 15,
    getItems() {
      return [/* 与 report.v1 相同结构的监控项数组 */];
    },
    async sync(externalId, { signal, nowMs }) {
      // 可选：拉取最新状态，返回 { ok: true } 或 { ok: true, items: [...] }
    },
  });
});
```

### 3. 监控插件就绪广播：`startpage.ext-monitor.ready.v1`

当 `ext-monitor` 后于业务插件启动时，会在挂载完成并订阅好 `report.v1` 后向 `channel('startpage.ext-monitor.ready.v1')` 发布 `{ version: 1, ready: true, pluginId: 'ext-monitor', pluginVersion }`。主动推送型插件可同时订阅该通道以在监控插件重装/重载后自动补报数据。

### 4. AI 平台预设适配器：`startpage.ext-monitor.ai-providers.v1`

类似 `ext-notify-push-lite` 的扩展模式，外部插件可订阅 `channel('startpage.ext-monitor.ai-providers.v1')` 为监控台「AI 订阅」注入新的平台预设（不允许覆盖内置 `deepseek` 与 `opencode-go`）：

```js
import { channel } from 'node:diagnostics_channel';

channel('startpage.ext-monitor.ai-providers.v1').subscribe(query => {
  if (query?.version !== 1 || typeof query.provide !== 'function') return;
  query.provide({
    id: 'openrouter',
    label: 'OpenRouter',
    mode: 'balance', // 或 'quota'（quota 模式支持 rolling/weekly/monthly 及自定义窗口键）
    modeTag: '按量余额',
    defaultName: 'OpenRouter',
    consoleUrl: 'https://openrouter.ai/settings/credits',
    keyPlaceholder: 'sk-or-v1-…',
    description: 'OpenRouter 账户剩余额度监控',
    sourcePluginId: 'ext-monitor-openrouter',
    signal: lifecycle.signal,
    async fetch(apiKey, { signal, nowMs, timeoutMs }) {
      // 返回 { ok: true, data: { currency: 'USD', totalBalance: 18.5, isAvailable: true } }
      // 或 quota 模式：{ ok: true, data: { windows: { daily: { label: '每日', percent: 42, status: 'ok' } } } }
    },
  });
});
```

## 后端接口

所有接口位于 `/api/plugins/ext-monitor/backend/` 下（沿用 Startpage 登录鉴权）：

- `GET summary`：获取当前评估后的监控列表（含外部插件上报项与 `externalSources` 来源摘要、`ai.providers` 动态可用 AI 平台列表）、各状态计数、外观/订阅配置及通知渠道实时联动状态。
- `GET notify/channels`：实时读取通知插件（`ext-notify`）中已配置的可用渠道列表与默认渠道配置。
- `POST notify/default-profile`：传入 `{ profile }`，持久化监控台的默认通知渠道（传空字符串表示跟随通知插件默认）。
- `POST items/save`：新增或编辑单个监控项（传入 `id` 为更新，省略为新建）；若 `id` 为外部上报项（`ext:...`），则仅保存本地覆盖配置（`enabled`、`notifyProfiles`、`remindDays`）。
- `POST items/delete`：传入 `{ id }`，删除对应监控项并清理其提醒记录（实时托管且未持久化的外部项会提示在来源插件中移除，持久化或离线缓存的外部项可直接删除）。
- `POST items/toggle`：传入 `{ id, enabled }`，启停对应监控项（支持外部上报项的本地启停覆盖）。
- `POST subscriptions/parse`：传入 `{ url?, itemId?, userAgent? }`，在服务端拉取并解析订阅到期时间、流量与面板元数据，返回脱敏预览信息。
- `POST subscriptions/sync`：传入 `{ id?, draft? }`，强制同步单个或全部已启用订阅项（支持传入 `{ draft }` 预览设置页未保存的代理或 UA 参数）。
- `POST ai/parse`：传入 `{ provider, apiKey?, itemId? }`，在服务端校验 API Key 并实时拉取内置或扩展 AI 平台余额/配额，返回脱敏预览信息与默认名称/控制台链接。
- `POST ai/sync`：传入 `{ id?, draft? }`，强制同步单个或全部已启用的 AI 订阅监控项。
- `POST external/sync`：传入 `{ id?, sourceId? }`，触发指定外部上报项或全部可同步外部来源的 `sync()` 刷新。
- `POST renew`：传入 `{ id }`，将对应周期性监控项的到期日期顺延一个周期并重置其到期提醒记录。
- `POST check`：立即执行一次巡检（非草稿模式下会先同步到达同步周期的订阅、AI 与外部来源，支持传入 `{ draft }` 预览设置页未保存的草稿参数）。
- `POST test-summary`：立即把当前汇总状态发送到通知渠道（支持 `{ draft }`）。
