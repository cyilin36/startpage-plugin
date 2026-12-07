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

export const AI_PROVIDERS = Object.freeze({
  deepseek: Object.freeze({
    id: 'deepseek',
    label: 'DeepSeek',
    mode: 'balance',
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
    defaultName: 'OpenCode Go',
    endpoint: 'https://opencode.ai/zen/go/v1/usage',
    fallbackEndpoints: Object.freeze(['https://opencode.ai/inference/go/v1/usage']),
    consoleUrl: 'https://opencode.ai/zen',
    keyPlaceholder: 'oc_sk_…',
    description: '多窗口配额监控（5小时 / 周 / 月使用率与重置倒计时）',
  }),
});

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

/** Returns provider metadata spec or null if unsupported. */
export function getAiProviderSpec(providerId) {
  if (typeof providerId !== 'string') return null;
  const key = providerId.trim();
  return Object.hasOwn(AI_PROVIDERS, key) ? AI_PROVIDERS[key] : null;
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
  return {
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

/** Fetches and normalizes live balance or quota information for an AI provider. */
export async function fetchAiAccountInfo(providerId, rawApiKey, options = {}) {
  const spec = getAiProviderSpec(providerId);
  if (!spec) {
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

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { ok: false, code: 'fetch-unavailable', error: '当前运行环境不支持 HTTP 请求。' };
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
