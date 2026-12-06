import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import {
  DEFAULT_CONNECT_TIMEOUT_MS,
  PROXY_ENV_KEYS,
  buildProxyEnvPatch,
  createDirectProxyDialer,
  decideProxyRoute,
  formatAuthority,
  normalizeHost,
  openProxyTunnel,
} from './core.mjs';

const UNDICI_GLOBAL_DISPATCHER_V2 = Symbol.for('undici.globalDispatcher.2');
const UNDICI_GLOBAL_DISPATCHER_V1 = Symbol.for('undici.globalDispatcher.1');

function mergeProxyHeaders(rawHeaders, targetHost, proxyAuthHeader) {
  if (Array.isArray(rawHeaders)) {
    const filtered = [];
    let hasHost = false;
    for (let i = 0; i < rawHeaders.length; i += 2) {
      const key = rawHeaders[i];
      const val = rawHeaders[i + 1];
      if (typeof key !== 'string') continue;
      const lower = key.toLowerCase();
      if (lower === 'proxy-authorization') continue;
      if (lower === 'host') hasHost = true;
      filtered.push(key, val);
    }
    if (!hasHost) {
      filtered.unshift('host', targetHost);
    }
    if (proxyAuthHeader) {
      filtered.push('proxy-authorization', proxyAuthHeader);
    }
    return filtered;
  }

  const next = {};
  let hasHost = false;
  if (rawHeaders && typeof rawHeaders === 'object') {
    for (const [k, v] of Object.entries(rawHeaders)) {
      const lower = k.toLowerCase();
      if (lower === 'proxy-authorization') continue;
      if (lower === 'host') hasHost = true;
      next[k] = v;
    }
  }
  if (!hasHost) {
    next.host = targetHost;
  }
  if (proxyAuthHeader) {
    next['proxy-authorization'] = proxyAuthHeader;
  }
  return next;
}

function extractHostname(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx > 0) {
      return normalizeHost(trimmed.slice(1, closeIdx));
    }
  }
  const firstColon = trimmed.indexOf(':');
  const lastColon = trimmed.lastIndexOf(':');
  if (firstColon > 0 && firstColon === lastColon) {
    const maybePort = trimmed.slice(lastColon + 1);
    if (/^\d+$/.test(maybePort)) {
      return normalizeHost(trimmed.slice(0, lastColon));
    }
  }
  return normalizeHost(trimmed);
}

function buildTargetFromHttpAgentOptions(protocol, req, options) {
  const hostHeader = typeof req.getHeader === 'function' ? req.getHeader('host') : undefined;
  const rawHost = options?.hostname || options?.host || (typeof hostHeader === 'string' ? hostHeader : '');
  const hostname = extractHostname(rawHost);
  if (!hostname) return null;
  const port = options?.port ? Number(options.port) : protocol === 'https:' ? 443 : 80;
  return { protocol, hostname, port };
}

function normalizeHttpAgentTargetUrl(req, options) {
  const hostHeader = typeof req.getHeader === 'function' ? req.getHeader('host') : '';
  const rawHost = options?.hostname || options?.host || '';
  const hostname = extractHostname(rawHost);
  const defaultPort = 80;
  const port = options?.port ? Number(options.port) : defaultPort;
  const authority =
    typeof hostHeader === 'string' && hostHeader.trim()
      ? hostHeader.trim()
      : port && port !== defaultPort
        ? formatAuthority(hostname, port)
        : hostname.includes(':')
          ? `[${hostname}]`
          : hostname;
  return { authority, hostname, port };
}

export function createGlobalProxyController(dependencies = {}) {
  const globalObj = dependencies.globalObj ?? globalThis;
  const httpMod = dependencies.httpMod ?? http;
  const httpsMod = dependencies.httpsMod ?? https;
  const envObj = dependencies.envObj ?? process.env;
  const tunnelFn = dependencies.tunnelFn ?? openProxyTunnel;
  const dialTcp = dependencies.dialTcp ?? (opts => net.connect(opts));
  const dialTls = dependencies.dialTls ?? (opts => tls.connect(opts));

  let originals = null;
  let activeState = {
    active: false,
    config: null,
    layers: { fetch: false, httpAgent: false, httpsAgent: false, env: false },
  };
  let installedAgents = [];
  let installedTunnelDispatchers = [];

  function captureOriginals() {
    if (originals) return;
    const envSnapshot = new Map();
    for (const key of PROXY_ENV_KEYS) {
      envSnapshot.set(key, {
        existed: Object.hasOwn(envObj, key) && envObj[key] !== undefined,
        value: envObj[key],
      });
    }
    originals = {
      hasV2: Object.hasOwn(globalObj, UNDICI_GLOBAL_DISPATCHER_V2),
      v2: globalObj[UNDICI_GLOBAL_DISPATCHER_V2],
      hasV1: Object.hasOwn(globalObj, UNDICI_GLOBAL_DISPATCHER_V1),
      v1: globalObj[UNDICI_GLOBAL_DISPATCHER_V1],
      httpAgent: httpMod.globalAgent,
      httpsAgent: httpsMod.globalAgent,
      env: envSnapshot,
    };
  }

  async function ensureUndiciDispatcherInitialized() {
    if (globalObj[UNDICI_GLOBAL_DISPATCHER_V2] || globalObj[UNDICI_GLOBAL_DISPATCHER_V1]) {
      return;
    }
    if (typeof globalObj.fetch === 'function') {
      try {
        await globalObj.fetch('http://127.0.0.1/', { signal: AbortSignal.abort() });
      } catch {
        // Triggering lazy globalDispatcher init intentionally with an aborted signal.
      }
    }
  }

  function destroyInstalledHandles() {
    for (const agent of installedAgents) {
      try {
        agent.destroy();
      } catch {
        /* ignore */
      }
    }
    installedAgents = [];
    const dispatchers = installedTunnelDispatchers.slice();
    installedTunnelDispatchers = [];
    for (const dispatcher of dispatchers) {
      if (typeof dispatcher.destroy === 'function') {
        void Promise.resolve(dispatcher.destroy()).catch(() => {});
      } else if (typeof dispatcher.close === 'function') {
        void Promise.resolve(dispatcher.close()).catch(() => {});
      }
    }
  }

  function applyEnvPatch(patch) {
    if (!originals) return false;
    if (!patch) {
      for (const [key, entry] of originals.env.entries()) {
        if (entry.existed) envObj[key] = entry.value;
        else delete envObj[key];
      }
      return false;
    }
    for (const key of PROXY_ENV_KEYS) {
      if (Object.hasOwn(patch, key)) {
        envObj[key] = patch[key];
      }
    }
    return true;
  }

  function createUndiciProxyWrapper(baseDispatcher, config) {
    if (!baseDispatcher || typeof baseDispatcher.dispatch !== 'function') {
      return null;
    }

    const AgentCtor = baseDispatcher.constructor;
    const timeoutMs = config.connectTimeoutMs || DEFAULT_CONNECT_TIMEOUT_MS;
    const proxy = config.proxy;

    let tunnelDispatcher = null;
    if (typeof AgentCtor === 'function') {
      try {
        tunnelDispatcher = new AgentCtor({
          connect(opts, cb) {
            const protocol = typeof opts?.protocol === 'string' ? opts.protocol : 'https:';
            const hostname = extractHostname(opts?.hostname || opts?.host || '');
            const port = opts?.port
              ? Number(opts.port)
              : protocol === 'https:'
                ? 443
                : 80;
            const servername = extractHostname(opts?.servername || hostname);
            tunnelFn(
              proxy,
              { protocol, hostname, port, servername },
              { timeoutMs, dialTcp, dialTls },
            )
              .then(sock => cb(null, sock))
              .catch(err => cb(err));
          },
        });
        installedTunnelDispatchers.push(tunnelDispatcher);
      } catch {
        tunnelDispatcher = null;
      }
    }

    const wrapper = Object.create(baseDispatcher);
    wrapper.dispatch = function proxiedDispatch(opts, handler) {
      let targetUrl = null;
      try {
        targetUrl = new URL(opts?.path || '/', opts?.origin);
      } catch {
        return baseDispatcher.dispatch(opts, handler);
      }

      const route = decideProxyRoute(targetUrl, config);
      if (!route.useProxy) {
        return baseDispatcher.dispatch(opts, handler);
      }

      if (targetUrl.protocol === 'http:' && proxy.kind === 'http') {
        const nextOpts = {
          ...opts,
          origin: proxy.origin,
          path: targetUrl.href,
          headers: mergeProxyHeaders(opts?.headers, targetUrl.host, proxy.authHeader),
        };
        return baseDispatcher.dispatch(nextOpts, handler);
      }

      if (tunnelDispatcher) {
        return tunnelDispatcher.dispatch(opts, handler);
      }

      return baseDispatcher.dispatch(opts, handler);
    };

    return wrapper;
  }

  function installUndiciProxy(config) {
    if (!originals) return false;

    const hasValidV2 = Boolean(
      originals.hasV2 && originals.v2 && typeof originals.v2.dispatch === 'function',
    );
    const hasValidV1 = Boolean(
      originals.hasV1 && originals.v1 && typeof originals.v1.dispatch === 'function',
    );
    if (!hasValidV2 && !hasValidV1) {
      return false;
    }

    if (hasValidV2 && hasValidV1 && originals.v1 === originals.v2) {
      const wrapper = createUndiciProxyWrapper(originals.v2, config);
      if (!wrapper) return false;
      globalObj[UNDICI_GLOBAL_DISPATCHER_V2] = wrapper;
      globalObj[UNDICI_GLOBAL_DISPATCHER_V1] = wrapper;
      return true;
    }

    let installed = false;
    let wrapperV2 = null;
    if (hasValidV2) {
      wrapperV2 = createUndiciProxyWrapper(originals.v2, config);
      if (wrapperV2) {
        globalObj[UNDICI_GLOBAL_DISPATCHER_V2] = wrapperV2;
        installed = true;
      }
    }

    if (hasValidV1) {
      let wrapperV1 = null;
      if (
        wrapperV2 &&
        typeof originals.v1.constructor === 'function' &&
        originals.v1.constructor.name === 'Dispatcher1Wrapper'
      ) {
        try {
          wrapperV1 = new originals.v1.constructor(wrapperV2);
        } catch {
          wrapperV1 = null;
        }
      }
      if (!wrapperV1) {
        wrapperV1 = createUndiciProxyWrapper(originals.v1, config);
      }
      if (wrapperV1) {
        globalObj[UNDICI_GLOBAL_DISPATCHER_V1] = wrapperV1;
        installed = true;
      }
    }

    return installed;
  }

  function installNodeHttpAgents(config) {
    if (!originals) return { httpAgent: false, httpsAgent: false };
    const proxy = config.proxy;
    const timeoutMs = config.connectTimeoutMs || DEFAULT_CONNECT_TIMEOUT_MS;
    const directDial = createDirectProxyDialer({ timeoutMs, dialTcp, dialTls });
    const BaseHttpsAgent = originals.httpsAgent.constructor;
    const BaseHttpAgent = originals.httpAgent.constructor;

    // Keep native Agent constructor intact so Node's `agent: false` (`new globalAgent.constructor()`)
    // creates an unproxied native Agent instead of inheriting proxy overrides.
    const nextHttpsAgent = new BaseHttpsAgent({ keepAlive: false });
    nextHttpsAgent.addRequest = function addRequest(req, options) {
      if (req.method === 'CONNECT') {
        return originals.httpsAgent.addRequest(req, options);
      }
      const target = buildTargetFromHttpAgentOptions('https:', req, options);
      if (!target || !decideProxyRoute(target, config).useProxy) {
        return originals.httpsAgent.addRequest(req, options);
      }
      return BaseHttpsAgent.prototype.addRequest.call(this, req, options);
    };
    nextHttpsAgent.createConnection = function createConnection(options, callback) {
      const hostname = extractHostname(options?.hostname || options?.host || '');
      const port = options?.port ? Number(options.port) : 443;
      const servername = extractHostname(options?.servername || hostname);
      const tlsOptions = {};
      if (options && 'rejectUnauthorized' in options) {
        tlsOptions.rejectUnauthorized = options.rejectUnauthorized;
      }
      if (options && options.ca) tlsOptions.ca = options.ca;

      tunnelFn(
        proxy,
        { protocol: 'https:', hostname, port, servername },
        { timeoutMs, dialTcp, dialTls, tlsOptions },
      )
        .then(sock => callback(null, sock))
        .catch(err => callback(err));
    };

    const nextHttpAgent = new BaseHttpAgent({ keepAlive: false });
    nextHttpAgent.addRequest = function addRequest(req, options) {
      if (req.method === 'CONNECT') {
        return originals.httpAgent.addRequest(req, options);
      }
      const target = buildTargetFromHttpAgentOptions('http:', req, options);
      if (!target || !decideProxyRoute(target, config).useProxy) {
        return originals.httpAgent.addRequest(req, options);
      }
      if (proxy.kind === 'http') {
        const { authority } = normalizeHttpAgentTargetUrl(req, options);
        if (!req._header && !req.headersSent && typeof req.path === 'string' && !/^https?:\/\//i.test(req.path)) {
          req.path = `http://${authority}${req.path}`;
          if (!req.getHeader('host')) {
            req.setHeader('host', authority);
          }
          if (proxy.authHeader && !req.getHeader('proxy-authorization')) {
            req.setHeader('proxy-authorization', proxy.authHeader);
          }
        }
      }
      return BaseHttpAgent.prototype.addRequest.call(this, req, options);
    };
    nextHttpAgent.createConnection = function createConnection(options, callback) {
      const hostname = extractHostname(options?.hostname || options?.host || '');
      const port = options?.port ? Number(options.port) : 80;
      if (proxy.kind === 'socks5') {
        tunnelFn(
          proxy,
          { protocol: 'http:', hostname, port },
          { timeoutMs, dialTcp, dialTls },
        )
          .then(sock => callback(null, sock))
          .catch(err => callback(err));
        return;
      }
      directDial(proxy)
        .then(sock => callback(null, sock))
        .catch(err => callback(err));
    };

    installedAgents.push(nextHttpsAgent, nextHttpAgent);
    httpsMod.globalAgent = nextHttpsAgent;
    httpMod.globalAgent = nextHttpAgent;
    return { httpAgent: true, httpsAgent: true };
  }

  async function apply(config) {
    if (!config?.enabled || !config?.proxy || config.configError) {
      restore();
      return getStatus();
    }

    await ensureUndiciDispatcherInitialized();
    captureOriginals();
    destroyInstalledHandles();

    const fetchInstalled = installUndiciProxy(config);
    const { httpAgent, httpsAgent } = installNodeHttpAgents(config);
    const envInstalled = applyEnvPatch(buildProxyEnvPatch(config));

    activeState = {
      active: true,
      config,
      layers: {
        fetch: fetchInstalled,
        httpAgent,
        httpsAgent,
        env: envInstalled,
      },
    };
    return getStatus();
  }

  function restore() {
    destroyInstalledHandles();
    if (originals) {
      if (originals.hasV2) globalObj[UNDICI_GLOBAL_DISPATCHER_V2] = originals.v2;
      else if (Object.hasOwn(globalObj, UNDICI_GLOBAL_DISPATCHER_V2)) delete globalObj[UNDICI_GLOBAL_DISPATCHER_V2];

      if (originals.hasV1) globalObj[UNDICI_GLOBAL_DISPATCHER_V1] = originals.v1;
      else if (Object.hasOwn(globalObj, UNDICI_GLOBAL_DISPATCHER_V1)) delete globalObj[UNDICI_GLOBAL_DISPATCHER_V1];

      httpMod.globalAgent = originals.httpAgent;
      httpsMod.globalAgent = originals.httpsAgent;
      applyEnvPatch(null);
    }

    activeState = {
      active: false,
      config: null,
      layers: { fetch: false, httpAgent: false, httpsAgent: false, env: false },
    };
    return getStatus();
  }

  function getStatus() {
    return {
      active: activeState.active,
      layers: { ...activeState.layers },
    };
  }

  return {
    apply,
    restore,
    getStatus,
  };
}
