import { channel } from 'node:diagnostics_channel';

// The host can install each backend into a different repository snapshot.
const ADAPTER_CHANNEL = 'startpage.ext-notify.adapters.v1';

export const manifest = {
  id: 'ext-notify-push-lite',
  name: 'Push Lite 通知扩展',
  version: '2.2.0',
  identifiers: [],
  description: '为通知插件注入 AstrBot Push Lite 预设，无需单独配置。',
  prerequisites: [{ id: 'ext-notify', name: '通知' }],
};

function invalid() {
  throw Object.assign(new Error('Push Lite 配置无效，请检查推送地址、API 令牌和目标会话 ID。'), {
    code: 'invalid-config',
  });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizePushLiteConfig(input) {
  if (!isObject(input)) invalid();
  const rawEndpoint = typeof input.url === 'string'
    ? input.url
    : input.url instanceof URL
      ? input.url.href
      : typeof input.endpoint === 'string'
        ? input.endpoint
        : input.endpoint instanceof URL
          ? input.endpoint.href
          : '';
  let endpoint;
  try {
    endpoint = new URL(rawEndpoint.trim());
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

export function buildPushLiteRequest(config, notification) {
  const content = notification.title ? `${notification.title}\n${notification.message}` : notification.message;
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (config.token) headers.Authorization = `Bearer ${config.token}`;
  return {
    endpoint: new URL(config.endpoint.href),
    headers,
    body: JSON.stringify({ content, umo: config.umo, message_type: 'text' }),
  };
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
        const lifecycle = new AbortController();
        const registry = channel(ADAPTER_CHANNEL);
        let active = true;

        const adapter = {
          preset: 'push-lite',
          label: 'AstrBot Push Lite',
          signal: lifecycle.signal,
          confirm,
          build(notification, target) {
            if (!active) throw Object.assign(new Error('通知扩展已停止。'), { code: 'stopped' });
            const config = normalizePushLiteConfig(target);
            return buildPushLiteRequest(config, notification);
          },
        };

        const provide = query => {
          if (!active || query?.version !== 1 || typeof query.provide !== 'function') return;
          if (query.preset !== undefined && query.preset !== 'push-lite') return;
          try {
            query.provide(adapter);
          } catch {
            /* Trusted caller errors must not escape the channel. */
          }
        };
        registry.subscribe(provide);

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
