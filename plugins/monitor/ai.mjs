import { channel } from 'node:diagnostics_channel';

export const MONITOR_AI_PROVIDERS_CHANNEL = 'startpage.ext-monitor.ai-providers.v1';

export const DEFAULT_AI_SYNC_INTERVAL_MINUTES = 10;
export const DEFAULT_AI_BALANCE_REMIND_THRESHOLDS = Object.freeze([10, 5, 1]);
export const DEFAULT_AI_QUOTA_REMIND_PERCENTS = Object.freeze([80, 90, 95]);
export const AI_QUOTA_WINDOW_ORDER = Object.freeze(['rolling', 'weekly', 'monthly']);
export const AI_QUOTA_WINDOW_LABELS = Object.freeze({
  rolling: '5小时',
  weekly: '周',
  monthly: '月',
});
export const DEFAULT_AI_QUOTA_ALERT_WINDOWS = Object.freeze(['weekly', 'monthly']);

const MAX_RESPONSE_BODY_BYTES = 262_144;
const MAX_API_KEY_LENGTH = 512;
const MAX_CUSTOM_QUOTA_WINDOWS = 6;
const PROVIDER_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const WINDOW_KEY_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const PLUGIN_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export const AI_PROVIDERS = Object.freeze({
  deepseek: Object.freeze({
    id: 'deepseek',
    label: 'DeepSeek',
    mode: 'balance',
    modeTag: '按量余额',
    builtin: true,
    defaultName: 'DeepSeek API',
    endpoint: 'https://api.deepseek.com/user/balance',
    fallbackEndpoints: Object.freeze([]),
    consoleUrl: 'https://platform.deepseek.com/top_up',
    keyPlaceholder: 'sk-…',
    description: '按量余额监控（总余额、充值余额、赠金余额与可用状态）',
  }),
  'opencode-go': Object.freeze({
    id: 'opencode-go',
    label: 'OpenCode Go',
    mode: 'quota',
    modeTag: '多窗口配额',
    builtin: true,
    defaultName: 'OpenCode Go',
    endpoint: 'https://opencode.ai/zen/go/v1/usage',
    fallbackEndpoints: Object.freeze(['https://opencode.ai/inference/go/v1/usage']),
    consoleUrl: 'https://opencode.ai/zen',
    keyPlaceholder: 'oc_sk_…',
    description: '多窗口配额监控（5小时 / 周 / 月使用率与重置倒计时）',
  }),
});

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

function sanitizeErrorText(rawError, apiKey, fallback) {
  let msg = typeof rawError === 'string' && rawError.trim() ? rawError.trim() : fallback;
  if (apiKey && msg.includes(apiKey)) {
    msg = msg.split(apiKey).join('••••');
  }
  return msg.slice(0, 300);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toFiniteNumber(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function roundMoney(value) {
  return Math.round(value * 10_000) / 10_000;
}

function normalizeExternalAiAdapter(raw) {
  if (!isObject(raw)) return null;
  if (raw.signal?.aborted) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id || !PROVIDER_ID_RE.test(id) || Object.hasOwn(AI_PROVIDERS, id)) return null;
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 40) : '';
  if (!label) return null;
  const mode = raw.mode === 'balance' || raw.mode === 'quota' ? raw.mode : '';
  if (!mode) return null;
  if (typeof raw.fetch !== 'function') return null;

  const defaultName =
    typeof raw.defaultName === 'string' && raw.defaultName.trim()
      ? raw.defaultName.trim().slice(0, 60)
      : label;
  const consoleUrl = safeHttpUrlLocal(raw.consoleUrl);
  const keyPlaceholder =
    typeof raw.keyPlaceholder === 'string' && raw.keyPlaceholder.trim()
      ? raw.keyPlaceholder.trim().slice(0, 40)
      : 'API Key…';
  const modeTag =
    typeof raw.modeTag === 'string' && raw.modeTag.trim()
      ? raw.modeTag.trim().slice(0, 24)
      : mode === 'quota'
        ? '配额监控'
        : '按量余额';
  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 200)
      : '';
  const sourcePluginId =
    typeof raw.sourcePluginId === 'string' && PLUGIN_ID_RE.test(raw.sourcePluginId.trim())
      ? raw.sourcePluginId.trim()
      : '';

  return Object.freeze({
    id,
    label,
    mode,
    modeTag,
    builtin: false,
    defaultName,
    consoleUrl,
    keyPlaceholder,
    description,
    ...(sourcePluginId ? { sourcePluginId } : {}),
    fetch: raw.fetch,
  });
}

/** Queries active external AI provider adapters registered over diagnostics_channel. */
export function queryExternalAiProviders() {
  const ch = channel(MONITOR_AI_PROVIDERS_CHANNEL);
  const map = new Map();
  if (!ch.hasSubscribers) return map;
  try {
    ch.publish({
      version: 1,
      provide(rawAdapter) {
        try {
          const spec = normalizeExternalAiAdapter(rawAdapter);
          if (spec && !map.has(spec.id)) {
            map.set(spec.id, spec);
          }
        } catch {
          /* External provider errors must not escape channel collection. */
        }
      },
    });
  } catch {
    /* Ignore provider channel errors. */
  }
  return map;
}

/** Returns serializable metadata for an AI provider specification. */
export function serializeAiProviderSpec(spec) {
  if (!spec) return null;
  return {
    id: spec.id,
    label: spec.label,
    mode: spec.mode,
    modeTag: spec.modeTag || (spec.mode === 'quota' ? '多窗口配额' : '按量余额'),
    builtin: spec.builtin === true,
    defaultName: spec.defaultName || spec.label,
    consoleUrl: spec.consoleUrl || '',
    keyPlaceholder: spec.keyPlaceholder || 'API Key…',
    description: spec.description || '',
    ...(spec.sourcePluginId ? { sourcePluginId: spec.sourcePluginId } : {}),
  };
}

/** Lists all built-in and currently active external AI provider metadata specs. */
export function listAiProviderSpecs() {
  const builtin = Object.values(AI_PROVIDERS).map(serializeAiProviderSpec);
  const external = Array.from(queryExternalAiProviders().values()).map(serializeAiProviderSpec);
  return [...builtin, ...external];
}

/** Returns provider metadata spec or null if unsupported. */
export function getAiProviderSpec(providerId) {
  if (typeof providerId !== 'string') return null;
  const key = providerId.trim();
  if (!key) return null;
  if (Object.hasOwn(AI_PROVIDERS, key)) return AI_PROVIDERS[key];
  return queryExternalAiProviders().get(key) || null;
}

/** Returns a masked representation of an API key safe for frontend display and logs. */
export function maskApiKey(rawKey) {
  if (typeof rawKey !== 'string') return '';
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (trimmed.length > 10) {
    return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
  }
  if (trimmed.length >= 5) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  }
  return '••••';
}

/** Parses DeepSeek GET /user/balance JSON response. */
export function parseDeepSeekBalance(json) {
  if (!isObject(json)) return null;
  if (typeof json.is_available !== 'boolean' && !Array.isArray(json.balance_infos)) {
    return null;
  }

  const rawInfos = Array.isArray(json.balance_infos) ? json.balance_infos : [];
  const balances = [];

  for (const entry of rawInfos) {
    if (!isObject(entry)) continue;
    const currencyRaw = typeof entry.currency === 'string' ? entry.currency.trim().toUpperCase() : '';
    const currency = currencyRaw || 'CNY';
    const totalBalance = toFiniteNumber(entry.total_balance);
    const grantedBalance = toFiniteNumber(entry.granted_balance);
    const toppedUpBalance = toFiniteNumber(entry.topped_up_balance);
    if (totalBalance === null && grantedBalance === null && toppedUpBalance === null) {
      continue;
    }
    const total = totalBalance !== null ? Math.max(0, roundMoney(totalBalance)) : roundMoney(Math.max(0, (grantedBalance ?? 0) + (toppedUpBalance ?? 0)));
    balances.push({
      currency,
      totalBalance: total,
      grantedBalance: grantedBalance !== null ? Math.max(0, roundMoney(grantedBalance)) : 0,
      toppedUpBalance: toppedUpBalance !== null ? Math.max(0, roundMoney(toppedUpBalance)) : 0,
    });
  }

  if (rawInfos.length > 0 && balances.length === 0) {
    return null;
  }

  let primary = null;
  if (balances.length > 0) {
    primary =
      balances.find(b => b.currency === 'CNY' && b.totalBalance > 0) ||
      balances.find(b => b.totalBalance > 0) ||
      balances.find(b => b.currency === 'CNY') ||
      balances[0];
  } else {
    primary = {
      currency: 'CNY',
      totalBalance: 0,
      grantedBalance: 0,
      toppedUpBalance: 0,
    };
    balances.push(primary);
  }

  const isAvailable =
    typeof json.is_available === 'boolean' ? json.is_available : primary.totalBalance > 0;

  return {
    provider: 'deepseek',
    mode: 'balance',
    isAvailable,
    currency: primary.currency,
    totalBalance: primary.totalBalance,
    grantedBalance: primary.grantedBalance,
    toppedUpBalance: primary.toppedUpBalance,
    balances,
  };
}

function normalizeIsoResetTime(rawWindow, nowMs) {
  if (typeof rawWindow.resetsAt === 'string' && rawWindow.resetsAt.trim()) {
    const ms = Date.parse(rawWindow.resetsAt.trim());
    if (Number.isFinite(ms)) {
      return new Date(ms).toISOString();
    }
  }
  const resetInSec = toFiniteNumber(rawWindow.resetInSec);
  if (resetInSec !== null && resetInSec >= 0) {
    return new Date(nowMs + Math.round(resetInSec * 1000)).toISOString();
  }
  return null;
}

function parseQuotaWindow(rawWindow, nowMs) {
  if (!isObject(rawWindow)) return null;
  const rawPct = toFiniteNumber(rawWindow.percent ?? rawWindow.usagePercent);
  if (rawPct === null) return null;
  const percent = Math.round(Math.min(100, Math.max(0, rawPct)) * 10) / 10;
  const status =
    typeof rawWindow.status === 'string' && rawWindow.status.trim()
      ? rawWindow.status.trim().toLowerCase()
      : 'ok';
  const resetsAt = normalizeIsoResetTime(rawWindow, nowMs);
  const label =
    typeof rawWindow.label === 'string' && rawWindow.label.trim()
      ? rawWindow.label.trim().slice(0, 24)
      : '';
  return {
    ...(label ? { label } : {}),
    status,
    percent,
    resetsAt,
  };
}

/** Parses OpenCode Go GET /zen/go/v1/usage JSON response. */
export function parseOpenCodeGoUsage(json, nowMs = Date.now()) {
  if (!isObject(json)) return null;
  const root = isObject(json.usage) ? json.usage : json;

  const rollingRaw = isObject(root.rolling) ? root.rolling : isObject(root.rolling5h) ? root.rolling5h : null;
  const weeklyRaw = isObject(root.weekly) ? root.weekly : null;
  const monthlyRaw = isObject(root.monthly) ? root.monthly : null;

  const windows = {};
  const rolling = parseQuotaWindow(rollingRaw, nowMs);
  if (rolling) windows.rolling = rolling;
  const weekly = parseQuotaWindow(weeklyRaw, nowMs);
  if (weekly) windows.weekly = weekly;
  const monthly = parseQuotaWindow(monthlyRaw, nowMs);
  if (monthly) windows.monthly = monthly;

  if (Object.keys(windows).length === 0) {
    return null;
  }

  return {
    provider: 'opencode-go',
    mode: 'quota',
    windows,
  };
}

async function readResponseTextLimited(response, maxBytes) {
  if (response?.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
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

  if (typeof response?.text === 'function') {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }

  return '';
}

function normalizeExternalAiData(spec, rawData, nowMs) {
  if (!isObject(rawData)) return null;
  const defaultName =
    typeof rawData.defaultName === 'string' && rawData.defaultName.trim()
      ? rawData.defaultName.trim().slice(0, 80)
      : spec.defaultName;
  const consoleUrl = safeHttpUrlLocal(rawData.consoleUrl) || spec.consoleUrl || '';

  if (spec.mode === 'balance') {
    const balances = [];
    if (Array.isArray(rawData.balances)) {
      for (const entry of rawData.balances) {
        if (!isObject(entry)) continue;
        const currency =
          typeof entry.currency === 'string' && entry.currency.trim()
            ? entry.currency.trim().toUpperCase()
            : 'CNY';
        const total = toFiniteNumber(entry.totalBalance ?? entry.total_balance);
        const granted = toFiniteNumber(entry.grantedBalance ?? entry.granted_balance);
        const toppedUp = toFiniteNumber(entry.toppedUpBalance ?? entry.topped_up_balance);
        if (total === null && granted === null && toppedUp === null) continue;
        const resolvedTotal =
          total !== null
            ? Math.max(0, roundMoney(total))
            : roundMoney(Math.max(0, (granted ?? 0) + (toppedUp ?? 0)));
        balances.push({
          currency,
          totalBalance: resolvedTotal,
          grantedBalance: granted !== null ? Math.max(0, roundMoney(granted)) : 0,
          toppedUpBalance: toppedUp !== null ? Math.max(0, roundMoney(toppedUp)) : 0,
        });
      }
    }

    const rawTotal = toFiniteNumber(rawData.totalBalance ?? rawData.balance);
    const rawGranted = toFiniteNumber(rawData.grantedBalance);
    const rawToppedUp = toFiniteNumber(rawData.toppedUpBalance);
    const currency =
      typeof rawData.currency === 'string' && rawData.currency.trim()
        ? rawData.currency.trim().toUpperCase()
        : balances[0]?.currency || 'CNY';
    const primary = balances.find(b => b.currency === currency) || balances[0] || null;
    const totalBalance =
      rawTotal !== null ? Math.max(0, roundMoney(rawTotal)) : primary ? primary.totalBalance : null;
    const grantedBalance =
      rawGranted !== null ? Math.max(0, roundMoney(rawGranted)) : primary ? primary.grantedBalance : 0;
    const toppedUpBalance =
      rawToppedUp !== null ? Math.max(0, roundMoney(rawToppedUp)) : primary ? primary.toppedUpBalance : 0;
    const isAvailable =
      typeof rawData.isAvailable === 'boolean'
        ? rawData.isAvailable
        : totalBalance !== null
          ? totalBalance > 0
          : null;

    if (totalBalance === null && isAvailable === null) return null;

    const finalTotal = totalBalance ?? 0;
    const finalBalances =
      balances.length > 0
        ? balances
        : [{ currency, totalBalance: finalTotal, grantedBalance, toppedUpBalance }];

    return {
      provider: spec.id,
      providerLabel: spec.label,
      mode: 'balance',
      isAvailable: isAvailable !== false,
      currency,
      totalBalance: finalTotal,
      grantedBalance,
      toppedUpBalance,
      balances: finalBalances,
      defaultName,
      consoleUrl,
    };
  }

  const rawWindows = isObject(rawData.windows) ? rawData.windows : null;
  if (!rawWindows) return null;

  const windows = {};
  const orderedKeys = [
    ...AI_QUOTA_WINDOW_ORDER.filter(k => Object.hasOwn(rawWindows, k)),
    ...Object.keys(rawWindows).filter(k => !AI_QUOTA_WINDOW_ORDER.includes(k)),
  ];
  for (const key of orderedKeys) {
    if (Object.keys(windows).length >= MAX_CUSTOM_QUOTA_WINDOWS) break;
    const winKey = typeof key === 'string' ? key.trim() : '';
    if (!winKey || !WINDOW_KEY_RE.test(winKey)) continue;
    const parsedWin = parseQuotaWindow(rawWindows[key], nowMs);
    if (parsedWin) {
      windows[winKey] = parsedWin;
    }
  }

  if (Object.keys(windows).length === 0) return null;

  return {
    provider: spec.id,
    providerLabel: spec.label,
    mode: 'quota',
    windows,
    defaultName,
    consoleUrl,
  };
}

/** Fetches and normalizes live balance or quota information for an AI provider. */
export async function fetchAiAccountInfo(providerId, rawApiKey, options = {}) {
  const rawId = typeof providerId === 'string' ? providerId.trim() : '';
  const spec = getAiProviderSpec(rawId);
  if (!spec) {
    if (rawId && PROVIDER_ID_RE.test(rawId) && !Object.hasOwn(AI_PROVIDERS, rawId)) {
      return {
        ok: false,
        code: 'provider-unavailable',
        error: `AI 平台扩展（${rawId}）未安装或未启用。`,
      };
    }
    return { ok: false, code: 'invalid-provider', error: '不支持的 AI 平台类型。' };
  }

  const apiKey = typeof rawApiKey === 'string' ? rawApiKey.trim() : '';
  if (!apiKey) {
    return { ok: false, code: 'invalid-key', error: `请输入 ${spec.label} API Key。` };
  }
  if (apiKey.length > MAX_API_KEY_LENGTH) {
    return { ok: false, code: 'invalid-key', error: `API Key 长度不能超过 ${MAX_API_KEY_LENGTH} 个字符。` };
  }
  if (/[\r\n]/.test(apiKey)) {
    return { ok: false, code: 'invalid-key', error: 'API Key 不能包含换行符。' };
  }

  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.round(options.timeoutMs)
      : 15_000;
  const nowMs = typeof options.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const externalSignal = options.signal;

  if (externalSignal?.aborted) {
    return { ok: false, code: 'aborted', error: 'AI 监控同步已取消。' };
  }

  if (!spec.builtin) {
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const res = await spec.fetch(apiKey, {
        signal: controller.signal,
        nowMs,
        timeoutMs,
      });
      if (!isObject(res) || !res.ok) {
        const code = typeof res?.code === 'string' && res.code.trim() ? res.code.trim() : 'fetch-failed';
        return {
          ok: false,
          code,
          ...(typeof res?.status === 'number' ? { status: res.status } : {}),
          error: sanitizeErrorText(res?.error, apiKey, `读取 ${spec.label} 状态失败`),
        };
      }
      const normalized = normalizeExternalAiData(spec, res.data, nowMs);
      if (!normalized) {
        return {
          ok: false,
          code: 'parse-error',
          error: `${spec.label} 响应中未识别到有效的额度或余额字段。`,
        };
      }
      return { ok: true, data: normalized };
    } catch (error) {
      if (timedOut) {
        return {
          ok: false,
          code: 'timeout',
          error: `请求 ${spec.label} 接口超时，请检查网络连接或代理配置。`,
        };
      }
      if (externalSignal?.aborted || error?.name === 'AbortError') {
        return {
          ok: false,
          code: 'aborted',
          error: 'AI 监控同步已取消。',
        };
      }
      const detail = sanitizeErrorText(error?.cause?.message || error?.message, apiKey, '网络请求失败');
      return {
        ok: false,
        code: 'network-error',
        error: `请求 ${spec.label} 失败：${detail}`,
      };
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { ok: false, code: 'fetch-unavailable', error: '当前运行环境不支持 HTTP 请求。' };
  }

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const endpoints = [spec.endpoint, ...(Array.isArray(spec.fallbackEndpoints) ? spec.fallbackEndpoints : [])];

  try {
    let lastErrorResult = null;

    for (let idx = 0; idx < endpoints.length; idx++) {
      const endpoint = endpoints[idx];
      const response = await fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      const status = response.status;
      if (status === 404 && idx < endpoints.length - 1) {
        if (response.body && typeof response.body.cancel === 'function') {
          void response.body.cancel().catch(() => {});
        }
        lastErrorResult = {
          ok: false,
          code: 'http-error',
          status,
          error: `${spec.label} 接口返回 HTTP 404`,
        };
        continue;
      }

      if (status === 401 || status === 403) {
        if (response.body && typeof response.body.cancel === 'function') {
          void response.body.cancel().catch(() => {});
        }
        return {
          ok: false,
          code: 'auth-error',
          status,
          error: `${spec.label} API Key 无效或无权限（HTTP ${status}）`,
        };
      }

      if (status === 429) {
        if (response.body && typeof response.body.cancel === 'function') {
          void response.body.cancel().catch(() => {});
        }
        return {
          ok: false,
          code: 'rate-limited',
          status,
          error: `${spec.label} 接口请求过于频繁（HTTP 429）`,
        };
      }

      if (status < 200 || status >= 300) {
        if (response.body && typeof response.body.cancel === 'function') {
          void response.body.cancel().catch(() => {});
        }
        return {
          ok: false,
          code: 'http-error',
          status,
          error: `${spec.label} 接口返回 HTTP ${status}`,
        };
      }

      const bodyText = await readResponseTextLimited(response, MAX_RESPONSE_BODY_BYTES);
      let json;
      try {
        json = JSON.parse(bodyText);
      } catch {
        return {
          ok: false,
          code: 'parse-error',
          error: `${spec.label} 返回了无法解析的响应格式。`,
        };
      }

      const parsed =
        spec.id === 'deepseek' ? parseDeepSeekBalance(json) : parseOpenCodeGoUsage(json, nowMs);

      if (!parsed) {
        return {
          ok: false,
          code: 'parse-error',
          error: `${spec.label} 响应中未识别到有效的额度或余额字段。`,
        };
      }

      return {
        ok: true,
        data: {
          ...parsed,
          providerLabel: spec.label,
          defaultName: spec.defaultName,
          consoleUrl: spec.consoleUrl,
        },
      };
    }

    return (
      lastErrorResult || {
        ok: false,
        code: 'network-error',
        error: `${spec.label} 请求未收到有效响应。`,
      }
    );
  } catch (error) {
    if (timedOut) {
      return {
        ok: false,
        code: 'timeout',
        error: `请求 ${spec.label} 接口超时，请检查网络连接或代理配置。`,
      };
    }
    if (externalSignal?.aborted || error?.name === 'AbortError') {
      return {
        ok: false,
        code: 'aborted',
        error: 'AI 监控同步已取消。',
      };
    }
    const detail = error?.cause?.message || error?.message || '网络请求失败';
    return {
      ok: false,
      code: 'network-error',
      error: `请求 ${spec.label} 失败：${detail}`,
    };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
