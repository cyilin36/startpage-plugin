import { channel } from 'node:diagnostics_channel';
import {
  decideProxyRoute,
  probeProxyConnectivity,
} from './core.mjs';
import { createGlobalProxyController } from './runtime.mjs';
import { manifest, readProxyConfig, resolveTestInput } from './settings.mjs';

export const IN_PROCESS_STATUS_CHANNEL = 'startpage.ext-proxy.status';
export { manifest };

const HTTP_STATUS_BY_CODE = {
  'invalid-request': 400,
  'invalid-config': 400,
  'invalid-proxy': 400,
  'not-configured': 400,
  timeout: 504,
  stopped: 503,
};

function statusForResult(result) {
  return result?.ok ? 200 : (HTTP_STATUS_BY_CODE[result?.code] ?? 502);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

export async function readPayload(req, { allowEmpty = true } = {}) {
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
    function onData(chunk) {
      chunks.push(Buffer.from(chunk));
    }
    function onError() {
      finish(new Error('invalid-request'));
    }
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

function buildPublicStatus(config, runtimeStatus) {
  return {
    ok: true,
    enabled: Boolean(config?.enabled),
    configured: Boolean(config?.proxy),
    active: Boolean(runtimeStatus?.active),
    mode: config?.mode || 'global',
    proxy: config?.proxy ? config.proxy.maskedUrl : '',
    protocol: config?.proxy ? config.proxy.protocol.replace(/:$/, '') : '',
    bypassLocal: config?.bypassLocal !== false,
    syncEnv: config?.syncEnv !== false,
    proxyDomainsCount: config?.proxyDomainRules?.length ?? 0,
    noProxyCount: config?.noProxyRules?.length ?? 0,
    layers: runtimeStatus?.layers ?? {
      fetch: false,
      httpAgent: false,
      httpsAgent: false,
      env: false,
    },
    ...(config?.configError ? { configError: config.configError } : {}),
  };
}

function testFailure(code, message, tone = 'error') {
  return {
    ok: false,
    code,
    tone,
    error: message,
    message,
  };
}

export function createBackend(dependencies = {}) {
  let cleanup;
  let updateHandler;

  return {
    manifest,
    server: {
      mount(ctx) {
        cleanup?.();

        const controllerFactory = dependencies.createController ?? createGlobalProxyController;
        const controller = controllerFactory(dependencies.controllerDeps);
        const probeFn = dependencies.probe ?? probeProxyConnectivity;

        let currentCtx = ctx;
        let currentConfig = readProxyConfig(ctx.config);
        let active = true;
        const unregister = [];
        const inFlightTests = new Set();
        const statusChannel = channel(IN_PROCESS_STATUS_CHANNEL);

        async function syncRuntime(nextConfig, logPrefix = '挂载') {
          currentConfig = nextConfig;
          if (currentConfig.configError) {
            ctx.log(`${logPrefix}配置无效，已保持直连：${currentConfig.configError}`);
          }
          const runtimeStatus = await controller.apply(currentConfig);
          if (!active) {
            controller.restore();
            return;
          }
          if (runtimeStatus.active && currentConfig.proxy) {
            ctx.log(
              `全局代理已启用（${currentConfig.mode}）：${currentConfig.proxy.maskedUrl}`,
            );
          } else if (currentConfig.enabled && !currentConfig.proxy && !currentConfig.configError) {
            ctx.log('全局代理尚未配置代理地址，当前保持直连。');
          } else if (!currentConfig.enabled) {
            ctx.log('全局代理已关闭，当前保持直连。');
          }
        }

        async function runTest(payload) {
          if (!active) return testFailure('stopped', '全局代理插件已停止。');

          let resolved;
          try {
            resolved = resolveTestInput(payload, currentCtx.config);
          } catch (error) {
            const code = error?.code || 'invalid-config';
            const message = error instanceof Error ? error.message : '测试参数无效。';
            return testFailure(code, message);
          }

          if (resolved.config.configError) {
            return testFailure('invalid-config', resolved.config.configError);
          }
          if (!resolved.config.proxy) {
            return testFailure('not-configured', '请先填写代理地址后再进行测试。', 'warn');
          }

          const abortController = new AbortController();
          inFlightTests.add(abortController);
          try {
            const result = await probeFn(resolved.config, resolved.targetUrl, {
              signal: abortController.signal,
            });
            if (!active) return testFailure('stopped', '全局代理插件已停止。');
            if (result.ok) {
              const bypassNote = result.wouldBypassInNormalTraffic
                ? '（提示：当前分流规则下该地址在日常请求中会走直连，但本次测试已强制经由代理验证）'
                : '';
              return {
                ...result,
                tone: 'success',
                message: `代理连通正常：${result.proxy} → HTTP ${result.status}（耗时 ${result.latencyMs}ms）${bypassNote}`,
              };
            }
            return {
              ...result,
              tone: 'error',
              message: result.error,
            };
          } finally {
            inFlightTests.delete(abortController);
          }
        }

        unregister.push(
          ctx.route('GET', 'status', (_req, res) => {
            reply(res, 200, buildPublicStatus(currentConfig, controller.getStatus()));
          }),
        );

        unregister.push(
          ctx.route('POST', 'test', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: true });
            } catch {
              reply(res, 400, testFailure('invalid-request', '请求体必须是合法 JSON。'));
              return;
            }
            const result = await runTest(payload);
            reply(res, statusForResult(result), result);
          }),
        );

        unregister.push(
          ctx.route('POST', 'check-route', async (req, res) => {
            let payload;
            try {
              payload = await readPayload(req, { allowEmpty: false });
            } catch {
              reply(res, 400, { ok: false, code: 'invalid-request', error: '请求体必须是合法 JSON。' });
              return;
            }
            if (!isObject(payload) || typeof payload.url !== 'string' || !payload.url.trim()) {
              reply(res, 400, { ok: false, code: 'invalid-request', error: '请提供有效的 url 字段。' });
              return;
            }
            const decision = decideProxyRoute(payload.url.trim(), currentConfig);
            reply(res, 200, {
              ok: true,
              url: payload.url.trim(),
              useProxy: decision.useProxy,
              reason: decision.reason,
              proxy: currentConfig.proxy ? currentConfig.proxy.maskedUrl : '',
            });
          }),
        );

        if (typeof ctx.action === 'function') {
          unregister.push(ctx.action('test-proxy', invocation => runTest(invocation)));
        }

        const receiveStatus = envelope => {
          if (!active || !envelope || typeof envelope !== 'object' || typeof envelope.respond !== 'function') {
            return;
          }
          try {
            envelope.respond(buildPublicStatus(currentConfig, controller.getStatus()));
          } catch {
            /* Caller errors must not crash the host. */
          }
        };
        statusChannel.subscribe(receiveStatus);

        void syncRuntime(currentConfig).catch(error => {
          ctx.log('应用全局代理失败：', error instanceof Error ? error.message : String(error));
        });

        updateHandler = nextCtx => {
          if (!active) return;
          currentCtx = nextCtx;
          const nextConfig = readProxyConfig(nextCtx.config);
          void syncRuntime(nextConfig, '更新').catch(error => {
            ctx.log('更新全局代理失败：', error instanceof Error ? error.message : String(error));
          });
        };

        let cleaned = false;
        cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          active = false;
          updateHandler = undefined;
          statusChannel.unsubscribe(receiveStatus);
          for (const ac of inFlightTests) {
            ac.abort();
          }
          inFlightTests.clear();
          for (const off of unregister) off();
          unregister.length = 0;
          controller.restore();
        };
        ctx.onCleanup(cleanup);
      },
      update(ctx) {
        updateHandler?.(ctx);
      },
      unmount() {
        updateHandler = undefined;
        cleanup?.();
        cleanup = undefined;
      },
    },
  };
}

export default createBackend();
