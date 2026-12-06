import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

export const SUPPORTED_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);
export const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
export const DEFAULT_TEST_URL = 'https://www.google.com/generate_204';
export const PROXY_ENV_KEYS = Object.freeze([
  'HTTP_PROXY',
  'http_proxy',
  'HTTPS_PROXY',
  'https_proxy',
  'ALL_PROXY',
  'all_proxy',
  'NO_PROXY',
  'no_proxy',
]);
export const LOCAL_NO_PROXY_ENTRIES = Object.freeze(['localhost', '127.0.0.1', '::1', '.local']);

const MAX_CONNECT_HEADER_BYTES = 16 * 1024;

const SOCKS5_ERROR_MESSAGES = Object.freeze({
  0x01: 'SOCKS5 代理服务器内部错误（general failure）。',
  0x02: 'SOCKS5 代理规则不允许该连接（connection not allowed by ruleset）。',
  0x03: 'SOCKS5 代理返回目标网络不可达（network unreachable）。',
  0x04: 'SOCKS5 代理返回目标主机不可达（host unreachable）。',
  0x05: 'SOCKS5 代理返回目标拒绝连接（connection refused）。',
  0x06: 'SOCKS5 代理 TTL 超时（TTL expired）。',
  0x07: 'SOCKS5 代理不支持该命令（command not supported）。',
  0x08: 'SOCKS5 代理不支持该地址类型（address type not supported）。',
});

export function proxyError(code, message) {
  return Object.assign(new Error(message), { code });
}

export function normalizeHost(raw) {
  if (typeof raw !== 'string') return '';
  let host = raw.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  while (host.endsWith('.')) {
    host = host.slice(0, -1);
  }
  return host;
}

function formatHostForAuthority(hostname) {
  const clean = normalizeHost(hostname);
  return clean.includes(':') ? `[${clean}]` : clean;
}

export function formatAuthority(hostname, port) {
  const hostPart = formatHostForAuthority(hostname);
  return `${hostPart}:${port}`;
}

export function ipv4ToInt(ip) {
  if (typeof ip !== 'string') return null;
  const trimmed = ip.trim();
  if (net.isIPv4(trimmed) === false) return null;
  const parts = trimmed.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    value = (value * 256) + num;
  }
  return value >>> 0;
}

export function ipv6ToBigInt(rawIp) {
  if (typeof rawIp !== 'string') return null;
  let ip = rawIp.trim();
  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }
  const zoneIndex = ip.indexOf('%');
  if (zoneIndex >= 0) {
    ip = ip.slice(0, zoneIndex);
  }
  if (!net.isIPv6(ip)) return null;

  const doubleColonIndex = ip.indexOf('::');
  let headParts = [];
  let tailParts = [];
  if (doubleColonIndex >= 0) {
    const head = ip.slice(0, doubleColonIndex);
    const tail = ip.slice(doubleColonIndex + 2);
    headParts = head ? head.split(':') : [];
    tailParts = tail ? tail.split(':') : [];
  } else {
    headParts = ip.split(':');
  }

  const expandEmbeddedIpv4 = parts => {
    if (parts.length === 0) return parts;
    const last = parts[parts.length - 1];
    if (!last.includes('.')) return parts;
    const v4 = ipv4ToInt(last);
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    return [...parts.slice(0, -1), hi, lo];
  };

  if (doubleColonIndex >= 0) {
    const expandedTail = expandEmbeddedIpv4(tailParts);
    if (!expandedTail) return null;
    const missing = 8 - (headParts.length + expandedTail.length);
    if (missing < 0) return null;
    const groups = [...headParts, ...Array(missing).fill('0'), ...expandedTail];
    return groupsToBigInt(groups);
  }

  const expandedHead = expandEmbeddedIpv4(headParts);
  if (!expandedHead || expandedHead.length !== 8) return null;
  return groupsToBigInt(expandedHead);
}

function groupsToBigInt(groups) {
  let result = 0n;
  for (const group of groups) {
    const val = Number.parseInt(group || '0', 16);
    if (!Number.isInteger(val) || val < 0 || val > 0xffff) return null;
    result = (result << 16n) | BigInt(val);
  }
  return result;
}

const PRIVATE_IPV4_RANGES = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
].map(([addr, prefix]) => {
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return { base: (ipv4ToInt(addr) & mask) >>> 0, mask };
});

const PRIVATE_IPV6_RANGES = [
  ['::1', 128],
  ['::', 128],
  ['fc00::', 7],
  ['fe80::', 10],
].map(([addr, prefix]) => {
  const shift = BigInt(128 - prefix);
  const mask = ((1n << BigInt(prefix)) - 1n) << shift;
  return { base: ipv6ToBigInt(addr) & mask, mask };
});

const IPV4_MAPPED_PREFIX_BASE = ipv6ToBigInt('::ffff:0:0');
const IPV4_MAPPED_PREFIX_MASK = ((1n << 96n) - 1n) << 32n;

export function isLocalOrPrivateHost(rawHostname) {
  const host = normalizeHost(rawHostname);
  if (!host) return false;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'ip6-localhost' ||
    host === 'ip6-loopback'
  ) {
    return true;
  }

  const v4 = ipv4ToInt(host);
  if (v4 !== null) {
    return PRIVATE_IPV4_RANGES.some(({ base, mask }) => ((v4 & mask) >>> 0) === base);
  }

  const v6 = ipv6ToBigInt(host);
  if (v6 !== null) {
    if (PRIVATE_IPV6_RANGES.some(({ base, mask }) => (v6 & mask) === base)) {
      return true;
    }
    if ((v6 & IPV4_MAPPED_PREFIX_MASK) === IPV4_MAPPED_PREFIX_BASE) {
      const embeddedV4 = Number(v6 & 0xffffffffn) >>> 0;
      return PRIVATE_IPV4_RANGES.some(({ base, mask }) => ((embeddedV4 & mask) >>> 0) === base);
    }
  }

  return false;
}

function parseSingleRule(rawToken) {
  let token = rawToken.trim();
  if (!token) return null;

  if (/^https?:\/\//i.test(token)) {
    try {
      const parsed = new URL(token);
      const host = normalizeHost(parsed.hostname);
      if (!host) return null;
      const port = parsed.port ? Number(parsed.port) : null;
      const envToken = port ? `${formatHostForAuthority(host)}:${port}` : formatHostForAuthority(host);
      return { kind: 'host', host, port, envToken };
    } catch {
      return null;
    }
  }

  if (token === '*') {
    return { kind: 'wildcard-all', envToken: '*' };
  }

  const slashIdx = token.indexOf('/');
  if (slashIdx > 0) {
    const addrPart = token.slice(0, slashIdx).trim();
    const prefixStr = token.slice(slashIdx + 1).trim();
    const prefix = Number(prefixStr);
    const v4 = ipv4ToInt(addrPart);
    if (v4 !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
      const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
      return { kind: 'cidr4', base: (v4 & mask) >>> 0, mask, envToken: `${addrPart}/${prefix}` };
    }
    const v6 = ipv6ToBigInt(addrPart);
    if (v6 !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 128) {
      const shift = BigInt(128 - prefix);
      const mask = prefix === 0 ? 0n : (((1n << BigInt(prefix)) - 1n) << shift);
      return { kind: 'cidr6', base: v6 & mask, mask, envToken: `${normalizeHost(addrPart)}/${prefix}` };
    }
    return null;
  }

  let port = null;
  let hostPart = token;
  if (token.startsWith('[')) {
    const closeIdx = token.indexOf(']');
    if (closeIdx > 0) {
      const inner = token.slice(1, closeIdx);
      const rest = token.slice(closeIdx + 1);
      if (!rest) {
        hostPart = inner;
      } else if (rest.startsWith(':')) {
        const p = Number(rest.slice(1));
        if (Number.isInteger(p) && p >= 1 && p <= 65535) {
          hostPart = inner;
          port = p;
        } else {
          return null;
        }
      } else {
        return null;
      }
    }
  } else if (!net.isIPv6(token)) {
    const lastColon = token.lastIndexOf(':');
    if (lastColon > 0 && token.indexOf(':') === lastColon) {
      const maybePort = Number(token.slice(lastColon + 1));
      if (Number.isInteger(maybePort) && maybePort >= 1 && maybePort <= 65535) {
        hostPart = token.slice(0, lastColon);
        port = maybePort;
      } else {
        return null;
      }
    }
  }

  if (hostPart.startsWith('*.')) {
    const base = normalizeHost(hostPart.slice(2));
    if (!base) return null;
    const envToken = port ? `.${base}:${port}` : `.${base}`;
    return { kind: 'wildcard-sub', base, port, envToken };
  }

  if (hostPart.startsWith('.')) {
    const base = normalizeHost(hostPart.slice(1));
    if (!base) return null;
    const envToken = port ? `.${base}:${port}` : `.${base}`;
    return { kind: 'suffix', base, port, envToken };
  }

  const clean = normalizeHost(hostPart);
  if (!clean) return null;
  const envToken = port ? `${formatHostForAuthority(clean)}:${port}` : formatHostForAuthority(clean);
  return { kind: 'host', host: clean, port, envToken };
}

export function parseRuleList(raw) {
  const chunks = Array.isArray(raw)
    ? raw.filter(item => typeof item === 'string')
    : typeof raw === 'string'
      ? [raw]
      : [];
  const rules = [];
  for (const chunk of chunks) {
    for (const line of chunk.split(/\r?\n/)) {
      const withoutComment = line.replace(/#.*$/, '');
      const tokens = withoutComment.split(/[,，;；\s]+/).filter(Boolean);
      for (const token of tokens) {
        const rule = parseSingleRule(token);
        if (rule) rules.push(rule);
      }
    }
  }
  return rules;
}

export function matchesRuleList(rawHostname, port, rules) {
  if (!Array.isArray(rules) || rules.length === 0) return false;
  const host = normalizeHost(rawHostname);
  if (!host) return false;
  const numericPort = port ? Number(port) : null;
  const hostV4 = ipv4ToInt(host);
  const hostV6 = hostV4 === null ? ipv6ToBigInt(host) : null;

  for (const rule of rules) {
    if (rule.kind === 'wildcard-all') return true;
    if (rule.port != null && numericPort !== rule.port) continue;

    if (rule.kind === 'cidr4') {
      if (hostV4 !== null && ((hostV4 & rule.mask) >>> 0) === rule.base) return true;
      continue;
    }
    if (rule.kind === 'cidr6') {
      if (hostV6 !== null && (hostV6 & rule.mask) === rule.base) return true;
      continue;
    }
    if (rule.kind === 'wildcard-sub') {
      if (host.endsWith(`.${rule.base}`)) return true;
      continue;
    }
    if (rule.kind === 'suffix') {
      if (host === rule.base || host.endsWith(`.${rule.base}`)) return true;
      continue;
    }
    if (rule.kind === 'host') {
      if (host === rule.host || (!net.isIP(rule.host) && host.endsWith(`.${rule.host}`))) {
        return true;
      }
    }
  }
  return false;
}

function defaultPortForProtocol(protocol) {
  if (protocol === 'https:') return 443;
  if (protocol === 'http:') return 80;
  if (protocol === 'socks5:' || protocol === 'socks5h:') return 1080;
  return 0;
}

function safeDecodeURIComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseProxyEndpoint(rawUrl, authOverride = {}) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw proxyError('invalid-proxy', '代理地址格式无效，请填写以 http://、https:// 或 socks5:// 开头的完整地址。');
  }

  if (!SUPPORTED_PROTOCOLS.has(parsed.protocol)) {
    throw proxyError('invalid-proxy', '代理协议不受支持，仅支持 http://、https://、socks5:// 或 socks5h://。');
  }

  const hostname = normalizeHost(parsed.hostname);
  if (!hostname) {
    throw proxyError('invalid-proxy', '代理地址缺少主机名。');
  }

  const port = parsed.port ? Number(parsed.port) : defaultPortForProtocol(parsed.protocol);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw proxyError('invalid-proxy', '代理端口无效，必须在 1 到 65535 之间。');
  }

  const urlUser = parsed.username ? safeDecodeURIComponent(parsed.username) : '';
  const urlPass = parsed.password ? safeDecodeURIComponent(parsed.password) : '';
  const overrideUser = typeof authOverride.username === 'string' ? authOverride.username.trim() : '';
  const overridePass = typeof authOverride.password === 'string' ? authOverride.password : '';

  const username = overrideUser || urlUser;
  const password = overridePass || urlPass;

  if (/[\r\n]/.test(username) || /[\r\n]/.test(password)) {
    throw proxyError('invalid-proxy', '代理用户名或密码不能包含换行符。');
  }

  const hasAuth = Boolean(username || password);
  const kind = parsed.protocol === 'socks5:' || parsed.protocol === 'socks5h:' ? 'socks5' : 'http';
  const isTlsProxy = parsed.protocol === 'https:';
  const hostPort = formatAuthority(hostname, port);
  const origin = `${parsed.protocol}//${hostPort}`;
  const maskedUrl = `${parsed.protocol}//${hasAuth ? '***@' : ''}${hostPort}`;
  const envProtocol = parsed.protocol === 'socks5:' ? 'socks5h:' : parsed.protocol;
  const authPart = hasAuth
    ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@`
    : '';
  const envUrl = `${envProtocol}//${authPart}${hostPort}`;
  const authHeader =
    kind === 'http' && hasAuth
      ? `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`
      : '';

  return {
    protocol: parsed.protocol,
    kind,
    isTlsProxy,
    hostname,
    port,
    username,
    password,
    hasAuth,
    origin,
    maskedUrl,
    envUrl,
    authHeader,
  };
}

function normalizeTargetInput(targetInput) {
  if (!targetInput) return null;
  if (targetInput instanceof URL) {
    return {
      protocol: targetInput.protocol,
      hostname: normalizeHost(targetInput.hostname),
      port: targetInput.port ? Number(targetInput.port) : defaultPortForProtocol(targetInput.protocol),
    };
  }
  if (typeof targetInput === 'string') {
    try {
      const u = new URL(targetInput);
      return {
        protocol: u.protocol,
        hostname: normalizeHost(u.hostname),
        port: u.port ? Number(u.port) : defaultPortForProtocol(u.protocol),
      };
    } catch {
      return null;
    }
  }
  if (typeof targetInput === 'object') {
    const protocol = typeof targetInput.protocol === 'string' ? targetInput.protocol : 'http:';
    const hostname = normalizeHost(targetInput.hostname || targetInput.host || '');
    if (!hostname) return null;
    const port = targetInput.port ? Number(targetInput.port) : defaultPortForProtocol(protocol);
    return { protocol, hostname, port };
  }
  return null;
}

export function decideProxyRoute(targetInput, config) {
  if (!config?.enabled || !config?.proxy) {
    return { useProxy: false, reason: 'disabled' };
  }

  const target = normalizeTargetInput(targetInput);
  if (!target || (target.protocol !== 'http:' && target.protocol !== 'https:')) {
    return { useProxy: false, reason: 'unsupported-protocol' };
  }

  if (target.hostname === config.proxy.hostname && Number(target.port) === config.proxy.port) {
    return { useProxy: false, reason: 'proxy-self' };
  }

  if (config.bypassLocal !== false && isLocalOrPrivateHost(target.hostname)) {
    return { useProxy: false, reason: 'local' };
  }

  if (matchesRuleList(target.hostname, target.port, config.noProxyRules)) {
    return { useProxy: false, reason: 'no-proxy' };
  }

  if (config.mode === 'rules') {
    if (matchesRuleList(target.hostname, target.port, config.proxyDomainRules)) {
      return { useProxy: true, reason: 'rule-match' };
    }
    return { useProxy: false, reason: 'rule-miss' };
  }

  return { useProxy: true, reason: 'global' };
}

export function buildProxyEnvPatch(config) {
  if (!config?.enabled || !config?.proxy || config.syncEnv === false || config.mode !== 'global') {
    return null;
  }

  const noProxyEntries = [];
  const seen = new Set();
  const pushToken = token => {
    if (typeof token !== 'string' || !token) return;
    const key = token.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    noProxyEntries.push(token);
  };

  if (config.bypassLocal !== false) {
    for (const entry of LOCAL_NO_PROXY_ENTRIES) pushToken(entry);
  }
  pushToken(formatHostForAuthority(config.proxy.hostname));
  for (const rule of config.noProxyRules ?? []) {
    if (rule.envToken) pushToken(rule.envToken);
  }

  const noProxyValue = noProxyEntries.join(',');
  return {
    HTTP_PROXY: config.proxy.envUrl,
    http_proxy: config.proxy.envUrl,
    HTTPS_PROXY: config.proxy.envUrl,
    https_proxy: config.proxy.envUrl,
    ALL_PROXY: config.proxy.envUrl,
    all_proxy: config.proxy.envUrl,
    NO_PROXY: noProxyValue,
    no_proxy: noProxyValue,
  };
}

function defaultDialTcp({ host, port }) {
  return net.connect({ host, port });
}

function defaultDialTls({ host, port, servername }) {
  return tls.connect({
    host,
    port,
    ...(servername && !net.isIP(servername) ? { servername } : {}),
  });
}

function createSocketReader(socket) {
  let buffer = Buffer.alloc(0);
  let ended = false;
  let streamError = null;
  let waiter = null;

  const flush = () => {
    if (!waiter) return;
    const current = waiter;
    if (current.type === 'exact') {
      if (buffer.length >= current.n) {
        const result = buffer.subarray(0, current.n);
        buffer = buffer.subarray(current.n);
        waiter = null;
        current.resolve(result);
        return;
      }
    } else if (current.type === 'until') {
      const idx = buffer.indexOf(current.delimiter);
      if (idx >= 0) {
        const end = idx + current.delimiter.length;
        const result = buffer.subarray(0, end);
        buffer = buffer.subarray(end);
        waiter = null;
        current.resolve(result);
        return;
      }
      if (buffer.length > current.maxBytes) {
        waiter = null;
        current.reject(proxyError('proxy-protocol-error', '代理握手响应头过长。'));
        return;
      }
    }
    if (streamError) {
      waiter = null;
      current.reject(streamError);
    } else if (ended) {
      waiter = null;
      current.reject(proxyError('proxy-closed', '代理连接在握手完成前意外断开。'));
    }
  };

  const onData = chunk => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (buf.length === 0) return;
    buffer = buffer.length === 0 ? buf : Buffer.concat([buffer, buf]);
    flush();
  };

  const onEnd = () => {
    ended = true;
    flush();
  };

  const onError = err => {
    streamError = err;
    flush();
  };

  socket.on('data', onData);
  socket.once('end', onEnd);
  socket.once('close', onEnd);
  socket.on('error', onError);

  return {
    readExact(n) {
      if (buffer.length >= n) {
        const result = buffer.subarray(0, n);
        buffer = buffer.subarray(n);
        return Promise.resolve(result);
      }
      if (streamError) return Promise.reject(streamError);
      if (ended) return Promise.reject(proxyError('proxy-closed', '代理连接在握手完成前意外断开。'));
      return new Promise((resolve, reject) => {
        waiter = { type: 'exact', n, resolve, reject };
      });
    },
    readUntil(delimiter, maxBytes = MAX_CONNECT_HEADER_BYTES) {
      const idx = buffer.indexOf(delimiter);
      if (idx >= 0) {
        const end = idx + delimiter.length;
        const result = buffer.subarray(0, end);
        buffer = buffer.subarray(end);
        return Promise.resolve(result);
      }
      if (buffer.length > maxBytes) {
        return Promise.reject(proxyError('proxy-protocol-error', '代理握手响应头过长。'));
      }
      if (streamError) return Promise.reject(streamError);
      if (ended) return Promise.reject(proxyError('proxy-closed', '代理连接在握手完成前意外断开。'));
      return new Promise((resolve, reject) => {
        waiter = { type: 'until', delimiter, maxBytes, resolve, reject };
      });
    },
    abort(err) {
      if (waiter) {
        const current = waiter;
        waiter = null;
        current.reject(err);
      }
    },
    release() {
      socket.off('data', onData);
      socket.off('end', onEnd);
      socket.off('close', onEnd);
      socket.off('error', onError);
      if (buffer.length > 0) {
        const leftover = buffer;
        buffer = Buffer.alloc(0);
        if (typeof socket.unshift === 'function') {
          socket.unshift(leftover);
        }
      }
    },
  };
}

function waitSocketReady(socket, eventName) {
  return new Promise((resolve, reject) => {
    const onReady = () => {
      socket.off('error', onError);
      socket.off('close', onClose);
      resolve();
    };
    const onError = err => {
      socket.off(eventName, onReady);
      socket.off('close', onClose);
      reject(err);
    };
    const onClose = () => {
      socket.off(eventName, onReady);
      socket.off('error', onError);
      reject(proxyError('proxy-closed', '代理连接已关闭。'));
    };
    socket.once(eventName, onReady);
    socket.once('error', onError);
    socket.once('close', onClose);
  });
}

function withHandshakeLifecycle(socketPromiseOrFn, options = {}) {
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.round(options.timeoutMs)
      : DEFAULT_CONNECT_TIMEOUT_MS;
  const signal = options.signal;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(proxyError('aborted', '代理请求已取消。'));
      return;
    }

    let settled = false;
    let currentSocket = null;
    let currentReader = null;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    const fail = err => {
      if (settled) return;
      settled = true;
      cleanup();
      currentReader?.abort(err);
      currentReader?.release?.();
      try {
        currentSocket?.destroy();
      } catch {
        /* ignore */
      }
      reject(err);
    };

    const onAbort = () => fail(proxyError('aborted', '代理请求已取消。'));
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      fail(proxyError('timeout', '代理握手或连接超时，请检查代理地址与端口是否可达。'));
    }, timeoutMs);

    const registerSocket = sock => {
      currentSocket = sock;
      if (settled && sock) {
        try {
          sock.destroy();
        } catch {
          /* ignore */
        }
      }
    };

    const registerReader = reader => {
      currentReader = reader;
    };

    Promise.resolve(socketPromiseOrFn({ registerSocket, registerReader }))
      .then(result => {
        if (settled) {
          try {
            result?.destroy?.();
          } catch {
            /* ignore */
          }
          return;
        }
        settled = true;
        cleanup();
        resolve(result);
      })
      .catch(fail);
  });
}

export function openHttpConnectTunnel(proxy, target, options = {}) {
  const dialTcp = options.dialTcp ?? defaultDialTcp;
  const dialTls = options.dialTls ?? defaultDialTls;

  const targetHost = normalizeHost(target.hostname);
  const targetPort = Number(target.port) || defaultPortForProtocol(target.protocol || 'https:');
  if (!targetHost || /[\r\n]/.test(targetHost) || !Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
    return Promise.reject(proxyError('invalid-target', '目标主机或端口无效。'));
  }

  return withHandshakeLifecycle(async ({ registerSocket, registerReader }) => {
    const socket = proxy.isTlsProxy
      ? dialTls({ host: proxy.hostname, port: proxy.port, servername: proxy.hostname })
      : dialTcp({ host: proxy.hostname, port: proxy.port });
    registerSocket(socket);

    const readyEvent = proxy.isTlsProxy ? 'secureConnect' : 'connect';
    if (socket.connecting === true) {
      await waitSocketReady(socket, readyEvent);
    }

    const reader = createSocketReader(socket);
    registerReader(reader);

    const authority = formatAuthority(targetHost, targetPort);
    const lines = [
      `CONNECT ${authority} HTTP/1.1`,
      `Host: ${authority}`,
      'Proxy-Connection: keep-alive',
    ];
    if (proxy.authHeader) {
      lines.push(`Proxy-Authorization: ${proxy.authHeader}`);
    }
    lines.push('', '');
    socket.write(lines.join('\r\n'));

    const headerBuf = await reader.readUntil(Buffer.from('\r\n\r\n'), MAX_CONNECT_HEADER_BYTES);
    const headerText = headerBuf.toString('latin1');
    const statusLine = headerText.split('\r\n')[0] || '';
    const match = /^HTTP\/\d+\.\d+\s+(\d{3})(?:\s+(.*))?$/i.exec(statusLine);
    if (!match) {
      throw proxyError('proxy-protocol-error', 'HTTP 代理返回了无效的 CONNECT 响应。');
    }

    const statusCode = Number(match[1]);
    if (statusCode === 407) {
      throw proxyError('proxy-auth-failed', '代理认证失败，请检查代理用户名或密码（HTTP 407）。');
    }
    if (statusCode < 200 || statusCode >= 300) {
      throw proxyError('proxy-connect-failed', `HTTP 代理建立隧道失败（HTTP ${statusCode}）。`);
    }

    reader.release();
    return socket;
  }, options);
}

function encodeSocks5Address(hostname) {
  const host = normalizeHost(hostname);
  const v4 = ipv4ToInt(host);
  if (v4 !== null) {
    const addr = Buffer.alloc(4);
    addr.writeUInt32BE(v4, 0);
    return { atyp: 0x01, addr };
  }
  const v6 = ipv6ToBigInt(host);
  if (v6 !== null) {
    const addr = Buffer.alloc(16);
    let value = v6;
    for (let i = 15; i >= 0; i--) {
      addr[i] = Number(value & 0xffn);
      value >>= 8n;
    }
    return { atyp: 0x04, addr };
  }
  const domainBuf = Buffer.from(host, 'utf8');
  if (domainBuf.length === 0 || domainBuf.length > 255) {
    throw proxyError('invalid-target', '目标域名长度无效，无法通过 SOCKS5 连接。');
  }
  return {
    atyp: 0x03,
    addr: Buffer.concat([Buffer.from([domainBuf.length]), domainBuf]),
  };
}

export function openSocks5Tunnel(proxy, target, options = {}) {
  const dialTcp = options.dialTcp ?? defaultDialTcp;

  const targetHost = normalizeHost(target.hostname);
  const targetPort = Number(target.port) || defaultPortForProtocol(target.protocol || 'https:');
  if (!targetHost || !Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
    return Promise.reject(proxyError('invalid-target', '目标主机或端口无效。'));
  }

  return withHandshakeLifecycle(async ({ registerSocket, registerReader }) => {
    const socket = dialTcp({ host: proxy.hostname, port: proxy.port });
    registerSocket(socket);

    if (socket.connecting === true) {
      await waitSocketReady(socket, 'connect');
    }

    const reader = createSocketReader(socket);
    registerReader(reader);

    const methods = proxy.hasAuth ? [0x00, 0x02] : [0x00];
    socket.write(Buffer.from([0x05, methods.length, ...methods]));

    const methodReply = await reader.readExact(2);
    if (methodReply[0] !== 0x05) {
      throw proxyError('proxy-protocol-error', '代理服务器未返回有效的 SOCKS5 协议版本。');
    }
    const chosenMethod = methodReply[1];
    if (chosenMethod === 0xff) {
      throw proxyError('proxy-auth-failed', 'SOCKS5 代理拒绝了所有认证方式。');
    }
    if (chosenMethod === 0x02) {
      if (!proxy.hasAuth) {
        throw proxyError('proxy-auth-failed', 'SOCKS5 代理要求用户名和密码认证。');
      }
      const userBuf = Buffer.from(proxy.username || '', 'utf8');
      const passBuf = Buffer.from(proxy.password || '', 'utf8');
      if (userBuf.length > 255 || passBuf.length > 255) {
        throw proxyError('invalid-proxy', 'SOCKS5 用户名或密码超过 255 字节上限。');
      }
      socket.write(Buffer.concat([
        Buffer.from([0x01, userBuf.length]),
        userBuf,
        Buffer.from([passBuf.length]),
        passBuf,
      ]));
      const authReply = await reader.readExact(2);
      if (authReply[1] !== 0x00) {
        throw proxyError('proxy-auth-failed', 'SOCKS5 代理用户名或密码认证失败。');
      }
    } else if (chosenMethod !== 0x00) {
      throw proxyError('proxy-protocol-error', `SOCKS5 代理选择了不支持的认证方式（0x${chosenMethod.toString(16)}）。`);
    }

    const { atyp, addr } = encodeSocks5Address(targetHost);
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, atyp]), addr, portBuf]));

    const head = await reader.readExact(4);
    if (head[0] !== 0x05) {
      throw proxyError('proxy-protocol-error', 'SOCKS5 代理返回了无效的响应头。');
    }
    const rep = head[1];
    if (rep !== 0x00) {
      throw proxyError(
        'proxy-connect-failed',
        SOCKS5_ERROR_MESSAGES[rep] || `SOCKS5 代理连接失败（错误码 0x${rep.toString(16)}）。`,
      );
    }

    const replyAtyp = head[3];
    if (replyAtyp === 0x01) {
      await reader.readExact(6);
    } else if (replyAtyp === 0x04) {
      await reader.readExact(18);
    } else if (replyAtyp === 0x03) {
      const lenBuf = await reader.readExact(1);
      await reader.readExact(lenBuf[0] + 2);
    } else {
      throw proxyError('proxy-protocol-error', 'SOCKS5 代理返回了未知的绑定地址类型。');
    }

    reader.release();
    return socket;
  }, options);
}

export async function openProxyTunnel(proxy, target, options = {}) {
  const tunnelSocket =
    proxy.kind === 'socks5'
      ? await openSocks5Tunnel(proxy, target, options)
      : await openHttpConnectTunnel(proxy, target, options);

  const protocol = target.protocol || 'https:';
  if (protocol !== 'https:') {
    return tunnelSocket;
  }

  const tlsConnect = options.tlsConnect ?? tls.connect;
  const servername = normalizeHost(target.servername || target.hostname);
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.round(options.timeoutMs)
      : DEFAULT_CONNECT_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    let settled = false;
    const tlsSocket = tlsConnect({
      ...(options.tlsOptions || {}),
      socket: tunnelSocket,
      ...(servername && !net.isIP(servername) ? { servername } : {}),
      ALPNProtocols: ['http/1.1'],
    });

    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      tlsSocket.off('secureConnect', onSecure);
      tlsSocket.off('error', onError);
      tlsSocket.off('close', onClose);
    };

    const fail = err => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        tlsSocket.destroy();
      } catch {
        /* ignore */
      }
      try {
        tunnelSocket.destroy();
      } catch {
        /* ignore */
      }
      reject(err);
    };

    const onSecure = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(tlsSocket);
    };
    const onError = err => fail(err);
    const onClose = () => fail(proxyError('proxy-closed', 'TLS 握手期间连接被关闭。'));
    const onAbort = () => fail(proxyError('aborted', '代理请求已取消。'));

    if (options.signal?.aborted) {
      onAbort();
      return;
    }

    const timer = setTimeout(() => {
      fail(proxyError('timeout', '通过代理建立 TLS 连接超时。'));
    }, timeoutMs);

    options.signal?.addEventListener('abort', onAbort, { once: true });
    tlsSocket.once('secureConnect', onSecure);
    tlsSocket.once('error', onError);
    tlsSocket.once('close', onClose);
  });
}

export function createDirectProxyDialer(options = {}) {
  const dialTcp = options.dialTcp ?? defaultDialTcp;
  const dialTls = options.dialTls ?? defaultDialTls;

  return proxy =>
    withHandshakeLifecycle(async ({ registerSocket }) => {
      const socket = proxy.isTlsProxy
        ? dialTls({ host: proxy.hostname, port: proxy.port, servername: proxy.hostname })
        : dialTcp({ host: proxy.hostname, port: proxy.port });
      registerSocket(socket);
      const readyEvent = proxy.isTlsProxy ? 'secureConnect' : 'connect';
      if (socket.connecting === true) {
        await waitSocketReady(socket, readyEvent);
      }
      return socket;
    }, options);
}

export async function probeProxyConnectivity(config, rawTargetUrl, options = {}) {
  const targetStr =
    typeof rawTargetUrl === 'string' && rawTargetUrl.trim() ? rawTargetUrl.trim() : DEFAULT_TEST_URL;
  let targetUrl;
  try {
    targetUrl = new URL(targetStr);
  } catch {
    return {
      ok: false,
      code: 'invalid-request',
      error: '测试目标地址格式无效，请填写 http:// 或 https:// 开头的有效网址。',
    };
  }

  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    return {
      ok: false,
      code: 'invalid-request',
      error: '测试目标地址仅支持 http:// 或 https:// 协议。',
    };
  }

  if (config?.configError) {
    return { ok: false, code: 'invalid-config', error: config.configError };
  }
  if (!config?.proxy) {
    return { ok: false, code: 'not-configured', error: '请先填写有效的代理地址。' };
  }

  const proxy = config.proxy;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.round(options.timeoutMs)
      : config.connectTimeoutMs || DEFAULT_CONNECT_TIMEOUT_MS;
  const tunnelFn = options.tunnelFn ?? openProxyTunnel;
  const dialProxyDirect = options.dialProxyDirect ?? createDirectProxyDialer({ timeoutMs, signal: options.signal });
  const httpMod = options.httpMod ?? http;
  const httpsMod = options.httpsMod ?? https;

  const route = decideProxyRoute(targetUrl, config);
  const startedAt = Date.now();

  try {
    let socket;
    let requestOptions;
    let requester;

    if (targetUrl.protocol === 'https:' || proxy.kind === 'socks5') {
      socket = await tunnelFn(
        proxy,
        {
          protocol: targetUrl.protocol,
          hostname: normalizeHost(targetUrl.hostname),
          port: targetUrl.port ? Number(targetUrl.port) : defaultPortForProtocol(targetUrl.protocol),
          servername: normalizeHost(targetUrl.hostname),
        },
        { timeoutMs, signal: options.signal },
      );
      requester = targetUrl.protocol === 'https:' ? httpsMod : httpMod;
      requestOptions = {
        hostname: normalizeHost(targetUrl.hostname),
        port: targetUrl.port ? Number(targetUrl.port) : defaultPortForProtocol(targetUrl.protocol),
        path: `${targetUrl.pathname || '/'}${targetUrl.search || ''}`,
        method: 'GET',
        agent: false,
        createConnection: () => socket,
        headers: {
          Host: targetUrl.host,
          'User-Agent': 'startpage-ext-proxy/1.0',
          Accept: '*/*',
          Connection: 'close',
        },
      };
    } else {
      socket = await dialProxyDirect(proxy);
      requester = httpMod;
      requestOptions = {
        hostname: proxy.hostname,
        port: proxy.port,
        path: targetUrl.href,
        method: 'GET',
        agent: false,
        createConnection: () => socket,
        headers: {
          Host: targetUrl.host,
          'User-Agent': 'startpage-ext-proxy/1.0',
          Accept: '*/*',
          Connection: 'close',
          ...(proxy.authHeader ? { 'Proxy-Authorization': proxy.authHeader } : {}),
        },
      };
    }

    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const done = (err, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(reqTimer);
        options.signal?.removeEventListener('abort', onAbort);
        if (err) reject(err);
        else resolve(value);
      };

      const req = requester.request(requestOptions, res => {
        const status = res.statusCode ?? 0;
        const statusText = res.statusMessage || '';
        res.destroy();
        done(null, { status, statusText });
      });

      const onAbort = () => {
        req.destroy(proxyError('aborted', '测试已取消。'));
      };
      const reqTimer = setTimeout(() => {
        req.destroy(proxyError('timeout', '通过代理请求目标地址超时。'));
      }, timeoutMs);

      options.signal?.addEventListener('abort', onAbort, { once: true });
      req.on('error', err => done(err));
      req.end();
    });

    return {
      ok: true,
      status: result.status,
      statusText: result.statusText,
      latencyMs: Math.max(1, Date.now() - startedAt),
      targetUrl: targetUrl.href,
      proxy: proxy.maskedUrl,
      wouldBypassInNormalTraffic: !route.useProxy,
      routeReason: route.reason,
    };
  } catch (error) {
    const code =
      error?.code && ['invalid-proxy', 'proxy-auth-failed', 'timeout', 'aborted'].includes(error.code)
        ? error.code
        : 'probe-failed';
    const message = error instanceof Error && error.message ? error.message : '代理连通性测试失败。';
    return {
      ok: false,
      code,
      latencyMs: Math.max(1, Date.now() - startedAt),
      targetUrl: targetUrl.href,
      proxy: proxy.maskedUrl,
      wouldBypassInNormalTraffic: !route.useProxy,
      routeReason: route.reason,
      error: message,
    };
  }
}
