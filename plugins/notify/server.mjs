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

function sameSite(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return ['http:', 'https:'].includes(parsed.protocol) && parsed.host.toLowerCase() === req.headers.host?.toLowerCase();
  } catch {
    return false;
  }
}

export async function readPayload(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')) throw new Error('invalid-request');
  const limit = 24576;
  const declared = req.headers['content-length'];
  if (declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw new Error('invalid-request');
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    const timer = setTimeout(() => finish(new Error('invalid-request')), 5000);
    function finish(error, value) {
      clearTimeout(timer);
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('aborted', onError);
      req.off('error', onError);
      if (error) {
        req.resume();
        reject(error);
      } else {
        resolve(value);
      }
    }
    function onData(chunk) {
      size += chunk.length;
      if (size > limit) finish(new Error('invalid-request'));
      else chunks.push(Buffer.from(chunk));
    }
    function onError() { finish(new Error('invalid-request')); }
    function onEnd() {
      try {
        const content = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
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
          if (!sameSite(req)) {
            reply(res, 403, failure('forbidden'));
            return;
          }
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
                'rate-limit': 429,
                busy: 429,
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
