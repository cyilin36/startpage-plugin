import { randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { text } from 'node:stream/consumers';
import { collect, commands } from './collect.mjs';

export const manifest = {
  id: 'ext-server-monitor',
  name: '服务器监控',
  version: '1.0.0-beta1',
  identifiers: [],
  permissions: ['data.storage'],
  prerequisites: [{ id: 'ext-monitor', name: '到期监控' }],
  description: '通过 SSH 定时采集 Linux、Windows Server 和 macOS 的资源和运行状态。',
};

const reports = channel('startpage.ext-monitor.report.v1');
const sources = channel('startpage.ext-monitor.sources.v1');
const ready = channel('startpage.ext-monitor.ready.v1');
const enabledChanges = channel('startpage.ext-monitor.enabled.v1');

function readConfig(input, previous) {
  const name = input.name.trim();
  const host = input.host.trim();
  const username = input.username.trim();
  const { auth, system, port, interval, threshold } = input;
  if (!name || !host || !username) throw new Error('请填写名称、主机和用户名。');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SSH 端口无效。');
  if (!Number.isInteger(interval) || interval < 5 || interval > 86400) throw new Error('采集间隔为 5 至 86400 秒。');
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 100) throw new Error('告警阈值为 0 至 100。');
  if (system !== 'auto' && !Object.hasOwn(commands, system)) throw new Error('请选择系统类型。');
  if (!['password', 'key'].includes(auth)) throw new Error('请选择认证方式。');
  const sameHost = previous?.host === host && previous.port === port;
  const reuse = sameHost && previous.username === username && previous.auth === auth;
  const secret = input.secret || (reuse && previous.secret);
  if (!secret) throw new Error('请填写 SSH 凭据，变更连接信息后需要重新输入。');
  const fingerprint = sameHost ? previous.fingerprint : input.fingerprint?.trim();
  return { id: previous?.id || randomUUID(), name, host, username, port, system, auth, secret, fingerprint, interval, threshold };
}

function bytes(n) {
  const i = Math.max(0, Math.min(4, Math.floor(Math.log2(n || 1) / 10)));
  return (n / 1024 ** i).toFixed(1) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][i];
}

function update(state, sample, error) {
  const now = new Date().toISOString();
  state.sync = { lastSyncAt: now, lastSyncOk: !error, lastSyncError: error };
  state.alerts = [];
  if (error) {
    state.alerts.push({ key: 'ssh', level: 'critical', message: 'SSH 采集失败：' + error });
    return;
  }
  const { cpu, ram, ramTotal, disk, diskTotal, rx, tx, uptime } = sample;
  const { threshold } = state.config;
  function usage(key, label, value, total) {
    const percent = Math.round((total ? value / total * 100 : value) * 10) / 10;
    const warning = threshold > 0 && percent >= threshold;
    if (warning) state.alerts.push({ key, level: 'warning', message: label + ' 使用率 ' + percent + '%，达到阈值 ' + threshold + '%' });
    return { key, label, value: percent + '%', percent, status: warning ? 'warning' : 'normal',
      sub: total ? bytes(value) + ' / ' + bytes(total) : '' };
  }
  state.metrics = [
    usage('cpu', 'CPU', cpu), usage('ram', '内存', ram, ramTotal), usage('disk', '系统盘', disk, diskTotal),
    { label: '下行', value: bytes(rx) + '/s' }, { label: '上行', value: bytes(tx) + '/s' },
    { label: '运行时间', value: Math.floor(uptime / 86400) + ' 天 ' + Math.floor(uptime / 3600 % 24) + ' 时 ' + Math.floor(uptime / 60 % 60) + ' 分' },
  ];
  state.system = sample.system;
  state.lastSuccess = now;
  state.history.push([now, ...state.metrics.slice(0, 3).map(m => m.percent), rx, tx]);
  if (state.history.length > 60) state.history.shift();
}

function item(state) {
  const { config, system, sync, metrics, alerts, history, lastSuccess } = state;
  const { secret, ...settings } = config;
  const failed = sync?.lastSyncOk === false;
  const statusText = failed ? '采集失败' : !sync ? '等待采集' : alerts.length ? '资源告警' : '在线';
  return {
    externalId: config.id, name: config.name, kind: 'server', kindLabel: '服务器', badge: system || 'SSH',
    status: failed ? 'critical' : alerts.length ? 'warning' : 'normal', statusText,
    hero: { value: statusText, compact: failed || !metrics ? statusText : 'CPU ' + metrics[0].value },
    progress: (metrics?.[0].percent || 0) / 100, progressLabel: 'CPU',
    metrics, sync, alerts, cardData: { settings, system, history, lastSuccess, collecting: Boolean(state.pending) },
  };
}

function stop(state) {
  clearInterval(state.timer);
  state.controller?.abort();
  state.controller = null;
  state.pending = null;
}

function start(state, immediate = true) {
  state.controller = new AbortController();
  if (immediate) void sampleOnce(state);
  state.timer = setInterval(() => sampleOnce(state), state.config.interval * 1000);
}

async function sampleServer(state, { signal }) {
  try {
    const sample = await collect(state.config, signal);
    if (!signal.aborted) update(state, sample);
  } catch (error) {
    if (!signal.aborted) update(state, null, error.message);
  } finally {
    if (!signal.aborted) state.pending = null;
  }
}

function sampleOnce(state) {
  return state.pending ??= sampleServer(state, state.controller);
}

async function mount(ctx) {
  const lifecycle = new AbortController();
  const servers = new Map();
  function add(config, sample, history = []) {
    const state = { config, history, alerts: [] };
    if (sample) update(state, sample);
    servers.set(config.id, state);
    return state;
  }
  for (const config of (await ctx.storage.read())?.data.servers || []) add(config);

  const adapter = {
    source: { id: manifest.id, name: manifest.name },
    signal: lifecycle.signal,
    getItems() {
      return Array.from(servers.values(), item);
    },
    async sync(id, { isEnabled }) {
      const targets = [...servers.values()].filter(s => s.controller && (!id || s.config.id === id) && isEnabled(s.config.id));
      await Promise.all(targets.map(sampleOnce));
      const failed = targets.find(s => !s.sync?.lastSyncOk);
      return failed ? { ok: false, error: failed.sync?.lastSyncError } : { ok: true };
    },
  };
  const provide = query => {
    if (query?.version === 1 && typeof query.provide === 'function') query.provide(adapter);
  };
  function onEnabled({ sourceId, externalId, enabled }) {
    if (sourceId !== manifest.id) return;
    const state = servers.get(externalId);
    if (!state || Boolean(state.controller) === enabled) return;
    if (enabled) start(state);
    else stop(state);
  }

  function connectMonitor() {
    reports.publish({
      version: 1, action: 'enabled', source: manifest.id,
      respond({ states, signal }) {
        if (!states) return;
        for (const [externalId, enabled] of Object.entries(states)) {
          onEnabled({ sourceId: manifest.id, externalId, enabled });
        }
        signal.addEventListener('abort', () => servers.forEach(stop), { once: true, signal: lifecycle.signal });
      },
    });
  }

  sources.subscribe(provide);
  enabledChanges.subscribe(onEnabled);
  ready.subscribe(connectMonitor);
  connectMonitor();
  ctx.onCleanup(() => {
    sources.unsubscribe(provide);
    enabledChanges.unsubscribe(onEnabled);
    ready.unsubscribe(connectMonitor);
    lifecycle.abort();
    servers.forEach(stop);
  });

  let writes = Promise.resolve();
  function save(id, config, sample) {
    const next = writes.then(async () => {
      const current = servers.get(id);
      if (id && !current) throw new Error('服务器已删除。');
      if (!id && servers.size >= 100) throw new Error('最多添加 100 台服务器。');
      const list = [...servers.values()].map(s => s.config).filter(s => s.id !== id);
      if (config) list.push(config);
      await ctx.storage.write({ servers: list });
      const enabled = current ? Boolean(current.controller) : reports.hasSubscribers;
      const sameServer = current && config && current.config.host === config.host &&
        current.config.port === config.port && current.config.fingerprint === config.fingerprint;
      if (sameServer && !enabled && !sample) {
        current.config = config;
        return;
      }
      if (current) stop(current);
      servers.delete(id);
      if (config) {
        const state = add(config, sample, sameServer ? current.history : []);
        if (enabled) start(state, !sample);
      }
    });
    writes = next.catch(() => {});
    return next;
  }

  for (const action of ['test', 'save', 'delete']) {
    ctx.route('POST', action, async (req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      try {
        const input = JSON.parse(await text(req));
        if (action === 'delete') {
          if (!input.id) throw new Error('缺少服务器 ID。');
          await save(input.id);
          res.end('{}');
          return;
        }
        const current = servers.get(input.id);
        const config = readConfig(input, current?.config);
        if (action === 'save' && current && !current.controller) {
          await save(input.id, config);
          res.end('{}');
          return;
        }
        const signal = action === 'save' && current ? current.controller.signal : lifecycle.signal;
        const sample = await collect(config, signal);
        config.fingerprint = sample.fingerprint;
        if (action === 'save') await save(input.id, config, sample);
        res.end(JSON.stringify({ system: sample.system, fingerprint: sample.fingerprint }));
      } catch (error) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: error.message }));
      }
    });
  }
}

export default { manifest, server: { mount } };
