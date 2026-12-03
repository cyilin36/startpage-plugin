import { channel } from 'node:diagnostics_channel';

// The host can install each backend into a different repository snapshot.
const ADAPTER_CHANNEL = 'startpage.ext-notify.adapters.v1';

export const manifest = {
  id: 'ext-notify-push-lite',
  name: 'Push Lite 通知扩展',
  version: '2.1.0',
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
          {
            key: 'connection.test',
            type: 'action',
            label: '连接测试',
            buttonLabel: '发送测试消息',
            busyLabel: '发送中…',
            actionId: 'test-push-lite',
            backendRoute: 'test',
            description: '直接使用当前表单参数发送一条测试消息，无需先保存。',
          },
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

function failResult(code, detail, tone) {
  return {
    ok: false,
    code,
    tone: tone ?? (code === 'not-configured' ? 'warn' : 'error'),
    error: detail,
    message: detail,
  };
}

function reply(res, status, data) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

export async function readPayload(req, { allowEmpty = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    function finish(error, value) {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('aborted', onError);
      req.off('error', onError);
      if (error) reject(error);
      else resolve(value);
    }
    function onData(chunk) { chunks.push(Buffer.from(chunk)); }
    function onError() { finish(new Error('invalid-request')); }
    function onEnd() {
      try {
        const content = Buffer.concat(chunks).toString('utf8');
        if (allowEmpty && !content.trim()) {
          finish(null, {});
          return;
        }
        finish(null, JSON.parse(content));
      } catch {
        finish(new Error('invalid-request'));
      }
    }
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('aborted', onError);
    req.once('error', onError);
  });
}

export async function exchangeHttp(target, init) {
  const res = await fetch(target, {
    method: 'POST',
    headers: init.headers,
    body: init.body,
    signal: init.signal,
  });
  return { status: res.status, body: await res.text() };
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

function summarizeResponseError(result) {
  if (!result) return 'Push Lite 测试发送失败。';
  const body = typeof result.body === 'string' ? result.body.trim().slice(0, 200) : '';
  return body ? `上游返回 HTTP ${result.status}：${body}` : `上游返回 HTTP ${result.status}`;
}

export function resolveTestConnection(payload, savedSettings) {
  if (payload !== undefined && !isObject(payload)) {
    throw Object.assign(new Error('测试参数无效。'), { code: 'invalid-request' });
  }
  const input = payload ?? {};
  const savedConnection = isObject(savedSettings?.connection) ? savedSettings.connection : undefined;

  let endpoint;
  let token;
  let umo;

  if (input.draft !== undefined) {
    if (!isObject(input.draft)) {
      throw Object.assign(new Error('测试参数无效。'), { code: 'invalid-request' });
    }
    const conn = isObject(input.draft.connection) ? input.draft.connection : {};
    endpoint = conn.endpoint ?? '';
    token = conn.token === undefined ? (savedConnection?.token ?? '') : conn.token;
    umo = conn.umo ?? '';
  } else if (
    input.connection !== undefined ||
    input.endpoint !== undefined ||
    input.token !== undefined ||
    input.umo !== undefined
  ) {
    if (input.connection !== undefined && !isObject(input.connection)) {
      throw Object.assign(new Error('测试参数无效。'), { code: 'invalid-request' });
    }
    const source = isObject(input.connection) ? input.connection : input;
    endpoint = source.endpoint === undefined ? (savedConnection?.endpoint ?? '') : source.endpoint;
    token = source.token === undefined ? (savedConnection?.token ?? '') : source.token;
    umo = source.umo === undefined ? (savedConnection?.umo ?? '') : source.umo;
  } else {
    if (!savedConnection) {
      throw Object.assign(new Error('请先填写推送地址和目标会话 ID。'), { code: 'not-configured' });
    }
    endpoint = savedConnection.endpoint ?? '';
    token = savedConnection.token ?? '';
    umo = savedConnection.umo ?? '';
  }

  if ([endpoint, token, umo].some(value => typeof value !== 'string')) invalid();
  if ([endpoint, token, umo].every(value => !value.trim())) {
    throw Object.assign(new Error('请先填写推送地址和目标会话 ID。'), { code: 'not-configured' });
  }

  return normalizePushLiteConfig({ endpoint: endpoint.trim(), token: token.trim(), umo: umo.trim() });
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

export function createPushLiteBackend(dependencies = {}) {
  const exchange = dependencies.exchange ?? exchangeHttp;
  const timeoutMs =
    typeof dependencies.timeoutMs === 'number' && Number.isFinite(dependencies.timeoutMs) && dependencies.timeoutMs > 0
      ? Math.round(dependencies.timeoutMs)
      : 30000;
  let cleanup;
  return {
    manifest,
    server: {
      mount(ctx) {
        cleanup?.();
        const savedSettings = ctx.config;
        const config = readConnectionConfig(savedSettings);
        const lifecycle = new AbortController();
        const registry = channel(ADAPTER_CHANNEL);
        const unregister = [];
        const testControllers = new Set();
        let active = true;
        const adapter = config
          ? {
              preset: 'push-lite',
              signal: lifecycle.signal,
              confirm,
              build(notification) {
                if (!active) throw Object.assign(new Error('通知扩展已停止。'), { code: 'stopped' });
                return buildPushLiteRequest(config, notification);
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

        async function runTest(payload) {
          if (!active) return failResult('stopped', '通知扩展已停止。');
          if (payload !== undefined && !isObject(payload)) return failResult('invalid-request', '测试参数无效。');
          const input = payload ?? {};
          if (input.title !== undefined && input.title !== null && typeof input.title !== 'string') {
            return failResult('invalid-request', '测试参数无效。');
          }
          if (input.message !== undefined && input.message !== null && typeof input.message !== 'string') {
            return failResult('invalid-request', '测试参数无效。');
          }

          let testConfig;
          try {
            testConfig = resolveTestConnection(input, savedSettings);
          } catch (error) {
            const code = error?.code || 'invalid-config';
            return failResult(code, error?.message || 'Push Lite 配置无效。');
          }

          const title = typeof input.title === 'string' && input.title.trim() ? input.title.trim() : 'Startpage Push Lite 测试';
          const message =
            typeof input.message === 'string' && input.message.trim()
              ? input.message.trim()
              : '这是一条来自 Startpage Push Lite 通知扩展的测试消息。';
          const request = buildPushLiteRequest(testConfig, { title, message });

          const controller = new AbortController();
          testControllers.add(controller);
          let abortCode = 'timeout';
          let timer;
          const onLifecycleAbort = () => {
            abortCode = 'stopped';
            controller.abort();
          };
          lifecycle.signal.addEventListener('abort', onLifecycleAbort, { once: true });
          if (lifecycle.signal.aborted) onLifecycleAbort();

          const aborted = new Promise((_, rejectPromise) =>
            controller.signal.addEventListener(
              'abort',
              () =>
                rejectPromise(
                  Object.assign(
                    new Error(abortCode === 'stopped' ? '通知扩展已停止。' : 'Push Lite 测试发送超时。'),
                    { code: abortCode },
                  ),
                ),
              { once: true },
            ),
          );
          timer = setTimeout(() => controller.abort(), timeoutMs);

          const delivery = (async () => {
            let result;
            try {
              result = await exchange(request.endpoint, {
                headers: request.headers,
                body: request.body,
                signal: controller.signal,
              });
            } catch (err) {
              if (controller.signal.aborted) {
                throw Object.assign(
                  new Error(abortCode === 'stopped' ? '通知扩展已停止。' : 'Push Lite 测试发送超时。'),
                  { code: abortCode },
                );
              }
              const cause = err?.cause?.message || err?.message || '';
              throw Object.assign(
                new Error(cause ? `请求失败：${cause}` : 'Push Lite 测试发送失败。'),
                { code: 'delivery-failed' },
              );
            }
            if (controller.signal.aborted) {
              throw Object.assign(
                new Error(abortCode === 'stopped' ? '通知扩展已停止。' : 'Push Lite 测试发送超时。'),
                { code: abortCode },
              );
            }
            const outcome = confirm(result);
            if (outcome === true) {
              return {
                ok: true,
                preset: 'push-lite',
                tone: 'success',
                message: '测试消息已发送（Push Lite 已接收）。',
              };
            }
            const detail = typeof outcome === 'string' && outcome ? outcome : summarizeResponseError(result);
            throw Object.assign(new Error(detail), { code: 'delivery-failed' });
          })();

          try {
            return await Promise.race([delivery, aborted]);
          } catch (error) {
            const code = error?.code || 'delivery-failed';
            return failResult(code, error?.message || 'Push Lite 测试发送失败。');
          } finally {
            if (timer) clearTimeout(timer);
            lifecycle.signal.removeEventListener('abort', onLifecycleAbort);
            testControllers.delete(controller);
          }
        }

        if (typeof ctx.route === 'function') {
          unregister.push(ctx.route('POST', 'test', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: true });
            } catch {
              reply(res, 400, failResult('invalid-request', '测试参数无效。'));
              return;
            }
            const result = await runTest(payload);
            const status = result.ok
              ? 200
              : ({
                  'invalid-request': 400,
                  'invalid-config': 400,
                  'not-configured': 400,
                  timeout: 504,
                  stopped: 503,
                }[result.code] ?? 502);
            reply(res, status, result);
          }));
        }

        if (typeof ctx.action === 'function') {
          unregister.push(ctx.action('test-push-lite', invocation => runTest(invocation)));
        }

        let cleaned = false;
        cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          active = false;
          registry.unsubscribe(provide);
          lifecycle.abort();
          for (const controller of testControllers) controller.abort();
          testControllers.clear();
          for (const off of unregister) off();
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
