import { channel } from 'node:diagnostics_channel';
import { createNotifier, failure } from './core.mjs';
import { readDeliveryConfig, resolveTestTarget, settingsSchema } from './settings.mjs';

export const IN_PROCESS_CHANNEL = 'startpage.ext-notify.send';
export const IN_PROCESS_STATUS_CHANNEL = 'startpage.ext-notify.status';

export const manifest = {
  id: 'ext-notify',
  name: '通知',
  version: '2.2.0',
  identifiers: [],
  description: '在服务端投递邮件和 Webhook 通知。',
  settings: settingsSchema,
};

const HTTP_STATUS_BY_CODE = {
  forbidden: 403,
  'invalid-request': 400,
  'invalid-config': 400,
  'not-configured': 400,
  timeout: 504,
  stopped: 503,
  'adapter-unavailable': 503,
};

function statusForResult(result) {
  return result.ok ? 200 : (HTTP_STATUS_BY_CODE[result.code] ?? 502);
}

function testFailure(code, detail, tone = 'error') {
  const base = failure(code, detail);
  return {
    ...base,
    tone,
    message: base.error,
  };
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

export function createBackend(dependencies = {}) {
  let cleanup;
  return {
    manifest,
    server: {
      mount(ctx) {
        cleanup?.();
        const savedSettings = ctx.config;
        const notifier = createNotifier(readDeliveryConfig(savedSettings), dependencies);
        const unregister = [];
        const testNotifiers = new Set();
        const local = channel(IN_PROCESS_CHANNEL);
        const statusChannel = channel(IN_PROCESS_STATUS_CHANNEL);
        let active = true;

        async function runTest(payload) {
          if (!active) return testFailure('stopped', '通知插件已停止。');
          if (payload !== undefined && !isObject(payload)) return testFailure('invalid-request');
          const input = payload ?? {};

          if (input.title !== undefined && input.title !== null && typeof input.title !== 'string') {
            return testFailure('invalid-request');
          }
          if (input.message !== undefined && input.message !== null && typeof input.message !== 'string') {
            return testFailure('invalid-request');
          }

          let target;
          try {
            target = resolveTestTarget(input, savedSettings);
          } catch (error) {
            const code = error?.code || 'invalid-config';
            return testFailure(code, error?.message, code === 'not-configured' ? 'warn' : 'error');
          }

          const title = typeof input.title === 'string' && input.title.trim() ? input.title.trim() : 'Startpage 通知测试';
          const message =
            typeof input.message === 'string' && input.message.trim()
              ? input.message.trim()
              : `这是一条来自 Startpage 通知插件的测试消息（目标：${target.name}）。`;

          let temp;
          try {
            temp = createNotifier(
              {
                profiles: { [target.name]: target.profile },
                defaultProfile: target.name,
                allowBrowser: false,
                allowInProcess: true,
              },
              dependencies,
            );
            testNotifiers.add(temp);
            const result = await temp.send({ profile: target.name, title, message }, 'in-process');
            if (!active) return testFailure('stopped', '通知插件已停止。');
            if (result.ok) {
              return {
                ok: true,
                profile: target.name,
                preset: result.preset,
                tone: 'success',
                message: `测试消息已发送到「${target.name}」。`,
              };
            }
            return testFailure(result.code, result.error);
          } catch (error) {
            const code = error?.code || 'invalid-config';
            return testFailure(code, error?.message);
          } finally {
            if (temp) {
              testNotifiers.delete(temp);
              temp.close();
            }
          }
        }

        unregister.push(ctx.route('GET', 'status', (_req, res) => reply(res, 200, notifier.status())));
        unregister.push(ctx.route('POST', 'send', async (req, res) => {
          let payload;
          try {
            payload = await readPayload(req);
          } catch {
            reply(res, 400, failure('invalid-request'));
            return;
          }
          const result = await notifier.send(payload, 'browser');
          reply(res, statusForResult(result), result);
        }));
        unregister.push(ctx.route('POST', 'test', async (req, res) => {
          let payload;
          try {
            payload = await readPayload(req, { allowEmpty: true });
          } catch {
            reply(res, 400, testFailure('invalid-request'));
            return;
          }
          const result = await runTest(payload);
          reply(res, statusForResult(result), result);
        }));
        if (typeof ctx.action === 'function') {
          unregister.push(ctx.action('test-notify', invocation => runTest(invocation)));
        }

        const receive = envelope => {
          if (!active || !envelope || typeof envelope !== 'object' || typeof envelope.respond !== 'function') return;
          const respond = envelope.respond;
          void notifier.send(envelope.request, 'in-process').then(result => {
            try {
              respond(result);
            } catch {
              /* A caller's callback must not crash the host. */
            }
          });
        };
        const receiveStatus = envelope => {
          if (!active || !envelope || typeof envelope !== 'object' || typeof envelope.respond !== 'function') return;
          try {
            envelope.respond(notifier.status());
          } catch {
            /* A caller's callback must not crash the host. */
          }
        };
        if (notifier.status().allowInProcess) {
          local.subscribe(receive);
          statusChannel.subscribe(receiveStatus);
        }

        let cleaned = false;
        cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          active = false;
          local.unsubscribe(receive);
          statusChannel.unsubscribe(receiveStatus);
          notifier.close();
          for (const temp of testNotifiers) temp.close();
          testNotifiers.clear();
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

export default createBackend();
