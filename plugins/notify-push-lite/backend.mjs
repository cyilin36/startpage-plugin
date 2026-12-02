import { channel } from 'node:diagnostics_channel';
import { isIP } from 'node:net';

// The host can install each backend into a different repository snapshot.
const ADAPTER_CHANNEL = 'startpage.ext-notify.adapters.v1';

export const manifest = {
  id: 'ext-notify-push-lite', name: 'Push Lite 通知扩展', version: '1.0.0', identifiers: [],
  description: '为通知插件提供 AstrBot Push Lite 的 JSON 文本推送适配。',
  prerequisites: [{ id: 'ext-notify', name: '通知' }],
};
function invalid() { throw Object.assign(new Error('Push Lite 配置无效，请检查推送地址、主机名、令牌和会话 ID。'), { code: 'invalid-config' }); }

function readConnectionConfig(settings) {
  if (!settings || !Object.hasOwn(settings, 'connection')) return null;
  const { connection } = settings;
  if (!connection || Object.getPrototypeOf(connection) !== Object.prototype) invalid();
  const { endpoint = '', token = '', umo = '', allowHosts = '' } = connection;
  if ([endpoint, token, umo, allowHosts].some(value => typeof value !== 'string')) invalid();
  if ([endpoint, token, umo, allowHosts].every(value => !value.trim())) return null;
  const hosts = allowHosts.split(/[,，\r\n]+/).map(host => host.trim().toLowerCase()).filter(Boolean);
  return normalizePushLiteConfig({ endpoint: endpoint.trim(), token, umo, allowHosts: hosts });
}
export function normalizePushLiteConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.getPrototypeOf(input) !== Object.prototype || Object.keys(input).some(key => !['endpoint', 'token', 'umo', 'allowHosts'].includes(key))) invalid();
  if (Object.keys(input).length === 0) return null;
  let endpoint;
  try { endpoint = new URL(input.endpoint); } catch { invalid(); }
  if (typeof input.endpoint !== 'string' || input.endpoint.length > 4096 || endpoint.protocol !== 'https:' || (endpoint.port && endpoint.port !== '443') || endpoint.username || endpoint.password || endpoint.hash || isIP(endpoint.hostname) || !/^[a-z0-9.-]+$/i.test(endpoint.hostname) || endpoint.hostname.endsWith('.')) invalid();
  if (!Array.isArray(input.allowHosts) || input.allowHosts.length < 1 || input.allowHosts.length > 20 || input.allowHosts.some(host => typeof host !== 'string' || !/^[a-z0-9.-]+$/.test(host) || isIP(host)) || !input.allowHosts.includes(endpoint.hostname)) invalid();
  if (!endpoint.pathname.endsWith('/send') || endpoint.search) invalid();
  if (typeof input.token !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(input.token)) invalid();
  if (typeof input.umo !== 'string' || !input.umo.trim() || input.umo.length > 1024 || /[\u0000-\u001f\u007f]/.test(input.umo)) invalid();
  return { endpoint, token: input.token, umo: input.umo.trim() };
}
function confirm(result) {
  let data;
  try { data = JSON.parse(result.body); } catch { return false; }
  return !!data && !Array.isArray(data) && data.status === 'queued' && typeof data.message_id === 'string' && data.message_id.trim().length > 0 && data.message_id.length <= 128 && !/[\u0000-\u001f\u007f]/.test(data.message_id);
}
export function createPushLiteBackend() {
  let cleanup;
  return {
    manifest,
    mount(ctx) {
      cleanup?.();
      const config = readConnectionConfig(ctx.frontendConfig);
      const lifecycle = new AbortController();
      const registry = channel(ADAPTER_CHANNEL);
      let active = true;
      const adapter = config ? {
        preset: 'push-lite', signal: lifecycle.signal, confirm,
        build(notification) {
          if (!active) throw Object.assign(new Error('通知扩展已停止。'), { code: 'stopped' });
          return {
            endpoint: new URL(config.endpoint.href),
            headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${config.token}` },
            body: JSON.stringify({ content: `${notification.title || '起始页通知'}\n${notification.message}`, umo: config.umo, message_type: 'text' }),
          };
        },
      } : null;
      const provide = query => {
        if (!active || !adapter || query?.version !== 1 || query.preset !== 'push-lite' || typeof query.provide !== 'function') return;
        try { query.provide(adapter); } catch { /* Trusted caller errors must not escape the channel. */ }
      };
      if (adapter) registry.subscribe(provide);
      let cleaned = false;
      cleanup = () => {
        if (cleaned) return;
        cleaned = true; active = false; registry.unsubscribe(provide); lifecycle.abort();
      };
      ctx.onCleanup(cleanup);
    },
    unmount() { cleanup?.(); cleanup = undefined; },
  };
}
export default createPushLiteBackend();
