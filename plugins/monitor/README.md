# 到期监控

`ext-monitor` 是适用于 Startpage 1.3.0+ 的前后端一体监控插件：支持手动到期监控、**机场 / 节点订阅自动监控**、**AI 订阅 / 额度监控**（内置 DeepSeek 与 OpenCode Go，并支持其他插件动态扩展新平台）以及**跨插件监控项上报与自定义监控种类扩展**，通过「插件设置页」配置基础外观、订阅与 AI 同步参数及后台通知策略，通过首页侧边独立的「监控台」弹窗管理监控项目，并在首页以参考 macOS **台前调度（Stage Manager）** 的侧边 3D 透视卡片展示倒计时、流量余量、AI 余额/配额使用率及外部插件上报指标，同时在服务端后台定时同步与巡检、自动去重后联动[通知渠道](../notify/README.md)（`ext-notify`）推送告警。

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
  - 监控台编辑表单、监控列表及监控台详情均支持明文查看订阅链接与一键复制；通知正文与异常提示仍不会泄漏原始订阅链接。
- **AI 订阅 / 额度自动监控（DeepSeek & OpenCode Go）**：
  - 在监控台新建/编辑时切换为「AI 订阅」，选择平台并粘贴 API Key 后点击「读取账号信息」即可校验 Key 并自动预填名称与控制台/充值链接；到期日期为可选项。
  - **DeepSeek**（`GET https://api.deepseek.com/user/balance`）：监控总余额、充值余额、赠金余额与账户可用状态，支持配置阶梯低余额预警阈值（默认 `10, 5, 1`）与余额耗尽告警，充值回升后自动重置对应去重状态。
  - **OpenCode Go**（`GET https://opencode.ai/zen/go/v1/usage`，404 时自动回退 `/inference/go/v1/usage`）：同时展示 **5小时 / 周 / 月** 三个配额窗口的使用率进度条与重置倒计时，支持配置百分比预警阈值（默认 `80, 90, 95`%）与告警推送窗口（默认仅推送周 / 月窗口，避免 5 小时窗口高频打扰），窗口重置后自动清空已通知记录。
  - 服务端默认每 **10 分钟**自动检测一次（可在插件设置页调整），监控台编辑表单、监控列表与监控台详情均支持明文查看 API Key 与一键复制，日志与通知正文仍不输出明文。
- **台前调度首页卡片**：
  - 侧边缩略卡列以 3D 透视倾角停靠屏幕左侧或右侧，默认按紧急程度自动排序（综合到期紧急度与流量预警级别，已过期 → 紧急 → 临期 → 正常）。
  - 在卡片区域使用滚轮、触控板或手指上下滑动，查看其余监控项。顶部「监控台」按钮保持固定。
  - 点击卡片打开该项详情。点击「监控台」打开全部监控项列表。
  - 监控台详情展示剩余天数倒计时、周期进度、**流量已用/剩余进度条与上下行明细**、续费周期、费用、备注，支持**一键直达续费链接**、**已续费顺延下期**（自动跳过大月/闰年边界，例如 `2026-01-31` 月付顺延至 `2026-02-28`）、**立即同步订阅**、编辑及返回监控台总览。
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

- **外观与台前调度**：配置是否在首页显示台前调度卡片、侧边停靠位置（左/右，同时控制监控台入口按钮与台前调度卡片）、自动贴边隐藏及单屏最多显示卡片数（2～8，默认 5）。可滚动查看全部卡片，屏幕较矮时可见数量会自动减少。台前调度（含侧边入口）和监控台弹窗可独立选择深色、浅色、跟随 Startpage 或跟随操作系统，两者默认均为「跟随 Startpage」。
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
- 停用后，节点订阅和 AI 订阅不再执行巡检同步、批量同步、单项同步或保存时的自动采集。手动点击「读取订阅信息」「读取账号信息」仍会发起请求。
- **拖动排序**：拖动总览每行左侧的六点手柄，可在「启用中」「已停用」各组内调整顺序。搜索或筛选时仅移动可见项。松手后自动保存，台前调度按此顺序展示已启用且允许显示的监控项。
- **单项卡片显示**：点击总览每行的眼睛按钮切换。默认显示，隐藏后监控、采集、提醒、总览与排序保持不变。停用项的显示偏好在重新启用后生效。
- 手动排序后，新项目排在已排序项目之后。手动排序不改变告警、通知或入口的紧急状态提示。
- 列表总览与详情：采用紧凑总览列表按「启用中 / 已停用」分组呈现，支持按状态（全部 / 已过期 / 临期·紧急 / 正常 / 已停用）与关键词（支持按渠道名称、订阅域名搜索）检索、行内快速启停开关与直达编辑；点击任意监控项可进入内置详情页查看完整指标并执行同步、顺延下期、跳转续费、启停与删除确认。

> 若未安装 `ext-notify`，首页台前调度卡片、监控台弹窗、订阅同步与一键顺延等功能仍可正常使用；触发推送告警或汇总时会提示未检测到通知插件。

## 跨插件适配与上报协议

`ext-monitor` 通过 Node.js 内置 `node:diagnostics_channel` 暴露 4 个同进程扩展通道，供其他后端插件（例如长期通、NAS 状态、SSL 证书、新 AI 平台扩展等）零耦合接入：

### 1. 主动推送监控项：`startpage.ext-monitor.report.v1`

外部插件向 `channel('startpage.ext-monitor.report.v1')` 发布消息，支持以下 `action`：

- `status`：查询监控插件当前是否就绪及已注册的外部源、AI 平台列表。
- `enabled`：传入 `source` 查询该来源的启停状态，可附带 `externalId` 查询单项，见下方示例。
- `replace`：按 `source` 原子替换该来源的全部监控项（单来源最多 100 项，全局外部项合计最多 500 项）。
- `upsert`：按 `source` 增量新增或更新单条（`item`）或多条（`items`）监控项。
- `remove`：按 `ids`（或 `all: true`）移除指定来源的监控项。

通用控制参数：

- `version`: 固定为 `1`。
- `source`: 字符串或 `{ id, name?, pluginId? }`（`pluginId` 用于在卡片与监控台提供「来源设置」直达按钮）。
- `persist`: 布尔值，设为 `true` 时将上报项快照持久化至 `ext-monitor` 存储；来源插件未挂载时仍可在界面展示为「离线缓存」并允许用户手动删除。
- `triggerCheck`: 布尔值，设为 `true` 时在上报完成后立刻触发一次巡检与告警推送。
- `signal`: 可选 `AbortSignal`（通常传入插件自身的生命周期信号），信号中止时自动卸载内存中的上报项。
- `sync`: 可选 `(externalId, { signal, nowMs, isEnabled }) => Promise<void | { ok?: boolean, items?: object[], error?: string }>` 回调，支持用户在卡片/监控台点击「立即同步」触发刷新。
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

#### 查询启停状态与订阅变更

在数据源注册或上报后查询一次。若监控插件后启动或重载，在收到 `startpage.ext-monitor.ready.v1` 后重新查询。返回的 `states` 按来源内的 `externalId` 索引，已合并监控台的设置。传入 `externalId` 时，`enabled` 为单项状态，未知项为 `undefined`。

```js
const source = 'ext-nas';
const changes = channel('startpage.ext-monitor.enabled.v1');
function onChange({ sourceId, externalId, enabled }) {
  if (sourceId === source) setPolling(externalId, enabled);
}
changes.subscribe(onChange);
lifecycle.signal.addEventListener('abort', () => changes.unsubscribe(onChange));

function loadEnabled() {
  channel('startpage.ext-monitor.report.v1').publish({
    version: 1, action: 'enabled', source, externalId: 'home',
    respond({ states, signal }) {
      for (const [id, enabled] of Object.entries(states)) setPolling(id, enabled);
      signal.addEventListener('abort', stopAllPolling, { once: true, signal: lifecycle.signal });
    },
  });
}
const ready = channel('startpage.ext-monitor.ready.v1');
ready.subscribe(loadEnabled);
lifecycle.signal.addEventListener('abort', () => ready.unsubscribe(loadEnabled));
loadEnabled();
```

监控台通过列表开关或配置表单修改启停状态后，写入成功且状态发生变化时发布 `{ version: 1, sourceId, externalId, enabled }`。来源插件实现示例中的 `setPolling` 和 `stopAllPolling`，负责启停自己的定时器和正在进行的采集。未接入事件的独立采集任务仍由来源插件控制。

- `getItems({ isEnabled })` 返回包括停用项在内的本地快照。在此回调中用 `isEnabled(externalId, defaultEnabled = true)` 读取用户设置。查询 `enabled` 会读取快照，在 `getItems` 内再次发起该查询会递归。
- `sync(externalId, { signal, nowMs, isEnabled })` 可调用 `isEnabled(id)` 读取本次同步的状态。全部启用时沿用整源同步（`externalId === null`），有停用项时只对启用项逐个调用。全部停用时跳过同步。来源没有上报任何项目时仍允许整源发现新项目。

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

### 5. 自定义卡片

沿用上面的推送或拉取协议。监控项可带任意 JSON 格式的 `cardData`，例如 NAS 数据源返回以下对象。该字段会进入前端摘要，开启持久化时也会写入缓存，请勿放入密钥。

```js
{
  externalId: 'home', kind: 'nas', name: '家庭 NAS',
  hero: { value: '42', unit: '%', compact: 'CPU 42%' },
  cardData: { cpu: 42, history: [25, 30, 70, 51, 42] },
}
```

接入插件的前端通过同一页面的 `window` 注册渲染函数。第一个参数与后端的 `source.id` 一致。在插件 `mount` 中调用 `installCards()`，保存返回的函数并在 `unmount` 中调用。

```js
function installCards() {
  const query = 'startpage.ext-monitor.cards.v1';
  const changed = () => window.dispatchEvent(new Event('startpage.ext-monitor.cards-changed.v1'));
  function register({ detail }) {
    detail.provide('ext-nas', {
      thumbnail({ container, item }) {
        container.style.cssText = 'display:grid;align-content:center;gap:4px';
        const value = document.createElement('strong');
        value.textContent = 'CPU ' + item.cardData.cpu + '%';
        value.style.color = '#3685ec';
        container.append(item.name, value);
      },
      detail({ container, item, refresh, signal }) {
        const bars = document.createElement('div');
        bars.style.cssText = 'height:80px;display:flex;align-items:end;gap:4px';
        for (const value of item.cardData.history) {
          const bar = document.createElement('div');
          bar.style.cssText = 'flex:1;background:#3685ec;border-radius:4px';
          bar.style.height = value + '%';
          bar.title = value + '%';
          bars.append(bar);
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.style.cssText = 'margin-top:12px;padding:6px 12px;border:0;border-radius:8px;background:#2463c9;color:white;cursor:pointer';
        button.textContent = '刷新数据';
        button.addEventListener('click', refresh, { signal });
        container.append('CPU 使用率', bars, button);
      },
    });
  }
  window.addEventListener(query, register);
  changed();
  return () => {
    window.removeEventListener(query, register);
    changed();
  };
}
```

- `thumbnail` 接管单项缩略按钮内部，点击仍打开详情。所有显示项都使用独立缩略卡（`count` 为 1），滚动列表不再调用 `stack`。
- 点击缩略卡后，监控台使用 `detail` 渲染详情正文，也可以用 `console` 覆盖。外框、标题、关闭和底部操作由监控插件管理。
- 每个函数接收 `{ container, item, view, signal, refresh }`。根据 `item.kind` 或 `item.external.externalId` 自由分派，直接往容器写入 DOM、SVG、Canvas 或挂载组件。需要测量布局时等到下一帧。重绘、关闭或卸载会中止该视图的 `signal`，可用于销毁图表、取消请求或清理定时器。`refresh()` 重新读取监控摘要。
- 只有未提供对应函数时才使用默认模板。渲染函数的返回值不参与模板选择。卡片和表单的渲染异常直接抛出，由接入插件排查。

### 6. 在监控台注册可新建的类型

在上一节的 `register` 中按数据源一次性提供 `types`。每个键对应后端上报的 `kind`，例如 `ext-nas` 的 `nas`。不同来源可以使用相同的种类名。类型注册独立于已上报的实例，设备列表为空时也能新建。

```js
detail.provide('ext-nas', {
  types: {
    nas: {
      label: 'NAS',
      thumbnail: drawThumbnail,
      detail: drawDetail,
      editor({ container, item, signal, done }) {
        const form = document.createElement('form');
        const name = document.createElement('input');
        name.placeholder = '设备名称';
        name.required = true;
        name.value = item?.name || '';
        const submit = document.createElement('button');
        submit.textContent = item ? '保存设备' : '添加 NAS';
        form.append(name, submit);
        container.append(form);
        form.onsubmit = async event => {
          event.preventDefault();
          await saveDevice({ id: item?.external.externalId, name: name.value }, signal);
          await done();
        };
      },
    },
  },
});
```

- `drawThumbnail`、`drawDetail` 对应上节的渲染函数。每个视图优先使用类型自己的渲染函数，缺少时沿用来源级渲染函数，两者都未提供时使用内置卡片。
- 提供 `editor` 后，类型出现在新建和编辑表单中。切换同一来源下的类型时由插件处理原记录。跨来源切换会打开新建表单，原记录仍保留。新建时 `item` 为 `null`，编辑时传入已有监控项。切换类型、退出编辑或卸载时 `signal` 会中止。
- 示例的 `saveDevice` 由接入插件实现。插件自行保存、修改或删除设备，通过前述推送或拉取协议更新列表，保持每台设备的 `externalId` 稳定。成功后调用 `done()` 返回上一页并刷新。监控台继续单独管理通知和启停设置。

## 后端接口

所有接口位于 `/api/plugins/ext-monitor/backend/` 下（沿用 Startpage 登录鉴权）：

- `GET summary`：获取当前评估后的监控列表（含外部插件上报项与 `externalSources` 来源摘要、`ai.providers` 动态可用 AI 平台列表）、各状态计数、外观/订阅配置及通知渠道实时联动状态。
- `GET notify/channels`：实时读取通知插件（`ext-notify`）中已配置的可用渠道列表与默认渠道配置。
- `POST notify/default-profile`：传入 `{ profile }`，持久化监控台的默认通知渠道（传空字符串表示跟随通知插件默认）。
- `POST items/save`：新增或编辑单个监控项（传入 `id` 为更新，省略为新建）；若 `id` 为外部上报项（`ext:...`），则仅保存本地覆盖配置（`enabled`、`notifyProfiles`、`remindDays`）。
- `POST items/delete`：传入 `{ id }`，删除对应监控项并清理其提醒记录（实时托管且未持久化的外部项会提示在来源插件中移除，持久化或离线缓存的外部项可直接删除）。
- `POST items/reorder`：传入 `{ ids: [...] }`，按展示顺序列出全部监控项 ID（含停用项和外部项）。摘要中的 `itemOrder` 保存手动顺序，`items` 保留紧急程度顺序。
- `POST items/stage`：传入 `{ id, showOnStage: false }` 隐藏该监控项的台前调度卡片，传入 `true` 恢复。返回更新后的 `summary`，各项的 `showOnStage` 表示显示偏好，独立于 `enabled`。内置项和外部上报项均支持。
- `POST items/toggle`：传入 `{ id, enabled }`，启停对应监控项（支持外部上报项的本地启停覆盖）。
- `POST subscriptions/parse`：传入 `{ url?, itemId?, userAgent? }`，在服务端拉取并解析订阅到期时间、流量与面板元数据，返回脱敏预览信息。
- `POST subscriptions/sync`：传入 `{ id?, draft? }`，强制同步单个或全部已启用订阅项（支持传入 `{ draft }` 预览设置页未保存的代理或 UA 参数）。
- `POST ai/parse`：传入 `{ provider, apiKey?, itemId? }`，在服务端校验 API Key 并实时拉取内置或扩展 AI 平台余额/配额，返回脱敏预览信息与默认名称/控制台链接。
- `POST ai/sync`：传入 `{ id?, draft? }`，强制同步单个或全部已启用的 AI 订阅监控项。
- `POST external/sync`：传入 `{ id?, sourceId? }`，触发指定外部上报项或全部可同步外部来源的 `sync()` 刷新。
- `POST renew`：传入 `{ id }`，将对应周期性监控项的到期日期顺延一个周期并重置其到期提醒记录。
- `POST check`：立即执行一次巡检（非草稿模式下会先同步到达同步周期的订阅、AI 与外部来源，支持传入 `{ draft }` 预览设置页未保存的草稿参数）。
- `POST test-summary`：立即把当前汇总状态发送到通知渠道（支持 `{ draft }`）。
