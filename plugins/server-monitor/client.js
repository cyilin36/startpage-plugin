export const manifest = {
  id: 'ext-server-monitor',
  name: '服务器监控',
  version: '1.0.0',
  identifiers: [],
  permissions: ['data.storage'],
  prerequisites: [{ id: 'ext-monitor', name: '到期监控' }],
  description: '通过 SSH 定时采集 Linux、Windows Server 和 macOS 的资源和运行状态。',
};

function element(parent, tag, className, text) {
  const node = parent.ownerDocument.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}

function editor(ctx, { container, item, signal, done }) {
  const settings = item?.cardData.settings || { port: 22, interval: 30, threshold: 90 };
  const form = element(container, 'form', 'sm-form-grid');
  const controls = {};
  function field(name, title, type = 'text', options) {
    const label = element(form, 'label', 'sm-form-field');
    element(label, 'span', 'sm-form-label', title);
    const tag = ['select', 'textarea'].includes(type) ? type : 'input';
    const input = controls[name] = element(label, tag, 'sm-' + tag);
    if (tag === 'input') input.type = type;
    input.name = name;
    input.required = true;
    if (type === 'select') {
      for (const [key, text] of Object.entries(options)) element(input, 'option', '', text).value = key;
    } else if (type === 'number') {
      [input.min, input.max] = options;
    }
    if (settings[name] != null) input.value = settings[name];
    return input;
  }
  field('name', '服务器名称').maxLength = 120;
  field('system', '操作系统', 'select', { auto: '自动识别', Linux: 'Linux', Windows: 'Windows Server', macOS: 'macOS' });
  field('host', '主机地址').placeholder = 'IP 或域名';
  field('port', 'SSH 端口', 'number', [1, 65535]);
  field('username', '用户名');
  const auth = field('auth', '认证方式', 'select', { password: '密码', key: 'SSH 私钥' });
  const password = field('password', 'SSH 密码', 'password');
  const key = field('key', 'SSH 私钥（未加密）', 'textarea');
  key.rows = 4;
  key.spellcheck = false;
  for (const input of [password, key]) {
    input.autocomplete = 'new-password';
    input.parentNode.classList.add('is-full');
    input.required = !item;
    if (item) input.placeholder = '留空沿用已保存的凭据，修改连接信息后请重新输入';
  }
  function switchAuth() {
    for (const input of [password, key]) {
      input.disabled = input.name !== auth.value;
      input.parentNode.style.display = input.disabled ? 'none' : '';
    }
  }
  auth.onchange = switchAuth;
  switchAuth();
  field('interval', '采集间隔（秒，5 至 86400）', 'number', [5, 86400]);
  field('threshold', '资源告警阈值（%，0 关闭）', 'number', [0, 100]);
  const fingerprint = field('fingerprint', 'SSH 主机指纹（SHA256）');
  fingerprint.required = false;
  fingerprint.placeholder = '可选，留空则首次连接时记录';
  fingerprint.parentNode.classList.add('is-full');
  function hostChanged() {
    fingerprint.readOnly = settings.host === controls.host.value && settings.port === controls.port.valueAsNumber;
    fingerprint.value = fingerprint.readOnly ? settings.fingerprint : '';
  }
  controls.host.oninput = controls.port.oninput = hostChanged;
  hostChanged();

  const message = element(form, 'div', 'sm-form-hint', 'CPU、内存或系统盘达到阈值时告警。');
  message.style.cssText = 'grid-column:1/-1;overflow-wrap:anywhere';
  const actions = element(form, 'div', 'sm-btn-group');
  actions.style.gridColumn = '1/-1';
  function button(text, action, style = '') {
    const btn = element(actions, 'button', 'sm-btn ' + style, text);
    btn.type = action === 'save' ? 'submit' : 'button';
    if (btn.type === 'button') btn.onclick = () => run(action);
  }
  button('测试连接', 'test');
  button('保存服务器', 'save', 'sm-btn-primary');
  if (item) button('删除服务器', 'delete', 'sm-btn-danger');
  form.onsubmit = event => {
    event.preventDefault();
    run('save');
  };

  async function run(action) {
    const data = { id: settings.id };
    if (action === 'delete') {
      if (!window.confirm('删除服务器「' + settings.name + '」及其连接配置？')) return;
    } else {
      if (!form.reportValidity()) return;
      for (const input of Object.values(controls)) {
        if (input.disabled) continue;
        const name = input === key || input === password ? 'secret' : input.name;
        data[name] = input.type === 'number' ? input.valueAsNumber : input.value;
      }
    }
    for (const btn of actions.children) btn.disabled = true;
    message.textContent = action === 'delete' ? '正在删除…'
      : action === 'save' && item?.enabled === false ? '正在保存配置…' : '正在连接并采集…';
    try {
      const res = await ctx.backend.request(action, {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      if (action === 'test') {
        fingerprint.value = result.fingerprint;
        message.textContent = '连接成功 · ' + result.system + ' · 已读取资源数据';
      } else await done();
    } catch (error) {
      message.textContent = error.message;
    } finally {
      for (const btn of actions.children) btn.disabled = false;
    }
  }
}

function scheduleRefresh({ item, container, signal, refresh }) {
  if (!item.enabled) return;
  const seconds = item.cardData.collecting ? 5 : item.cardData.settings.interval;
  const timer = setInterval(() => {
    if (!container.ownerDocument.hidden) refresh();
  }, seconds * 1000);
  signal.addEventListener('abort', () => clearInterval(timer), { once: true });
}

function thumbnail(view) {
  scheduleRefresh(view);
  const { container, item } = view;
  container.style.cssText = 'display:flex;flex-direction:column;justify-content:space-between;width:100%;height:100%';
  const row = element(container, 'div', 'sm-thumb-top');
  element(row, 'span', 'sm-thumb-name', item.name);
  element(row, 'span', 'sm-thumb-days', item.statusText);
  if (!item.sync?.lastSyncOk) {
    element(container, 'span', 'sm-thumb-cat', 'SSH');
    return;
  }
  for (const m of item.metrics.slice(0, 3)) {
    const line = element(container, 'div');
    line.style.cssText = 'display:grid;grid-template-columns:36px 1fr 42px;align-items:center;font-size:10px';
    element(line, 'span', '', m.label);
    const bar = element(element(line, 'div', 'sm-thumb-bar'), 'i');
    bar.style.width = m.value;
    element(line, 'span', '', m.value).style.textAlign = 'right';
  }
}

function detail(view) {
  scheduleRefresh(view);
  const { container, item } = view;
  const { settings, system, history, lastSuccess } = item.cardData;
  container.style.cssText = 'display:grid;gap:14px;font-size:13px;overflow-wrap:anywhere';
  element(container, 'strong', '', [system, settings.host, '每 ' + settings.interval + ' 秒'].filter(Boolean).join(' · '));
  if (item.sync?.lastSyncError) {
    element(container, 'div', '', '采集失败 · ' + item.sync.lastSyncError).style.color = 'var(--tone)';
  }
  if (!lastSuccess) return;
  element(container, 'div', 'sm-form-hint', '上次成功 · ' + new Date(lastSuccess).toLocaleString() + ' · 最近 ' + history.length + ' 次成功采样');
  for (const [index, m] of item.metrics.entries()) {
    const row = element(container, 'div');
    const label = element(row, 'div', '', m.label);
    label.style.cssText = 'display:flex;justify-content:space-between;gap:10px';
    const value = element(label, 'strong', '', [m.sub, m.value].filter(Boolean).join(' · '));
    if (m.status === 'warning') value.style.color = 'var(--tone)';
    if (index >= 3) continue;
    const chart = element(row, 'div');
    chart.style.cssText = 'display:flex;align-items:end;height:40px;gap:2px;margin-top:6px;background:var(--sm-track);border-radius:5px;overflow:hidden';
    for (const point of history) {
      const bar = element(chart, 'i');
      const pct = point[index + 1];
      bar.style.cssText = 'flex:1;min-height:1px;border-radius:2px 2px 0 0';
      bar.style.height = pct + '%';
      bar.style.background = settings.threshold && pct >= settings.threshold ? '#ed9343' : 'var(--sm-accent)';
      bar.title = new Date(point[0]).toLocaleString() + ' · ' + pct + '%';
    }
  }
}

const query = 'startpage.ext-monitor.cards.v1';
const changed = () => window.dispatchEvent(new Event('startpage.ext-monitor.cards-changed.v1'));
export default {
  manifest,
  mount(container, ctx) {
    const server = {
      label: '服务器监控', editor: args => editor(ctx, args), thumbnail, detail,
    };
    this.register = event => event.detail.provide(manifest.id, { types: { server } });
    window.addEventListener(query, this.register);
    changed();
  },
  unmount() {
    window.removeEventListener(query, this.register);
    changed();
  },
};
