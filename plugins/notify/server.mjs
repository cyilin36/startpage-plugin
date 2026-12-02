import { channel } from 'node:diagnostics_channel';
import { createNotifier, failure } from './core.mjs';
import { readDeliveryConfig, settingsSchema } from './settings.mjs';

export const IN_PROCESS_CHANNEL = 'startpage.ext-notify.send';

export const manifest = {
  id: 'ext-notify',
  name: '通知',
  version: '2.0.0',
  identifiers: [],
  description: '在服务端投递邮件和 Webhook 通知。',
  settings: settingsSchema,
};

function reply(res, status, data) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

export async function readPayload(req) {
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
        const notifier = createNotifier(readDeliveryConfig(ctx.config), dependencies);
        const unregister = [];
        const local = channel(IN_PROCESS_CHANNEL);
        let active = true;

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
          const status = result.ok
            ? 200
            : ({
                forbidden: 403,
                'invalid-request': 400,
                'not-configured': 400,
                timeout: 504,
                stopped: 503,
                'adapter-unavailable': 503,
              }[result.code] ?? 502);
          reply(res, status, result);
        }));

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
        if (notifier.status().allowInProcess) local.subscribe(receive);

        let cleaned = false;
        cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          active = false;
          local.unsubscribe(receive);
          notifier.close();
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
