import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { createHmac } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';

export const ADAPTER_CHANNEL = 'startpage.ext-notify.adapters.v1';
const EXTENSION_PRESETS = ['push-lite'];
export const PRESETS = Object.freeze(['resend', 'brevo', 'postmark', 'feishu', 'dingtalk', 'wecom', 'slack', 'discord', 'generic-json', 'generic-text']);
const ID = /^[a-z][a-z0-9-]{0,47}$/;
const MESSAGES = Object.freeze({
  'invalid-config': '通知配置无效，请检查目标和渠道参数。',
  'invalid-request': '通知参数无效。',
  forbidden: '此调用来源未获授权。',
  'not-configured': '没有匹配的通知目标。',
  'adapter-unavailable': '通知扩展未安装、未配置或未启用。',
  'rate-limit': '通知过于频繁，请稍后重试。',
  busy: '通知发送繁忙，请稍后重试。',
  timeout: '通知发送超时，结果未知，请勿立即重复发送。',
  'unsafe-target': '通知目标不符合 HTTPS 公网安全规则。',
  'delivery-failed': '通知提供商未确认成功。',
  stopped: '通知插件已停止。',
});
export function failure(code) { return { ok: false, code, error: MESSAGES[code] ?? MESSAGES['delivery-failed'] }; }
function reject(code) { throw Object.assign(new Error(MESSAGES[code]), { code }); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype; }
function keys(value, allowed, code = 'invalid-config') {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) reject(code);
}
function text(value, max, code = 'invalid-config') {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) reject(code);
  return value.trim();
}
function integer(value, fallback, min, max) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) reject('invalid-config');
  return value;
}
function flag(value) { if (value !== undefined && typeof value !== 'boolean') reject('invalid-config'); return value === true; }
function secret(value) { const result = text(value, 4096); if (/[\r\n]/.test(result)) reject('invalid-config'); return result; }
function email(value) {
  const result = text(value, 254);
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(result)) reject('invalid-config');
  return result;
}
function url(value) {
  let target;
  try { target = new URL(text(value, 4096)); } catch { reject('invalid-config'); }
  if (target.protocol !== 'https:' || (target.port && target.port !== '443') || target.username || target.password || target.hash || isIP(target.hostname) || !/^[a-z0-9.-]+$/i.test(target.hostname) || target.hostname.startsWith('.') || target.hostname.endsWith('.') || target.hostname.includes('..')) reject('invalid-config');
  return target;
}
export function normalizeExternalEndpoint(value, allowHosts) {
  const target = url(value);
  if (!Array.isArray(allowHosts) || allowHosts.length < 1 || allowHosts.length > 20 || allowHosts.some(item => typeof item !== 'string' || !/^[a-z0-9.-]+$/.test(item) || isIP(item)) || !allowHosts.includes(target.hostname)) reject('invalid-config');
  return target;
}
function findAdapter(preset) {
  let result, count = 0;
  // Process-wide channel lookup works even when host installation uses separate repository snapshots.
  channel(ADAPTER_CHANNEL).publish({ version: 1, preset, provide(adapter) {
    if (adapter?.preset === preset && typeof adapter.build === 'function' && typeof adapter.confirm === 'function' && adapter.signal instanceof AbortSignal && !adapter.signal.aborted) { result = adapter; count++; }
  } });
  return count === 1 ? result : undefined;
}
function profile(value) {
  keys(value, ['preset', 'label', 'url', 'token', 'secret', 'from', 'to', 'allowHosts']);
  if (!PRESETS.includes(value.preset) && !EXTENSION_PRESETS.includes(value.preset)) reject('invalid-config');
  const result = { preset: value.preset, label: value.label === undefined ? value.preset : text(value.label, 64) };
  if (EXTENSION_PRESETS.includes(value.preset)) { keys(value, ['preset', 'label']); return result; }
  const mail = ['resend', 'brevo', 'postmark'].includes(result.preset);
  if (mail) {
    if (value.url !== undefined || value.secret !== undefined || value.allowHosts !== undefined) reject('invalid-config');
    result.token = secret(value.token); result.from = email(value.from);
    if (!Array.isArray(value.to) || value.to.length < 1 || value.to.length > 10) reject('invalid-config');
    result.to = value.to.map(email);
    return result;
  }
  if (value.from !== undefined || value.to !== undefined) reject('invalid-config');
  result.url = url(value.url);
  const host = result.url.hostname;
  const path = result.url.pathname;
  const params = result.url.searchParams;
  let valid = false;
  switch (result.preset) {
    case 'feishu': valid = host === 'open.feishu.cn' && /^\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9-]+$/.test(path) && !result.url.search; break;
    case 'dingtalk': valid = host === 'oapi.dingtalk.com' && path === '/robot/send' && /^[a-zA-Z0-9]+$/.test(params.get('access_token') ?? '') && [...params.keys()].length === 1; break;
    case 'wecom': valid = host === 'qyapi.weixin.qq.com' && path === '/cgi-bin/webhook/send' && /^[a-zA-Z0-9-]+$/.test(params.get('key') ?? '') && [...params.keys()].length === 1; break;
    case 'slack': valid = host === 'hooks.slack.com' && /^\/services\/[a-zA-Z0-9/_-]+$/.test(path) && !result.url.search; break;
    case 'discord': valid = ['discord.com', 'discordapp.com'].includes(host) && /^\/api\/webhooks\/\d+\/[a-zA-Z0-9_-]+$/.test(path) && !result.url.search; break;
    default:
      normalizeExternalEndpoint(value.url, value.allowHosts);
      valid = true;
  }
  if (!valid || (value.secret !== undefined && !['feishu', 'dingtalk'].includes(result.preset)) || (value.token !== undefined && !result.preset.startsWith('generic-')) || (value.allowHosts !== undefined && !result.preset.startsWith('generic-'))) reject('invalid-config');
  if (value.secret !== undefined) result.secret = secret(value.secret);
  if (value.token !== undefined) result.token = secret(value.token);
  return result;
}
export function normalizeConfig(input) {
  keys(input, ['profiles', 'defaultProfile', 'allowBrowser', 'allowInProcess', 'timeoutMs', 'rateLimitPerMinute', 'maxConcurrent']);
  const source = input.profiles ?? {};
  if (!object(source) || Object.keys(source).length > 30) reject('invalid-config');
  const profiles = Object.create(null);
  for (const [id, value] of Object.entries(source)) { if (!ID.test(id)) reject('invalid-config'); profiles[id] = profile(value); }
  const ids = Object.keys(profiles);
  const defaultProfile = input.defaultProfile ?? (ids.length === 1 ? ids[0] : '');
  if (typeof defaultProfile !== 'string' || (defaultProfile && !Object.hasOwn(profiles, defaultProfile))) reject('invalid-config');
  return { profiles, defaultProfile, allowBrowser: flag(input.allowBrowser), allowInProcess: flag(input.allowInProcess), timeoutMs: integer(input.timeoutMs, 8000, 1000, 15000), rateLimitPerMinute: integer(input.rateLimitPerMinute, 10, 1, 60), maxConcurrent: integer(input.maxConcurrent, 2, 1, 5) };
}

// Only globally routable IPv4 and 2000::/3 IPv6; reject mapped, transition and special ranges.
export function isPublicAddress(address) {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  if (isIP(address) !== 6) return false;
  const parts = address.toLowerCase().split(':');
  const first = parseInt(parts[0], 16), second = parseInt(parts[1] || '0', 16);
  return first >= 0x2000 && first < 0x3fff && first !== 0x2002 && !(first === 0x2001 && (second <= 0x1ff || second === 0xdb8));
}

export async function resolveTarget(hostname) { return dnsLookup(hostname, { all: true, verbatim: true }); }
export function exchangeHttps(target, init) {
  return new Promise((resolve, rejectPromise) => {
    const req = https.request(target, {
      method: 'POST', agent: false, signal: init.signal,
      headers: { ...init.headers, 'Content-Length': Buffer.byteLength(init.body) },
      lookup: (_hostname, options, callback) => {
        const selected = init.address;
        if (options.all) callback(null, [selected]); else callback(null, selected.address, selected.family);
      },
    }, res => {
      let size = 0; const chunks = [];
      res.on('data', chunk => {
        size += chunk.length;
        if (size > 65536) { res.destroy(); rejectPromise(new Error('response limit')); return; }
        chunks.push(chunk);
      });
      res.on('error', rejectPromise);
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', rejectPromise);
    req.end(init.body);
  });
}
function buildRequest(target, notification, now) {
  const { preset } = target;
  const title = notification.title || '起始页通知';
  const content = `${title}\n${notification.message}`;
  const limit = preset === 'discord' ? 2000 : ['feishu', 'dingtalk', 'wecom'].includes(preset) ? 2048 : 5000;
  if (Buffer.byteLength(content, 'utf8') > limit && !['resend', 'brevo', 'postmark'].includes(preset)) reject('invalid-request');
  if (EXTENSION_PRESETS.includes(preset)) {
    const adapter = findAdapter(preset);
    if (!adapter) reject('adapter-unavailable');
    const request = adapter.build(notification);
    return { ...request, endpoint: url(request.endpoint?.href), confirm: adapter.confirm, signal: adapter.signal };
  }
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  let endpoint = target.url ? new URL(target.url.href) : undefined;
  let body;
  switch (preset) {
    case 'resend': endpoint = new URL('https://api.resend.com/emails'); headers.Authorization = `Bearer ${target.token}`; body = { from: target.from, to: target.to, subject: title, text: notification.message }; break;
    case 'brevo': endpoint = new URL('https://api.brevo.com/v3/smtp/email'); headers['api-key'] = target.token; body = { sender: { email: target.from }, to: target.to.map(email => ({ email })), subject: title, textContent: notification.message }; break;
    case 'postmark': endpoint = new URL('https://api.postmarkapp.com/email'); headers['X-Postmark-Server-Token'] = target.token; body = { From: target.from, To: target.to.join(','), Subject: title, TextBody: notification.message }; break;
    case 'feishu':
      body = { msg_type: 'text', content: { text: content } };
      if (target.secret) { body.timestamp = String(Math.floor(now / 1000)); body.sign = createHmac('sha256', `${body.timestamp}\n${target.secret}`).update('').digest('base64'); }
      break;
    case 'dingtalk':
      body = { msgtype: 'text', text: { content } };
      if (target.secret) { const timestamp = String(now); endpoint.searchParams.set('timestamp', timestamp); endpoint.searchParams.set('sign', createHmac('sha256', target.secret).update(`${timestamp}\n${target.secret}`).digest('base64')); }
      break;
    case 'wecom': body = { msgtype: 'text', text: { content } }; break;
    case 'slack': body = { text: content, mrkdwn: false }; break;
    case 'discord': body = { content, allowed_mentions: { parse: [] } }; break;
    case 'generic-json': body = { title, message: notification.message }; break;
    case 'generic-text': headers['Content-Type'] = 'text/plain; charset=utf-8'; body = content; break;
  }
  if (target.token && preset.startsWith('generic-')) headers.Authorization = `Bearer ${target.token}`;
  return { endpoint, headers, body: typeof body === 'string' ? body : JSON.stringify(body) };
}
function confirmed(preset, result) {
  if (!result || result.status < 200 || result.status >= 300) return false;
  if (preset === 'slack') return result.body.trim() === 'ok';
  if (['discord', 'generic-json', 'generic-text'].includes(preset)) return true;
  let data;
  try { data = JSON.parse(result.body); } catch { return false; }
  if (!object(data)) return false;
  if (preset === 'resend') return typeof data.id === 'string' && !!data.id;
  if (preset === 'brevo') return typeof data.messageId === 'string' && !!data.messageId;
  if (preset === 'postmark') return data.ErrorCode === 0;
  if (preset === 'feishu') return data.code === 0 || data.StatusCode === 0;
  return data.errcode === 0;
}

export function createNotifier(input, dependencies = {}) {
  const config = normalizeConfig(input);
  const resolve = dependencies.resolve ?? resolveTarget;
  const exchange = dependencies.exchange ?? exchangeHttps;
  const now = dependencies.now ?? Date.now;
  const controllers = new Set();
  const attempts = [];
  let closed = false;
  function status() {
    return { ok: true, configured: Object.keys(config.profiles).length > 0, allowBrowser: config.allowBrowser, allowInProcess: config.allowInProcess, defaultProfile: config.defaultProfile, profiles: Object.entries(config.profiles).map(([id, item]) => ({ id, label: item.label, preset: item.preset, ...(EXTENSION_PRESETS.includes(item.preset) ? { available: !!findAdapter(item.preset) } : {}) })) };
  }
  async function send(input, source = 'browser') {
    let controller, timer, adapterSignal, onAdapterStop;
    let abortCode = 'timeout';
    try {
      if (closed) reject('stopped');
      if ((source === 'browser' && !config.allowBrowser) || (source === 'in-process' && !config.allowInProcess) || !['browser', 'in-process'].includes(source)) reject('forbidden');
      keys(input, ['profile', 'preset', 'title', 'message'], 'invalid-request');
      if (input.profile !== undefined && (typeof input.profile !== 'string' || !ID.test(input.profile))) reject('invalid-request');
      if (input.preset !== undefined && input.preset !== 'auto' && !PRESETS.includes(input.preset) && !EXTENSION_PRESETS.includes(input.preset)) reject('invalid-request');
      const message = text(input.message, 4000, 'invalid-request');
      const title = input.title === undefined || input.title === '' ? '' : text(input.title, 120, 'invalid-request');
      if (/[\r\n]/.test(title)) reject('invalid-request');
      let id = input.profile || config.defaultProfile;
      if (!input.profile && input.preset && input.preset !== 'auto' && config.profiles[id]?.preset !== input.preset) {
        const matches = Object.keys(config.profiles).filter(key => config.profiles[key].preset === input.preset);
        id = matches.length === 1 ? matches[0] : '';
      }
      const target = config.profiles[id];
      if (!target || (input.preset && input.preset !== 'auto' && input.preset !== target.preset)) reject('not-configured');
      if (controllers.size >= config.maxConcurrent) reject('busy');
      const time = now();
      while (attempts.length && attempts[0] <= time - 60000) attempts.shift();
      if (attempts.length >= config.rateLimitPerMinute) reject('rate-limit');
      const request = buildRequest(target, { message, title }, time);
      attempts.push(time);
      controller = new AbortController(); controllers.add(controller);
      const aborted = new Promise((_, rejectPromise) => controller.signal.addEventListener('abort', () => rejectPromise(Object.assign(new Error('aborted'), { code: closed ? 'stopped' : abortCode })), { once: true }));
      adapterSignal = request.signal;
      if (adapterSignal) {
        onAdapterStop = () => { abortCode = 'stopped'; controller.abort(); };
        adapterSignal.addEventListener('abort', onAdapterStop, { once: true });
        if (adapterSignal.aborted) onAdapterStop();
      }
      timer = setTimeout(() => controller.abort(), config.timeoutMs);
      const delivery = (async () => {
        const addresses = await resolve(request.endpoint.hostname);
        if (controller.signal.aborted) reject(closed ? 'stopped' : abortCode);
        if (!Array.isArray(addresses) || !addresses.length || addresses.some(item => !object(item) || !isPublicAddress(item.address) || isIP(item.address) !== item.family)) reject('unsafe-target');
        const result = await exchange(request.endpoint, { headers: request.headers, body: request.body, address: addresses[0], signal: controller.signal });
        const accepted = request.confirm ? result?.status >= 200 && result.status < 300 && request.confirm(result) === true : confirmed(target.preset, result);
        if (!accepted) reject('delivery-failed');
        return { ok: true, profile: id, preset: target.preset };
      })();
      return await Promise.race([delivery, aborted]);
    } catch (error) {
      return failure(Object.hasOwn(MESSAGES, error?.code) ? error.code : 'delivery-failed');
    } finally {
      if (timer) clearTimeout(timer);
      if (adapterSignal && onAdapterStop) adapterSignal.removeEventListener('abort', onAdapterStop);
      if (controller) controllers.delete(controller);
    }
  }
  function close() { closed = true; for (const controller of controllers) controller.abort(); controllers.clear(); }
  return { status, send, close };
}
