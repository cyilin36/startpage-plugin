// Single self-contained browser ESM; no runtime imports or package installation.
const OPTIONS = [
  ['auto', '默认目标'], ['resend', '邮件 · Resend'], ['brevo', '邮件 · Brevo'], ['postmark', '邮件 · Postmark'],
  ['feishu', '飞书机器人'], ['dingtalk', '钉钉机器人'], ['wecom', '企业微信机器人'],
  ['slack', 'Slack'], ['discord', 'Discord'], ['generic-json', '通用 JSON'], ['generic-text', '通用文本'],
  ['push-lite', 'AstrBot Push Lite（需安装扩展）'],
];
export const SERVICE_EVENT = 'ext-notify:service';
export const ACTION_EVENT = 'ext-notify:action';
export const manifest = {
  id: 'ext-notify', name: '通知', version: '1.0.0', identifiers: [], permissions: ['data.settings'],
  description: '服务端邮件、Webhook 与插件间通知。密钥仅填写于后端私有配置。',
  workArea: { anchor: 'top-right', width: '280px', height: 'auto', offsetX: '20px', offsetY: '20px' },
  settings: { version: 1, sections: [{ id: 'delivery', title: '通知', description: '这里只保存非敏感默认值。请先在同页的后端 JSON 编辑器配置目标并授权。', fields: [
    { key: 'preset', type: 'select', label: '服务预设', default: 'auto', options: OPTIONS.map(([value, label]) => ({ value, label })) },
    { key: 'profile', type: 'text', label: '目标名称（留空使用默认目标）', maxLength: 48, default: '' },
    { key: 'title', type: 'text', label: '默认标题', maxLength: 120, default: '起始页通知' },
    { key: 'showPanel', type: 'boolean', label: '显示手动测试面板', default: true },
  ] }] },
};
function invalid() { return { ok: false, code: 'invalid-request', error: '通知参数无效。' }; }
export function createFrontend() {
  let ctx, view, dispose, currentMount;
  const pending = new Set();
  async function call(method, request) {
    if (!currentMount) return { ok: false, code: 'stopped', error: '通知插件已停止。' };
    if (method !== 'send' && method !== 'status') return invalid();
    let body;
    if (method === 'send') {
      if (!request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some(key => !['profile', 'preset', 'title', 'message'].includes(key))) return invalid();
      body = { ...request };
      const explicitProfile = body.profile !== undefined;
      const explicitPreset = body.preset !== undefined;
      if (!explicitProfile && !explicitPreset) {
        if (ctx.config.profile) body.profile = ctx.config.profile;
        body.preset = ctx.config.preset || 'auto';
      } else if (explicitProfile && !explicitPreset) body.preset = 'auto';
      if (body.title === undefined) body.title = ctx.config.title || '起始页通知';
    }
    const controller = new AbortController(); pending.add(controller);
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await ctx.backend.request(method, { method: method === 'send' ? 'POST' : 'GET', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), signal: controller.signal });
      const result = await response.json();
      if (typeof result?.ok !== 'boolean') return { ok: false, code: 'backend-unavailable', error: '通知后端返回无效结果。' };
      return result;
    } catch {
      return { ok: false, code: controller.signal.aborted ? 'cancelled' : 'backend-unavailable', error: controller.signal.aborted ? '请求已取消或超时，发送结果可能未知。' : '通知后端请求失败，请检查登录、授权及后端配置。' };
    } finally { clearTimeout(timer); pending.delete(controller); }
  }
  function handle(envelope, action, mountToken) {
    if (currentMount !== mountToken || !envelope || typeof envelope !== 'object') return;
    const method = action ? envelope.action : envelope.method;
    const respond = typeof envelope.respond === 'function' ? envelope.respond : null;
    if (!action && !respond) return;
    void call(method, envelope.request).then(result => {
      if (currentMount !== mountToken) return;
      if (respond) { try { respond(result); } catch { /* Ignore caller errors. */ } }
      else if (action) ctx.toast(result.ok ? '提供商已接受通知。' : result.error, result.ok ? 'info' : 'warn');
    });
  }
  function update(next) {
    ctx = next;
    if (view) {
      view.panel.hidden = ctx.config.showPanel === false;
      const preset = OPTIONS.find(([id]) => id === ctx.config.preset)?.[1] || '默认目标';
      view.target.textContent = `${preset}${ctx.config.profile ? ` · ${ctx.config.profile}` : ''}`;
    }
  }
  return {
    manifest,
    mount(container, context) {
      dispose?.();
      const mountToken = {};
      currentMount = mountToken; ctx = context;
      const doc = container.ownerDocument;
      const panel = doc.createElement('section');
      panel.style.cssText = 'pointer-events:auto;box-sizing:border-box;padding:14px;border-radius:12px;background:var(--sp-surface,#fff);color:var(--sp-text,#1f2937);box-shadow:0 4px 20px #0002;font:14px/1.5 system-ui;';
      const heading = doc.createElement('strong'); heading.textContent = '通知';
      const target = doc.createElement('div'); target.style.cssText = 'font-size:12px;opacity:.7;margin:4px 0 10px';
      const input = doc.createElement('textarea'); input.setAttribute('aria-label', '测试通知内容'); input.placeholder = '输入测试内容'; input.maxLength = 4000; input.rows = 2;
      input.style.cssText = 'box-sizing:border-box;width:100%;resize:vertical;font:inherit;margin-bottom:8px';
      const button = doc.createElement('button'); button.type = 'button'; button.textContent = '发送测试';
      const result = doc.createElement('div'); result.setAttribute('role', 'status'); result.style.cssText = 'margin-top:8px;font-size:12px';
      const clicked = async () => {
        if (currentMount !== mountToken || button.disabled) return;
        button.disabled = true; result.textContent = '发送中…';
        const response = await call('send', { message: input.value });
        if (currentMount !== mountToken) return;
        result.textContent = response.ok ? '提供商已接受通知。' : response.error;
        button.disabled = false;
      };
      button.addEventListener('click', clicked);
      panel.append(heading, target, input, button, result); container.append(panel);
      view = { panel, target };
      const offService = ctx.bus.on(SERVICE_EVENT, envelope => handle(envelope, false, mountToken));
      const offAction = ctx.bus.on(ACTION_EVENT, envelope => handle(envelope, true, mountToken));
      dispose = () => {
        if (currentMount !== mountToken) return;
        currentMount = undefined; offService(); offAction(); button.removeEventListener('click', clicked);
        for (const controller of pending) controller.abort(); pending.clear();
        panel.remove(); view = undefined;
      };
      ctx.onCleanup(dispose); update(context);
    },
    update,
    unmount() { dispose?.(); dispose = undefined; },
  };
}
export default createFrontend();
