import {
  DEFAULT_CONNECT_TIMEOUT_MS,
  DEFAULT_TEST_URL,
  parseProxyEndpoint,
  parseRuleList,
  proxyError,
} from './core.mjs';

export const settingsSchema = {
  version: 1,
  sections: [
    {
      id: 'proxy',
      title: '代理配置',
      description:
        '配置服务端全局代理后，Startpage 图标代理、插件仓库拉取（Git）、远程插件镜像，以及通知、到期监控等所有后端插件的出站请求均可自动通过代理访问境外网络。代理地址与密码保存在服务端敏感配置中，不会进入页面状态或普通设置导出。',
      fields: [
        {
          key: 'proxy.enabled',
          type: 'boolean',
          label: '启用全局代理',
          description: '关闭后立即还原服务进程网络环境，所有请求恢复直连。',
          default: true,
        },
        {
          key: 'proxy.mode',
          type: 'select',
          label: '代理模式',
          description: '支持全项目统一代理，或仅对指定境外域名/IP 启用代理。',
          default: 'global',
          options: [
            { value: 'global', label: '全局代理（除直连名单外全部走代理）' },
            { value: 'rules', label: '仅代理指定域名（按域名列表分流）' },
          ],
          visibleWhen: { key: 'proxy.enabled', equals: true },
        },
        {
          key: 'proxy.url',
          type: 'text',
          label: '代理地址',
          description: '支持 HTTP、HTTPS、SOCKS5 代理地址（例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:1080）。',
          placeholder: 'http://127.0.0.1:7890 或 socks5://127.0.0.1:1080',
          secret: true,
          visibleWhen: { key: 'proxy.enabled', equals: true },
        },
        {
          key: 'proxy.username',
          type: 'text',
          label: '代理用户名（可选）',
          description: '代理需要鉴权且未将账密写在地址中时填写。',
          visibleWhen: { key: 'proxy.enabled', equals: true },
        },
        {
          key: 'proxy.password',
          type: 'text',
          label: '代理密码（可选）',
          secret: true,
          visibleWhen: { key: 'proxy.enabled', equals: true },
        },
      ],
    },
    {
      id: 'routing',
      title: '分流与作用范围',
      description: '控制本机与局域网直连、不走代理的白名单、Git 环境变量同步及握手超时。',
      fields: [
        {
          key: 'routing.proxyDomains',
          type: 'textarea',
          label: '走代理的域名列表',
          description:
            '每行或用逗号分隔一个域名/后缀/IP/CIDR（如 github.com、.googleapis.com、*.openai.com），仅命中此列表的请求走代理。',
          placeholder: 'github.com\nraw.githubusercontent.com\n*.google.com',
          rows: 3,
          default: '',
          visibleWhen: [
            { key: 'proxy.enabled', equals: true },
            { key: 'proxy.mode', equals: 'rules' },
          ],
        },
        {
          key: 'routing.bypassLocal',
          type: 'boolean',
          label: '自动直连本机与局域网地址',
          description: '自动跳过 localhost、127.0.0.1、::1、.local 及常见内网段（10.x、172.16-31.x、192.168.x），避免内网服务与本地通知（如飞书/本地机器人）被误转发。',
          default: true,
          visibleWhen: { key: 'proxy.enabled', equals: true },
        },
        {
          key: 'routing.noProxy',
          type: 'textarea',
          label: '直连白名单（不走代理）',
          description: '始终直连的域名、后缀或 IP/CIDR（每行或逗号分隔，如 .cn、open.feishu.cn、oapi.dingtalk.com），优先级高于代理规则。',
          placeholder: 'open.feishu.cn\noapi.dingtalk.com\n*.cn',
          rows: 3,
          default: '',
          visibleWhen: { key: 'proxy.enabled', equals: true },
        },
        {
          key: 'routing.syncEnv',
          type: 'boolean',
          label: '同步到进程环境变量（支持 Git 仓库拉取）',
          description: '开启后在全局模式下自动设置 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY / NO_PROXY，使系统 git 命令安装或更新插件仓库也走代理。',
          default: true,
          visibleWhen: [
            { key: 'proxy.enabled', equals: true },
            { key: 'proxy.mode', equals: 'global' },
          ],
        },
        {
          key: 'routing.connectTimeoutMs',
          type: 'number',
          label: '代理握手超时（毫秒）',
          min: 2000,
          max: 60000,
          step: 1000,
          default: DEFAULT_CONNECT_TIMEOUT_MS,
          visibleWhen: { key: 'proxy.enabled', equals: true },
        },
      ],
    },
    {
      id: 'test',
      title: '连通性测试',
      description: '填写代理参数后可直接发起测试请求验证代理连通性，无需先保存设置。',
      fields: [
        {
          key: 'test.url',
          type: 'text',
          label: '测试目标地址',
          description: '用于验证代理访问境外网络是否畅通的目标地址。',
          default: DEFAULT_TEST_URL,
          placeholder: DEFAULT_TEST_URL,
        },
        {
          key: 'test.check',
          type: 'action',
          label: '连通性测试',
          buttonLabel: '测试代理连通性',
          busyLabel: '测试中…',
          actionId: 'test-proxy',
          backendRoute: 'test',
        },
      ],
    },
  ],
};

export const manifest = {
  id: 'ext-proxy',
  name: '全局代理',
  version: '1.0.1',
  identifiers: [],
  description: '在插件设置中配置 HTTP / HTTPS / SOCKS5 代理，为全项目出站请求提供统一网络代理与分流能力。',
  settings: settingsSchema,
};

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clampInt(value, min, max, fallback) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function readProxyConfig(rawSettings) {
  const root = isObject(rawSettings) ? rawSettings : {};
  const rawProxy = isObject(root.proxy) ? root.proxy : {};
  const rawRouting = isObject(root.routing) ? root.routing : {};
  const rawTest = isObject(root.test) ? root.test : {};

  const enabled = rawProxy.enabled !== false;
  const mode = rawProxy.mode === 'rules' ? 'rules' : 'global';
  const rawUrl = typeof rawProxy.url === 'string' ? rawProxy.url.trim() : '';
  const username = typeof rawProxy.username === 'string' ? rawProxy.username.trim() : '';
  const password = typeof rawProxy.password === 'string' ? rawProxy.password : '';

  let proxy = null;
  let configError = '';
  if (rawUrl) {
    try {
      proxy = parseProxyEndpoint(rawUrl, { username, password });
    } catch (error) {
      configError = error instanceof Error ? error.message : '代理配置无效。';
    }
  }

  const proxyDomainRules = parseRuleList(rawRouting.proxyDomains);
  const noProxyRules = parseRuleList(rawRouting.noProxy);
  const bypassLocal = rawRouting.bypassLocal !== false;
  const syncEnv = rawRouting.syncEnv !== false;
  const connectTimeoutMs = clampInt(
    rawRouting.connectTimeoutMs,
    2000,
    60000,
    DEFAULT_CONNECT_TIMEOUT_MS,
  );
  const testUrl = hasText(rawTest.url) ? rawTest.url.trim() : DEFAULT_TEST_URL;

  return {
    enabled,
    mode,
    rawUrl,
    proxy,
    configError,
    proxyDomainRules,
    noProxyRules,
    bypassLocal,
    syncEnv,
    connectTimeoutMs,
    testUrl,
  };
}

export function resolveTestInput(payload, savedSettings) {
  if (payload !== undefined && !isObject(payload)) {
    throw proxyError('invalid-request', '测试参数格式无效。');
  }

  const input = payload ?? {};
  const savedRoot = isObject(savedSettings) ? savedSettings : {};
  const savedProxy = isObject(savedRoot.proxy) ? savedRoot.proxy : {};
  const savedRouting = isObject(savedRoot.routing) ? savedRoot.routing : {};
  const savedTest = isObject(savedRoot.test) ? savedRoot.test : {};

  if (input.draft !== undefined) {
    if (!isObject(input.draft)) {
      throw proxyError('invalid-request', '草稿设置格式无效。');
    }
    const draftProxy = isObject(input.draft.proxy) ? input.draft.proxy : {};
    const draftRouting = isObject(input.draft.routing) ? input.draft.routing : {};
    const draftTest = isObject(input.draft.test) ? input.draft.test : {};

    const draftUrl = typeof draftProxy.url === 'string' ? draftProxy.url.trim() : '';
    const savedUrl = typeof savedProxy.url === 'string' ? savedProxy.url.trim() : '';
    const usingSavedUrl = !draftUrl && Boolean(savedUrl);
    const effectiveUrl = draftUrl || savedUrl;

    // Never reuse a saved password when the user changed the draft proxy URL to a different server.
    const sameProxyAsSaved = usingSavedUrl || (Boolean(savedUrl) && draftUrl === savedUrl);
    const draftPassword = typeof draftProxy.password === 'string' ? draftProxy.password : '';
    const savedPassword = typeof savedProxy.password === 'string' ? savedProxy.password : '';
    const effectivePassword = draftPassword || (sameProxyAsSaved ? savedPassword : '');

    const effectiveUsername =
      typeof draftProxy.username === 'string' && draftProxy.username.trim()
        ? draftProxy.username.trim()
        : sameProxyAsSaved && typeof savedProxy.username === 'string'
          ? savedProxy.username.trim()
          : '';

    const mergedSettings = {
      proxy: {
        ...savedProxy,
        ...draftProxy,
        enabled: true,
        url: effectiveUrl,
        username: effectiveUsername,
        password: effectivePassword,
      },
      routing: {
        ...savedRouting,
        ...draftRouting,
      },
      test: {
        ...savedTest,
        ...draftTest,
      },
    };

    const config = readProxyConfig(mergedSettings);
    const targetUrl = hasText(input.url) ? input.url.trim() : config.testUrl;
    return { config, targetUrl };
  }

  const baseConfig = readProxyConfig(savedSettings);
  if (hasText(input.proxyUrl)) {
    const proxyUrl = input.proxyUrl.trim();
    const sameAsSaved = Boolean(baseConfig.rawUrl) && proxyUrl === baseConfig.rawUrl;
    const username = hasText(input.username)
      ? input.username.trim()
      : sameAsSaved && typeof savedProxy.username === 'string'
        ? savedProxy.username.trim()
        : '';
    const password =
      typeof input.password === 'string' && input.password
        ? input.password
        : sameAsSaved && typeof savedProxy.password === 'string'
          ? savedProxy.password
          : '';
    const proxy = parseProxyEndpoint(proxyUrl, { username, password });
    const config = {
      ...baseConfig,
      enabled: true,
      rawUrl: proxyUrl,
      proxy,
      configError: '',
      connectTimeoutMs: clampInt(
        input.connectTimeoutMs,
        2000,
        60000,
        baseConfig.connectTimeoutMs,
      ),
    };
    const targetUrl = hasText(input.url) ? input.url.trim() : baseConfig.testUrl;
    return { config, targetUrl };
  }

  const targetUrl = hasText(input.url) ? input.url.trim() : baseConfig.testUrl;
  return { config: baseConfig, targetUrl };
}
