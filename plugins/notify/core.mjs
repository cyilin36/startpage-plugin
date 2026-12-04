import { createHmac } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';

export const ADAPTER_CHANNEL = 'startpage.ext-notify.adapters.v1';
const EXTENSION_PRESETS = ['push-lite'];
export const PRESETS = Object.freeze([
  'resend',
  'brevo',
  'postmark',
  'feishu',
  'dingtalk',
  'wecom',
  'slack',
  'discord',
  'generic-json',
  'generic-text',
]);

const MESSAGES = Object.freeze({
  'invalid-config': '通知配置无效，请检查目标和渠道参数。',
  'invalid-request': '通知参数无效。',
  forbidden: '此调用来源未启用。',
  'not-configured': '没有匹配的通知目标。',
  'adapter-unavailable': '通知扩展未安装、未配置或未启用。',
  timeout: '通知发送超时。',
  'delivery-failed': '通知发送失败。',
  stopped: '通知插件已停止。',
});

export function failure(code, detail) {
  return {
    ok: false,
    code,
    error: detail || MESSAGES[code] || MESSAGES['delivery-failed'],
  };
}

function reject(code, detail) {
  throw Object.assign(new Error(detail || MESSAGES[code] || MESSAGES['delivery-failed']), { code });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyText(value, code = 'invalid-config') {
  if (typeof value !== 'string' || !value.trim()) reject(code);
  return value.trim();
}

function headerSecret(value) {
  const result = nonEmptyText(value, 'invalid-config');
  if (/[\r\n]/.test(result)) reject('invalid-config');
  return result;
}

function parseHttpUrl(value) {
  let target;
  try {
    target = new URL(nonEmptyText(value, 'invalid-config'));
  } catch {
    reject('invalid-config');
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') reject('invalid-config');
  return target;
}

function parseEmailAddress(raw) {
  const value = nonEmptyText(raw, 'invalid-config');
  const angle = /^(.*?)<\s*([^<>\s@]+@[^<>\s@]+)\s*>$/.exec(value);
  if (angle) {
    const name = angle[1].trim().replace(/^["']|["']$/g, '');
    return { raw: value, email: angle[2], ...(name ? { name } : {}) };
  }
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+$/.test(value)) reject('invalid-config');
  return { raw: value, email: value };
}

function findAdapter(preset) {
  let result;
  let count = 0;
  // Process-wide channel lookup works even when host installation uses separate repository snapshots.
  channel(ADAPTER_CHANNEL).publish({
    version: 1,
    preset,
    provide(adapter) {
      if (
        adapter?.preset === preset &&
        typeof adapter.build === 'function' &&
        adapter.signal instanceof AbortSignal &&
        !adapter.signal.aborted
      ) {
        result = adapter;
        count++;
      }
    },
  });
  return count === 1 ? result : undefined;
}

function normalizeProfile(value) {
  if (!isObject(value)) reject('invalid-config');
  const preset = value.preset;
  if (!PRESETS.includes(preset) && !EXTENSION_PRESETS.includes(preset)) reject('invalid-config');
  const label = typeof value.label === 'string' && value.label.trim() ? value.label.trim() : preset;
  const result = { preset, label };

  if (EXTENSION_PRESETS.includes(preset)) {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'preset' || k === 'label' || v === undefined) continue;
      result[k] = v;
    }
    return result;
  }

  if (['resend', 'brevo', 'postmark'].includes(preset)) {
    result.token = headerSecret(value.token);
    result.from = parseEmailAddress(value.from);
    if (!Array.isArray(value.to) || value.to.length < 1) reject('invalid-config');
    result.to = value.to.map(parseEmailAddress);
    return result;
  }

  result.url = parseHttpUrl(value.url);
  if (['feishu', 'dingtalk'].includes(preset) && typeof value.secret === 'string' && value.secret.trim()) {
    result.secret = headerSecret(value.secret);
  }
  if (preset.startsWith('generic-') && typeof value.token === 'string' && value.token.trim()) {
    result.token = headerSecret(value.token);
  }
  return result;
}

export function normalizeConfig(input) {
  if (input === undefined) input = {};
  if (!isObject(input)) reject('invalid-config');
  const source = input.profiles ?? {};
  if (!isObject(source)) reject('invalid-config');
  const profiles = Object.create(null);
  for (const [rawId, value] of Object.entries(source)) {
    const id = nonEmptyText(rawId, 'invalid-config');
    profiles[id] = normalizeProfile(value);
  }
  const ids = Object.keys(profiles);
  const rawDefault = typeof input.defaultProfile === 'string' ? input.defaultProfile.trim() : '';
  const defaultProfile = rawDefault || (ids.length === 1 ? ids[0] : '');
  if (defaultProfile && !Object.hasOwn(profiles, defaultProfile)) reject('invalid-config');

  const timeoutMs =
    typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
      ? Math.round(input.timeoutMs)
      : 30000;

  return {
    profiles,
    defaultProfile,
    allowBrowser: input.allowBrowser === true,
    allowInProcess: input.allowInProcess === true,
    timeoutMs,
  };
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

function buildRequest(target, notification, now) {
  const { preset } = target;
  const title = notification.title;
  const content = title ? `${title}\n${notification.message}` : notification.message;

  if (EXTENSION_PRESETS.includes(preset)) {
    const adapter = findAdapter(preset);
    if (!adapter) reject('adapter-unavailable');
    const request = adapter.build(notification, target);
    return {
      ...request,
      endpoint: parseHttpUrl(request.endpoint instanceof URL ? request.endpoint.href : String(request.endpoint ?? '')),
      confirm: typeof adapter.confirm === 'function' ? adapter.confirm : undefined,
      signal: adapter.signal,
    };
  }

  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  let endpoint = target.url ? new URL(target.url.href) : undefined;
  let body;
  const subject = title || '起始页通知';

  switch (preset) {
    case 'resend':
      endpoint = new URL('https://api.resend.com/emails');
      headers.Authorization = `Bearer ${target.token}`;
      body = {
        from: target.from.raw,
        to: target.to.map(item => item.raw),
        subject,
        text: notification.message,
      };
      break;
    case 'brevo':
      endpoint = new URL('https://api.brevo.com/v3/smtp/email');
      headers['api-key'] = target.token;
      body = {
        sender: target.from.name ? { name: target.from.name, email: target.from.email } : { email: target.from.email },
        to: target.to.map(item => (item.name ? { name: item.name, email: item.email } : { email: item.email })),
        subject,
        textContent: notification.message,
      };
      break;
    case 'postmark':
      endpoint = new URL('https://api.postmarkapp.com/email');
      headers['X-Postmark-Server-Token'] = target.token;
      body = {
        From: target.from.raw,
        To: target.to.map(item => item.raw).join(','),
        Subject: subject,
        TextBody: notification.message,
      };
      break;
    case 'feishu':
      body = { msg_type: 'text', content: { text: content } };
      if (target.secret) {
        body.timestamp = String(Math.floor(now / 1000));
        body.sign = createHmac('sha256', `${body.timestamp}\n${target.secret}`).update('').digest('base64');
      }
      break;
    case 'dingtalk':
      body = { msgtype: 'text', text: { content } };
      if (target.secret) {
        const timestamp = String(now);
        endpoint.searchParams.set('timestamp', timestamp);
        endpoint.searchParams.set(
          'sign',
          createHmac('sha256', target.secret).update(`${timestamp}\n${target.secret}`).digest('base64'),
        );
      }
      break;
    case 'wecom':
      body = { msgtype: 'text', text: { content } };
      break;
    case 'slack':
      body = { text: content };
      break;
    case 'discord':
      body = { content };
      break;
    case 'generic-json':
      body = { title, message: notification.message };
      break;
    case 'generic-text':
      headers['Content-Type'] = 'text/plain; charset=utf-8';
      body = content;
      break;
  }

  if (target.token && preset.startsWith('generic-')) {
    headers.Authorization = `Bearer ${target.token}`;
  }
  return {
    endpoint,
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

function summarizeResponseError(result) {
  if (!result) return MESSAGES['delivery-failed'];
  const body = typeof result.body === 'string' ? result.body.trim().slice(0, 200) : '';
  return body ? `上游返回 HTTP ${result.status}：${body}` : `上游返回 HTTP ${result.status}`;
}

function checkResponse(preset, result) {
  if (!result || result.status < 200 || result.status >= 300) {
    return { ok: false, error: summarizeResponseError(result) };
  }
  const rawBody = typeof result.body === 'string' ? result.body.trim() : '';
  if (!rawBody) return { ok: true };

  let data;
  try {
    data = JSON.parse(rawBody);
  } catch {
    if (preset === 'slack' && rawBody !== 'ok') {
      return { ok: false, error: `Slack 返回异常：${rawBody.slice(0, 200)}` };
    }
    return { ok: true };
  }

  if (!isObject(data)) return { ok: true };

  if (preset === 'feishu' && typeof data.code === 'number' && data.code !== 0) {
    return { ok: false, error: `飞书返回错误（${data.code}）：${data.msg || ''}`.trim() };
  }
  if (preset === 'feishu' && typeof data.StatusCode === 'number' && data.StatusCode !== 0) {
    return { ok: false, error: `飞书返回错误（${data.StatusCode}）：${data.StatusMessage || ''}`.trim() };
  }
  if ((preset === 'dingtalk' || preset === 'wecom') && typeof data.errcode === 'number' && data.errcode !== 0) {
    return { ok: false, error: `机器人返回错误（${data.errcode}）：${data.errmsg || ''}`.trim() };
  }
  if (preset === 'postmark' && typeof data.ErrorCode === 'number' && data.ErrorCode !== 0) {
    return { ok: false, error: `Postmark 返回错误（${data.ErrorCode}）：${data.Message || ''}`.trim() };
  }
  if (preset === 'slack' && data.ok === false) {
    return { ok: false, error: `Slack 返回错误：${data.error || ''}`.trim() };
  }
  return { ok: true };
}

export function createNotifier(input, dependencies = {}) {
  const config = normalizeConfig(input);
  const exchange = dependencies.exchange ?? exchangeHttp;
  const now = dependencies.now ?? Date.now;
  const controllers = new Set();
  let closed = false;

  function status() {
    return {
      ok: true,
      configured: Object.keys(config.profiles).length > 0,
      allowBrowser: config.allowBrowser,
      allowInProcess: config.allowInProcess,
      defaultProfile: config.defaultProfile,
      profiles: Object.entries(config.profiles).map(([id, item]) => ({
        id,
        label: item.label,
        preset: item.preset,
        ...(EXTENSION_PRESETS.includes(item.preset) ? { available: !!findAdapter(item.preset) } : {}),
      })),
    };
  }

  async function send(input, source = 'browser') {
    let controller;
    let timer;
    let adapterSignal;
    let onAdapterStop;
    let abortCode = 'timeout';
    try {
      if (closed) reject('stopped');
      if (
        (source === 'browser' && !config.allowBrowser) ||
        (source === 'in-process' && !config.allowInProcess) ||
        !['browser', 'in-process'].includes(source)
      ) {
        reject('forbidden');
      }
      if (!isObject(input)) reject('invalid-request');

      const message = nonEmptyText(input.message, 'invalid-request');
      const title =
        input.title === undefined || input.title === null || input.title === ''
          ? ''
          : typeof input.title === 'string'
            ? input.title.trim()
            : reject('invalid-request');
      const requestedProfile =
        input.profile === undefined || input.profile === null || input.profile === ''
          ? ''
          : typeof input.profile === 'string'
            ? input.profile.trim()
            : reject('invalid-request');
      const requestedPreset =
        input.preset === undefined || input.preset === null || input.preset === ''
          ? ''
          : typeof input.preset === 'string'
            ? input.preset.trim()
            : reject('invalid-request');

      if (
        requestedPreset &&
        requestedPreset !== 'auto' &&
        !PRESETS.includes(requestedPreset) &&
        !EXTENSION_PRESETS.includes(requestedPreset)
      ) {
        reject('invalid-request');
      }

      let id = requestedProfile || config.defaultProfile;
      if (!requestedProfile && requestedPreset && requestedPreset !== 'auto' && config.profiles[id]?.preset !== requestedPreset) {
        const matches = Object.keys(config.profiles).filter(key => config.profiles[key].preset === requestedPreset);
        id = matches.length === 1 ? matches[0] : '';
      }
      const target = config.profiles[id];
      if (!target || (requestedPreset && requestedPreset !== 'auto' && requestedPreset !== target.preset)) {
        reject('not-configured');
      }

      const request = buildRequest(target, { message, title }, now());
      controller = new AbortController();
      controllers.add(controller);
      const aborted = new Promise((_, rejectPromise) =>
        controller.signal.addEventListener(
          'abort',
          () => rejectPromise(Object.assign(new Error(MESSAGES[closed ? 'stopped' : abortCode]), { code: closed ? 'stopped' : abortCode })),
          { once: true },
        ),
      );
      adapterSignal = request.signal;
      if (adapterSignal) {
        onAdapterStop = () => {
          abortCode = 'stopped';
          controller.abort();
        };
        adapterSignal.addEventListener('abort', onAdapterStop, { once: true });
        if (adapterSignal.aborted) onAdapterStop();
      }
      timer = setTimeout(() => controller.abort(), config.timeoutMs);

      const delivery = (async () => {
        let result;
        try {
          result = await exchange(request.endpoint, {
            headers: request.headers,
            body: request.body,
            signal: controller.signal,
          });
        } catch (err) {
          if (controller.signal.aborted) reject(closed ? 'stopped' : abortCode);
          const cause = err?.cause?.message || err?.message || '';
          reject('delivery-failed', cause ? `请求失败：${cause}` : MESSAGES['delivery-failed']);
        }
        if (controller.signal.aborted) reject(closed ? 'stopped' : abortCode);

        if (request.confirm) {
          const outcome = request.confirm(result);
          if (outcome === true) return { ok: true, profile: id, preset: target.preset };
          const detail = typeof outcome === 'string' && outcome ? outcome : summarizeResponseError(result);
          reject('delivery-failed', detail);
        }

        const checked = checkResponse(target.preset, result);
        if (!checked.ok) reject('delivery-failed', checked.error);
        return { ok: true, profile: id, preset: target.preset };
      })();

      return await Promise.race([delivery, aborted]);
    } catch (error) {
      const code = Object.hasOwn(MESSAGES, error?.code) ? error.code : 'delivery-failed';
      return failure(code, error?.message);
    } finally {
      if (timer) clearTimeout(timer);
      if (adapterSignal && onAdapterStop) adapterSignal.removeEventListener('abort', onAdapterStop);
      if (controller) controllers.delete(controller);
    }
  }

  function close() {
    closed = true;
    for (const controller of controllers) controller.abort();
    controllers.clear();
  }

  return { status, send, close };
}
