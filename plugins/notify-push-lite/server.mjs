import { channel } from 'node:diagnostics_channel';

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
          { key: 'connection.endpoint', type: 'text', label: '推送地址', placeholder: 'http://127.0.0.1:9966/send' },
          { key: 'connection.token', type: 'text', label: 'API 令牌', secret: true },
          { key: 'connection.umo', type: 'text', label: '目标会话 ID' },
        ],
      },
    ],
  },
};

function invalid() {
  throw Object.assign(new Error('Push Lite 配置无效，请检查推送地址、令牌和会话 ID。'), { code: 'invalid-config' });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function readConnectionConfig(settings) {
  if (settings === undefined) return null;
  if (!isObject(settings)) invalid();
  if (!Object.hasOwn(settings, 'connection')) return null;
  const { connection } = settings;
  if (!isObject(connection)) invalid();
  const { endpoint = '', token = '', umo = '' } = connection;
  if ([endpoint, token, umo].some(value => typeof value !== 'string')) invalid();
  if ([endpoint, token, umo].every(value => !value.trim())) return null;
  return normalizePushLiteConfig({ endpoint: endpoint.trim(), token: token.trim(), umo: umo.trim() });
}

export function normalizePushLiteConfig(input) {
  if (!isObject(input)) invalid();
  if (Object.keys(input).length === 0) return null;
  let endpoint;
  try {
    endpoint = new URL(typeof input.endpoint === 'string' ? input.endpoint.trim() : '');
  } catch {
    invalid();
  }
  if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') invalid();
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  if (/[\r\n]/.test(token)) invalid();
  const umo = typeof input.umo === 'string' ? input.umo.trim() : '';
  if (!umo) invalid();
  return { endpoint, token, umo };
}

function confirm(result) {
  if (!result || result.status < 200 || result.status >= 300) return false;
  const raw = typeof result.body === 'string' ? result.body.trim() : '';
  if (!raw) return true;
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return true;
  }
  if (isObject(data) && data.status === 'error') {
    return typeof data.error === 'string' && data.error ? `Push Lite 返回错误：${data.error}` : 'Push Lite 返回错误。';
  }
  return true;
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
                const content = notification.title ? `${notification.title}\n${notification.message}` : notification.message;
                const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
                if (config.token) headers.Authorization = `Bearer ${config.token}`;
                return {
                  endpoint: new URL(config.endpoint.href),
                  headers,
                  body: JSON.stringify({ content, umo: config.umo, message_type: 'text' }),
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
