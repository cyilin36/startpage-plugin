import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

export const DEFAULT_SUBSCRIPTION_USER_AGENT = 'clash-verge/v2.0.0';

export const SUBSCRIPTION_UA_PRESETS = Object.freeze([
  { label: 'Clash Verge', value: 'clash-verge/v2.0.0' },
  { label: 'Mihomo', value: 'clash-meta/v1.18.0' },
  { label: 'Shadowrocket', value: 'Shadowrocket/2276' },
]);

const MAX_REDIRECTS = 5;
const MAX_FALLBACK_BODY_BYTES = 65_536;
const MAX_FALLBACK_SCAN_CHARS = 32_768;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year, month) {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function formatCalendarKey(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function parseValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return formatCalendarKey(year, month, day);
}

function formatLocalDateKey(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return formatCalendarKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

function safeHttpUrlLocal(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

export function maskSubscriptionUrl(rawUrl) {
  const safe = safeHttpUrlLocal(rawUrl);
  if (!safe) return { host: '', masked: '' };
  try {
    const u = new URL(safe);
    return {
      host: u.host,
      masked: `${u.protocol}//${u.host}/•••`,
    };
  } catch {
    return { host: '', masked: '' };
  }
}

function readHeader(headers, name) {
  if (!headers) return '';
  const lower = name.toLowerCase();
  if (typeof headers.get === 'function') {
    const v = headers.get(lower) ?? headers.get(name);
    return typeof v === 'string' ? v.trim() : '';
  }
  if (typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lower) {
        if (Array.isArray(v)) return typeof v[0] === 'string' ? v[0].trim() : '';
        return typeof v === 'string' ? v.trim() : '';
      }
    }
  }
  return '';
}

export function parseSubscriptionUserinfo(headerValue) {
  if (typeof headerValue !== 'string' || !headerValue.trim()) return null;

  let upload = null;
  let download = null;
  let total = null;
  let expireTimestamp = null;
  let foundAny = false;

  const tokens = headerValue.split(/[;,\s]+/).filter(Boolean);
  for (const token of tokens) {
    const eqIdx = token.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = token.slice(0, eqIdx).trim().toLowerCase();
    const rawVal = token.slice(eqIdx + 1).trim();
    if (!rawVal) continue;
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 0) continue;
    const intVal = Math.trunc(num);

    if (key === 'upload') {
      upload = intVal;
      foundAny = true;
    } else if (key === 'download') {
      download = intVal;
      foundAny = true;
    } else if (key === 'total') {
      total = intVal;
      foundAny = true;
    } else if (key === 'expire') {
      expireTimestamp = intVal > 1e12 ? Math.trunc(intVal / 1000) : intVal;
      foundAny = true;
    }
  }

  if (!foundAny) return null;

  const used = upload !== null || download !== null ? (upload ?? 0) + (download ?? 0) : null;
  const remaining = total !== null && total > 0 && used !== null ? Math.max(0, total - used) : null;
  const expireDate = expireTimestamp !== null && expireTimestamp > 0 ? formatLocalDateKey(expireTimestamp * 1000) : '';
  const neverExpires = expireTimestamp === 0;

  return {
    upload,
    download,
    used,
    total,
    remaining,
    expireTimestamp,
    expireDate,
    neverExpires,
  };
}

function stripConfigSuffix(name) {
  return name.replace(/\.(yaml|yml|txt|conf|json)$/i, '').trim();
}

export function parseProfileTitle(headers) {
  const rawTitle = readHeader(headers, 'profile-title');
  if (rawTitle) {
    if (/^base64:/i.test(rawTitle)) {
      const encoded = rawTitle.slice(7).trim();
      try {
        const decoded = Buffer.from(encoded, 'base64').toString('utf8').trim();
        if (decoded) return stripConfigSuffix(decoded);
      } catch {
        // Fallback to raw title
      }
    }
    return stripConfigSuffix(rawTitle);
  }

  const disp = readHeader(headers, 'content-disposition');
  if (!disp) return '';

  const starMatch = /filename\*\s*=\s*(?:utf-8''|UTF-8'')([^;\r\n]+)/i.exec(disp);
  if (starMatch) {
    const rawName = starMatch[1].trim().replace(/^["']|["']$/g, '');
    try {
      const decoded = decodeURIComponent(rawName).trim();
      if (decoded) return stripConfigSuffix(decoded);
    } catch {
      if (rawName) return stripConfigSuffix(rawName);
    }
  }

  const quotedMatch = /filename\s*=\s*"([^"\r\n]+)"/i.exec(disp);
  if (quotedMatch) {
    return stripConfigSuffix(quotedMatch[1].trim());
  }

  const plainMatch = /filename\s*=\s*([^;\r\n]+)/i.exec(disp);
  if (plainMatch) {
    return stripConfigSuffix(plainMatch[1].trim().replace(/^["']|["']$/g, ''));
  }

  return '';
}

export function parseProfileWebPageUrl(headers) {
  return safeHttpUrlLocal(readHeader(headers, 'profile-web-page-url'));
}

export function parseUpdateIntervalHours(headers) {
  const raw = readHeader(headers, 'profile-update-interval');
  if (!raw) return null;
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(720, Math.max(1, num));
}

function unitToBytes(value, unitRaw) {
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num) || num < 0) return null;
  const unit = unitRaw.toUpperCase();
  if (unit === 'TB' || unit === 'TIB' || unit === 'T') return Math.round(num * 1024 ** 4);
  if (unit === 'GB' || unit === 'GIB' || unit === 'G') return Math.round(num * 1024 ** 3);
  if (unit === 'MB' || unit === 'MIB' || unit === 'M') return Math.round(num * 1024 ** 2);
  if (unit === 'KB' || unit === 'KIB' || unit === 'K') return Math.round(num * 1024);
  return null;
}

function safeDecodeUriComponent(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function extractCandidateLines(bodyText) {
  const slice = bodyText.slice(0, MAX_FALLBACK_SCAN_CHARS);
  const candidates = [];

  const compact = slice.replace(/\s+/g, '');
  const looksLikeBase64 =
    compact.length >= 16 &&
    compact.length % 4 === 0 &&
    /^[A-Za-z0-9+/=_-]+$/.test(compact) &&
    !slice.includes('proxies:') &&
    !slice.includes('://');

  let textToScan = slice;
  if (looksLikeBase64) {
    try {
      const normalizedB64 = compact.replace(/-/g, '+').replace(/_/g, '/');
      const decoded = Buffer.from(normalizedB64, 'base64').toString('utf8');
      if (decoded.includes('://') || /(?:到期|剩余|流量|expire|traffic)/i.test(decoded)) {
        textToScan = decoded.slice(0, MAX_FALLBACK_SCAN_CHARS);
      }
    } catch {
      // Keep original text
    }
  }

  const lines = textToScan.split(/\r?\n/).slice(0, 60);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('vmess://')) {
      const encoded = line.slice(8).trim();
      try {
        const json = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
        if (json && typeof json.ps === 'string' && json.ps.trim()) {
          candidates.push(json.ps.trim());
          continue;
        }
      } catch {
        // Fall through
      }
    }

    const hashIdx = line.indexOf('#');
    if (line.includes('://') && hashIdx > 0) {
      const frag = safeDecodeUriComponent(line.slice(hashIdx + 1).trim());
      if (frag) {
        candidates.push(frag);
        continue;
      }
    }

    const yamlNameMatch = /(?:^|[{,\s])name\s*:\s*['"]?([^'",}\r\n]+)['"]?/i.exec(line);
    if (yamlNameMatch) {
      candidates.push(yamlNameMatch[1].trim());
      continue;
    }

    candidates.push(line);
  }

  return candidates.slice(0, 40);
}

export function parseSubscriptionBodyFallback(bodyText) {
  if (typeof bodyText !== 'string' || !bodyText.trim()) return null;
  const lines = extractCandidateLines(bodyText);

  let expireDate = '';
  let neverExpires = false;
  let remaining = null;
  let used = null;
  let total = null;

  const expiryRegex = /(?:到期|过期|有效期|expire|expired)[^0-9]{0,12}(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/i;
  const neverRegex = /(?:长期有效|永久有效|永久|不限时|never\s*expire)/i;
  const remainRegex = /(?:剩余流量|可用流量|剩余|remain(?:ing)?)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(TB|TiB|GB|GiB|MB|MiB|KB|KiB|T|G|M|K)\b/i;
  const usedRegex = /(?:已用流量|已用|used)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(TB|TiB|GB|GiB|MB|MiB|KB|KiB|T|G|M|K)\b/i;
  const totalRegex = /(?:总流量|总量|total)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(TB|TiB|GB|GiB|MB|MiB|KB|KiB|T|G|M|K)\b/i;

  for (const line of lines) {
    if (!expireDate) {
      const m = expiryRegex.exec(line);
      if (m) {
        const parsed = parseValidCalendarDate(
          Number.parseInt(m[1], 10),
          Number.parseInt(m[2], 10),
          Number.parseInt(m[3], 10),
        );
        if (parsed) expireDate = parsed;
      } else if (!neverExpires && neverRegex.test(line)) {
        neverExpires = true;
      }
    }

    if (remaining === null) {
      const m = remainRegex.exec(line);
      if (m) remaining = unitToBytes(m[1], m[2]);
    }
    if (used === null) {
      const m = usedRegex.exec(line);
      if (m) used = unitToBytes(m[1], m[2]);
    }
    if (total === null) {
      const m = totalRegex.exec(line);
      if (m) total = unitToBytes(m[1], m[2]);
    }
  }

  if (total !== null && total > 0) {
    if (used === null && remaining !== null) {
      used = Math.max(0, total - remaining);
    } else if (remaining === null && used !== null) {
      remaining = Math.max(0, total - used);
    }
  } else if (used !== null && remaining !== null) {
    total = used + remaining;
  }

  if (!expireDate && !neverExpires && remaining === null && used === null && total === null) {
    return null;
  }

  return {
    upload: null,
    download: null,
    used,
    total,
    remaining,
    expireTimestamp: neverExpires ? 0 : null,
    expireDate,
    neverExpires,
  };
}

function buildProxyAuthHeader(proxyUrlObj) {
  if (!proxyUrlObj.username && !proxyUrlObj.password) return '';
  const user = decodeURIComponent(proxyUrlObj.username || '');
  const pass = decodeURIComponent(proxyUrlObj.password || '');
  return `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
}

function openProxyTunnel(proxyUrlObj, targetUrlObj, signal) {
  return new Promise((resolve, reject) => {
    const targetPort = Number(targetUrlObj.port) || 443;
    const authority = `${targetUrlObj.hostname}:${targetPort}`;
    const proxyPort = Number(proxyUrlObj.port) || (proxyUrlObj.protocol === 'https:' ? 443 : 80);
    const transport = proxyUrlObj.protocol === 'https:' ? https : http;
    const proxyAuth = buildProxyAuthHeader(proxyUrlObj);
    const connectHeaders = {
      Host: authority,
      ...(proxyAuth ? { 'Proxy-Authorization': proxyAuth } : {}),
    };

    let settled = false;
    let connectReq = null;
    let tlsSocket = null;

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    const fail = err => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        connectReq?.destroy();
      } catch {
        /* ignore */
      }
      try {
        tlsSocket?.destroy();
      } catch {
        /* ignore */
      }
      reject(err);
    };

    const onAbort = () => {
      fail(Object.assign(new Error('请求已取消'), { name: 'AbortError' }));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    connectReq = transport.request({
      host: proxyUrlObj.hostname,
      port: proxyPort,
      method: 'CONNECT',
      path: authority,
      headers: connectHeaders,
    });

    connectReq.on('connect', (res, socket, head) => {
      if (settled) {
        socket.destroy();
        return;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        socket.destroy();
        fail(new Error(`代理隧道建立失败（HTTP ${res.statusCode}）`));
        return;
      }
      if (head && head.length > 0 && typeof socket.unshift === 'function') {
        socket.unshift(head);
      }
      tlsSocket = tls.connect({
        socket,
        servername: targetUrlObj.hostname,
      });
      tlsSocket.once('secureConnect', () => {
        if (settled) {
          tlsSocket.destroy();
          return;
        }
        settled = true;
        cleanup();
        resolve(tlsSocket);
      });
      tlsSocket.once('error', fail);
    });

    connectReq.on('error', fail);
    connectReq.end();
  });
}

async function requestViaProxy(targetUrl, proxyUrl, userAgent, signal) {
  const targetObj = new URL(targetUrl);
  const proxyObj = new URL(proxyUrl);
  const proxyPort = Number(proxyObj.port) || (proxyObj.protocol === 'https:' ? 443 : 80);
  const proxyAuth = buildProxyAuthHeader(proxyObj);
  const baseHeaders = {
    'User-Agent': userAgent,
    Accept: '*/*',
    'Accept-Encoding': 'identity',
  };

  if (targetObj.protocol === 'https:') {
    const socket = await openProxyTunnel(proxyObj, targetObj, signal);
    return new Promise((resolve, reject) => {
      let settled = false;
      let req = null;

      const onAbort = () => {
        if (settled) return;
        settled = true;
        try {
          req?.destroy();
        } catch {
          /* ignore */
        }
        try {
          socket.destroy();
        } catch {
          /* ignore */
        }
        reject(Object.assign(new Error('请求已取消'), { name: 'AbortError' }));
      };

      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });

      const targetPath = `${targetObj.pathname || '/'}${targetObj.search || ''}`;
      req = https.request(
        {
          hostname: targetObj.hostname,
          port: Number(targetObj.port) || 443,
          path: targetPath,
          method: 'GET',
          headers: {
            ...baseHeaders,
            Host: targetObj.host,
            Connection: 'close',
          },
          createConnection: () => socket,
        },
        res => {
          if (settled) {
            res.destroy();
            return;
          }
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            readLimitedBody: async maxBytes => readNodeStreamLimited(res, maxBytes, signal),
            abortBody: () => {
              try {
                res.destroy();
              } catch {
                /* ignore */
              }
              try {
                socket.destroy();
              } catch {
                /* ignore */
              }
            },
          });
        },
      );

      req.on('error', err => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        try {
          socket.destroy();
        } catch {
          /* ignore */
        }
        reject(err);
      });
      req.end();
    });
  }

  const transport = proxyObj.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    let settled = false;
    let req = null;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try {
        req?.destroy();
      } catch {
        /* ignore */
      }
      reject(Object.assign(new Error('请求已取消'), { name: 'AbortError' }));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    req = transport.request(
      {
        hostname: proxyObj.hostname,
        port: proxyPort,
        method: 'GET',
        path: targetObj.href,
        headers: {
          ...baseHeaders,
          Host: targetObj.host,
          Connection: 'close',
          ...(proxyAuth ? { 'Proxy-Authorization': proxyAuth } : {}),
        },
      },
      res => {
        if (settled) {
          res.destroy();
          return;
        }
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          readLimitedBody: async maxBytes => readNodeStreamLimited(res, maxBytes, signal),
          abortBody: () => {
            try {
              res.destroy();
            } catch {
              /* ignore */
            }
          },
        });
      },
    );

    req.on('error', err => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    req.end();
  });
}

function readNodeStreamLimited(stream, maxBytes, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let done = false;

    const finish = (err, text = '') => {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort', onAbort);
      stream.off('data', onData);
      stream.off('end', onEnd);
      stream.off('error', onError);
      try {
        stream.destroy();
      } catch {
        /* ignore */
      }
      if (err) reject(err);
      else resolve(text);
    };

    const onAbort = () => {
      finish(Object.assign(new Error('请求已取消'), { name: 'AbortError' }));
    };
    const onData = chunk => {
      const buf = Buffer.from(chunk);
      const remaining = maxBytes - totalBytes;
      if (remaining > 0) {
        chunks.push(buf.subarray(0, remaining));
        totalBytes += Math.min(buf.length, remaining);
      }
      if (totalBytes >= maxBytes) {
        finish(null, Buffer.concat(chunks).toString('utf8'));
      }
    };
    const onEnd = () => {
      finish(null, Buffer.concat(chunks).toString('utf8'));
    };
    const onError = err => {
      finish(err);
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    stream.on('data', onData);
    stream.once('end', onEnd);
    stream.once('error', onError);
  });
}

async function readWebStreamLimited(body, maxBytes) {
  if (!body || typeof body.getReader !== 'function') return '';
  const reader = body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (totalBytes < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      const buf = Buffer.from(value);
      const remaining = maxBytes - totalBytes;
      chunks.push(buf.subarray(0, remaining));
      totalBytes += Math.min(buf.length, remaining);
      if (totalBytes >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function requestDirect(targetUrl, userAgent, signal, fetchImpl) {
  const response = await fetchImpl(targetUrl, {
    method: 'GET',
    redirect: 'manual',
    headers: {
      'User-Agent': userAgent,
      Accept: '*/*',
      'Accept-Encoding': 'identity',
    },
    signal,
  });

  return {
    status: response.status,
    headers: response.headers,
    readLimitedBody: async maxBytes => {
      if (response.body && typeof response.body.getReader === 'function') {
        return readWebStreamLimited(response.body, maxBytes);
      }
      if (typeof response.text === 'function') {
        const txt = await response.text();
        return txt.slice(0, maxBytes);
      }
      return '';
    },
    abortBody: () => {
      if (response.body && typeof response.body.cancel === 'function') {
        void response.body.cancel().catch(() => {});
      }
    },
  };
}

export async function fetchSubscriptionInfo(rawUrl, options = {}) {
  const targetUrl = safeHttpUrlLocal(rawUrl);
  if (!targetUrl) {
    return { ok: false, code: 'invalid-url', error: '订阅链接仅支持 http:// 或 https:// 开头的有效地址。' };
  }

  const rawProxy = typeof options.proxyUrl === 'string' ? options.proxyUrl.trim() : '';
  let proxyUrl = '';
  if (rawProxy) {
    proxyUrl = safeHttpUrlLocal(rawProxy);
    if (!proxyUrl) {
      return { ok: false, code: 'invalid-proxy', error: '订阅代理地址仅支持 http:// 或 https:// 开头的有效地址。' };
    }
  }

  const userAgent =
    typeof options.userAgent === 'string' && options.userAgent.trim() && !/[\r\n]/.test(options.userAgent)
      ? options.userAgent.trim()
      : DEFAULT_SUBSCRIPTION_USER_AGENT;

  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.round(options.timeoutMs)
      : 15_000;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (!proxyUrl && typeof fetchImpl !== 'function') {
    return { ok: false, code: 'fetch-unavailable', error: '当前运行环境不支持 HTTP 请求。' };
  }

  const controller = new AbortController();
  let timedOut = false;
  const externalSignal = options.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return { ok: false, code: 'aborted', error: '订阅同步已取消。' };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let currentUrl = targetUrl;
  let currentResponse = null;

  try {
    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
      currentResponse = proxyUrl
        ? await requestViaProxy(currentUrl, proxyUrl, userAgent, controller.signal)
        : await requestDirect(currentUrl, userAgent, controller.signal, fetchImpl);

      const status = currentResponse.status;
      if (status >= 300 && status < 400) {
        const location = readHeader(currentResponse.headers, 'location');
        currentResponse.abortBody();
        currentResponse = null;
        if (!location) {
          return { ok: false, code: 'redirect-error', error: `订阅返回重定向状态（HTTP ${status}），但缺少目标地址。` };
        }
        let nextUrl = '';
        try {
          const resolved = new URL(location, currentUrl);
          if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
            nextUrl = resolved.href;
          }
        } catch {
          nextUrl = '';
        }
        if (!nextUrl) {
          return { ok: false, code: 'redirect-error', error: '订阅重定向到了不受支持的协议地址。' };
        }
        if (redirectCount === MAX_REDIRECTS) {
          return { ok: false, code: 'too-many-redirects', error: '订阅重定向次数过多。' };
        }
        currentUrl = nextUrl;
        continue;
      }

      break;
    }

    if (!currentResponse) {
      return { ok: false, code: 'network-error', error: '订阅请求未收到响应。' };
    }

    if (currentResponse.status < 200 || currentResponse.status >= 300) {
      const codeStatus = currentResponse.status;
      currentResponse.abortBody();
      return {
        ok: false,
        code: 'http-error',
        status: codeStatus,
        error: `订阅返回 HTTP ${codeStatus}`,
      };
    }

    const headers = currentResponse.headers;
    const headerUserinfo = parseSubscriptionUserinfo(readHeader(headers, 'subscription-userinfo'));
    const profileTitle = parseProfileTitle(headers);
    const profileWebPageUrl = parseProfileWebPageUrl(headers);
    const updateIntervalHours = parseUpdateIntervalHours(headers);

    if (headerUserinfo) {
      currentResponse.abortBody();
      return {
        ok: true,
        data: {
          ...headerUserinfo,
          profileTitle,
          profileWebPageUrl,
          updateIntervalHours,
          source: 'header',
        },
      };
    }

    const bodyText = await currentResponse.readLimitedBody(MAX_FALLBACK_BODY_BYTES);
    const bodyUserinfo = parseSubscriptionBodyFallback(bodyText);
    if (bodyUserinfo) {
      return {
        ok: true,
        data: {
          ...bodyUserinfo,
          profileTitle,
          profileWebPageUrl,
          updateIntervalHours,
          source: 'body',
        },
      };
    }

    return {
      ok: false,
      code: 'no-userinfo',
      error: '订阅请求成功，但未在响应头或节点信息中识别到到期时间或流量数据。',
      partial: {
        profileTitle,
        profileWebPageUrl,
        updateIntervalHours,
      },
    };
  } catch (error) {
    currentResponse?.abortBody?.();
    if (timedOut) {
      return { ok: false, code: 'timeout', error: '请求订阅超时，请检查网络或尝试配置订阅代理。' };
    }
    if (externalSignal?.aborted || error?.name === 'AbortError') {
      return { ok: false, code: 'aborted', error: '订阅同步已取消。' };
    }
    const detail = error?.cause?.message || error?.message || '网络请求失败';
    return { ok: false, code: 'network-error', error: `请求订阅失败：${detail}` };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
