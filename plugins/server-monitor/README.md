# 服务器监控

`ext-server-monitor` 通过 SSH 读取 Linux、Windows Server 和 macOS 资源，在「到期监控」的首页卡片和监控台显示。Startpage 服务端已随插件获得 SSH 客户端，目标服务器只需开放可达的 SSH 服务并允许账户执行采集命令。

## 添加服务器

1. 安装或更新并启用「到期监控」**1.7.0-beta1**，再安装「服务器监控」。需要推送时，在「通知」插件中配置渠道并启用监控台通知。
2. 打开「监控台 → 新建监控 → 服务器监控」，填写名称、主机、端口和用户名。默认自动识别系统，也可手动指定。
3. 选择密码或未加密的 SSH 私钥。可预填主机 SHA256 指纹，留空时信任首次连接并在保存时记录指纹。点击「测试连接」后可核对指纹。
4. 设置每台主机的**采集间隔**（默认 30 秒，可填 5～86400 秒）和**资源告警阈值**（默认 90%，填 0 关闭资源告警）。新增或保存已启用的服务器时会连接并采集一次。停用时仅保存配置，修改采集间隔会保留上次成功采集的数据。主动点击「测试连接」仍会发起连接。
5. 在列表中点「配置」修改间隔或删除服务器。编辑时凭据留空可沿用，变更主机、端口、用户或认证方式时需重新输入。通知渠道由监控台单独保存。

服务端后台按间隔发起 SSH 连接，关闭页面后仍会采集。同一台主机上次采集未结束时跳过本次。监控台停用单台服务器后，插件停止该设备的定时器并取消正在进行的后台采集，批量同步也会跳过它。重新启用时立即采集一次，随后恢复定时采集。插件重载时先查询启停状态，再启动采集。

## 指标与告警

- 采集 CPU、内存、系统盘使用率、网卡合计上下行速率及系统运行时间。Linux 读取 `/proc` 和 `df`，macOS 使用 `top`、`vm_stat`、`netstat` 等系统工具，Windows Server 使用 Windows PowerShell 和 CIM。
- CPU、内存或系统盘达到阈值，以及 SSH 采集失败时，由监控台在巡检时处理告警和去重。采集失败时详情保留上次成功数据及时间。
- 侧栏卡片与监控台入口同宽，分三行显示 CPU、内存和系统盘。点击查看当前用量、资源使用趋势和上下行速率。在趋势图上移动指针或按住拖动可查看各次采样。
- 趋势图在内存中保留最近 60 次成功采样，重启或重载服务器监控插件后重新累计。卡片随页面可见时的摘要刷新更新。
- 连接配置和凭据以明文保存在 Startpage 服务端的 `plugin-storage/ext-server-monitor.json` 中。监控摘要和编辑表单不回传密码或私钥。建议使用专用低权限账号，并限制数据目录、备份和 Startpage 管理端的访问。

## SSH 客户端

`ssh2.mjs` 为 ssh2 1.17.0 的客户端打包文件，第三方许可见 [THIRD-PARTY.txt](THIRD-PARTY.txt)。在空的临时目录中执行以下命令可重新生成该文件。

```sh
npm install --ignore-scripts --omit=optional ssh2@1.17.0
echo "import Client from 'ssh2/lib/client.js'; export default Client;" > client.mjs
npx esbuild@0.25.12 client.mjs --bundle --format=esm --platform=node --target=node22 --minify \
  --banner:js='// ssh2 1.17.0 client. See THIRD-PARTY.txt for licenses.
import {createRequire} from "node:module";const require=createRequire(import.meta.url);const __dirname=import.meta.dirname;' \
  --outfile=ssh2.mjs
```
