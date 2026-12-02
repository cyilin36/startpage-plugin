import { channel } from 'node:diagnostics_channel';
import { isIP } from 'node:net';

// The host can install each backend into a different repository snapshot.
const ADAPTER_CHANNEL = 'startpage.ext-notify.adapters.v1';

export const manifest = {
  id: 'ext-notify-push-lite',
  name: 'Push Lite 通知扩展',
  version: '2.0.0',
  identifiers: [],
  description: '为通知插件提供 AstrBot Push Lite 的 JSON 文本推送适配。',
  prerequisites: [{ id: 'ext-notify', name: '通知' }],
  settings: {
    version: 1,
    sections: [
      {
        id: 'connection',
        title: 'AstrBot Push Lite',
        description: 'API 令牌保存在服务端敏感配置中，不会进入页面状态或普通设置导出。',
        fields: [
          { key: 'connection.endpoint', type: 'text', label: '推送地址', maxLength: 4096, placeholder: 'https://push.example.com/send' },
          { key: 'connection.allowHosts', type: 'text', label: '允许的主机名（逗号分隔）', maxLength: 5120, placeholder: 'push.example.com' },
          { key: 'connection.token', type: 'text', label: 'API 令牌', maxLength: 4096, pattern: '^[\\x21-\\x7e]*$', secret: true },
          { key: 'connection.umo', type: 'text', label: '目标会话 ID', maxLength: 1024 },
        ],
      },
    ],
  },
};

function invalid() {
  throw Object.assign(new Error('Push Lite 配置无效，请检查推送地址、主机名、令牌和会话 ID。'), { code: 'invalid-config' });
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

export function readConnectionConfig(settings) {
  if (settings === undefined) return null;
  if (!object(settings)) invalid();
  if (!Object.hasOwn(settings, 'connection')) return null;
  const { connection } = settings;
  if (!object(connection)) invalid();
  const { endpoint = '', token = '', umo = '', allowHosts = '' } = connection;
  if ([endpoint, token, umo, allowHosts].some(value => typeof value !== 'string')) invalid();
  if ([endpoint, token, umo, allowHosts].every(value => !value.trim())) return null;
  const hosts = allowHosts.split(/[,，\r\n]+/).map(host => host.trim().toLowerCase()).filter(Boolean);
  return normalizePushLiteConfig({ endpoint: endpoint.trim(), token, umo, allowHosts: hosts });
}

export function normalizePushLiteConfig(input) {
  if (!object(input) || Object.keys(input).some(key => !['endpoint', 'token', 'umo', 'allowHosts'].includes(key))) invalid();
  if (Object.keys(input).length === 0) return null;
  let endpoint;
  try {
    endpoint = new URL(input.endpoint);
  } catch {
    invalid();
  }
  if (
    typeof input.endpoint !== 'string' ||
    input.endpoint.length > 4096 ||
    endpoint.protocol !== 'https:' ||
    (endpoint.port && endpoint.port !== '443') ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash ||
    isIP(endpoint.hostname) ||
    !/^[a-z0-9.-]+$/i.test(endpoint.hostname) ||
    endpoint.hostname.startsWith('.') ||
    endpoint.hostname.endsWith('.') ||
    endpoint.hostname.includes('..')
  ) invalid();
  if (
    !Array.isArray(input.allowHosts) ||
    input.allowHosts.length < 1 ||
    input.allowHosts.length > 20 ||
    input.allowHosts.some(host => typeof host !== 'string' || !/^[a-z0-9.-]+$/.test(host) || isIP(host)) ||
    !input.allowHosts.includes(endpoint.hostname)
  ) invalid();
  if (!endpoint.pathname.endsWith('/send') || endpoint.search) invalid();
  if (typeof input.token !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(input.token)) invalid();
  if (typeof input.umo !== 'string' || !input.umo.trim() || input.umo.length > 1024 || /[\u0000-\u001f\u007f]/.test(input.umo)) invalid();
  return { endpoint, token: input.token, umo: input.umo.trim() };
}

function confirm(result) {
  let data;
  try {
    data = JSON.parse(result.body);
  } catch {
    return false;
  }
  return (
    !!data &&
    !Array.isArray(data) &&
    data.status === 'queued' &&
    typeof data.message_id === 'string' &&
    data.message_id.trim().length > 0 &&
    data.message_id.length <= 128 &&
    !/[\u0000-\u001f\u007f]/.test(data.message_id)
  );
}

export function createPushLiteBackend() {
  let cleanup;
  return {
    manifest,
    server: {
      mount(ctx) {
        cleanup?.();
        const config = readConnectionConfig(ctx.config);
        const lifecycle = new AbortController();
        const registry = channel(ADAPTER_CHANNEL);
        let active = true;
        const adapter = config
          ? {
              preset: 'push-lite',
              signal: lifecycle.signal,
              confirm,
              build(notification) {
                if (!active) throw Object.assign(new Error('通知扩展已停止。'), { code: 'stopped' });
                return {
                  endpoint: new URL(config.endpoint.href),
                  headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    Authorization: `Bearer ${config.token}`,
                  },
                  body: JSON.stringify({
                    content: `${notification.title || '起始页通知'}\n${notification.message}`,
                    umo: config.umo,
                    message_type: 'text',
                  }),
                };
              },
            }
          : null;

        const provide = query => {
          if (!active || !adapter || query?.version !== 1 || query.preset !== 'push-lite' || typeof query.provide !== 'function') return;
          try {
            query.provide(adapter);
          } catch {
            /* Trusted caller errors must not escape the channel. */
          }
        };
        if (adapter) registry.subscribe(provide);

        let cleaned = false;
        cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          active = false;
          registry.unsubscribe(provide);
          lifecycle.abort();
        };
        ctx.onCleanup(cleanup);
      },
      unmount() {
        cleanup?.();
        cleanup = undefined;
      },
    },
  };
}

export default createPushLiteBackend();
