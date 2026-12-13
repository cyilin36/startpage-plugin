export const manifest = {
  id: 'ext-server-monitor',
  name: '服务器监控',
  version: '1.0.0-beta1',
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

const editorCSS = `
.sm-console-body:has(> .ssh-editor) > .sm-kind-switch {
  display:flex;box-sizing:border-box;width:100%;margin-top:14px;
}
.sm-console-body:has(> .ssh-editor) > .sm-kind-switch .sm-kind-btn {flex:1 0 auto;white-space:nowrap}
.ssh-editor {container-type:inline-size}
.ssh-editor .sm-form-grid {grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;align-items:end}
.ssh-editor :is(.sm-input,.sm-select,.sm-textarea) {width:100%;max-width:100%;box-sizing:border-box}
.ssh-editor .sm-textarea {resize:vertical}
.ssh-editor [name=fingerprint] {resize:none;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,monospace}
.ssh-editor + .sm-console-form .sm-editor-foot {position:static}
.ssh-editor + .sm-console-form .sm-sub-preview {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:6px 12px;overflow-wrap:anywhere}
.ssh-editor .ssh-actions {grid-column:1/-1;justify-content:flex-end;gap:8px}
.ssh-editor .sm-btn-danger {margin-right:auto}
.ssh-editor .ssh-hint {grid-column:1/-1;overflow-wrap:anywhere}
.ssh-editor + .sm-console-form {padding-top:18px;border-top:1px solid var(--sm-border)}
@container (max-width:440px) {
  .ssh-editor .sm-form-grid {gap:12px 10px}
  .ssh-editor [name=fingerprint] {height:56px}
  .ssh-editor .sm-form-label {font-size:11px}
  .ssh-editor .ssh-actions .sm-btn {padding:8px 6px;font-size:12px}
  .ssh-editor .ssh-actions {gap:5px}
}
@media (max-width:385px) {
  .sm-console-body:has(> .ssh-editor) > .sm-kind-switch {display:grid;grid-template-columns:1fr 1fr}
}
`;

function editor(ctx, { container, item, signal, done }) {
  const settings = item?.cardData.settings || { port: 22, interval: 30, threshold: 90 };
  container.classList.add('ssh-editor');
  element(container, 'style', '', editorCSS);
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
    if (item) input.placeholder = '留空沿用原凭据，变更连接信息后需重新输入';
  }
  function switchAuth() {
    for (const input of [password, key]) {
      input.disabled = input.name !== auth.value;
      input.parentNode.style.display = input.disabled ? 'none' : '';
    }
  }
  auth.onchange = switchAuth;
  switchAuth();
  const fingerprint = field('fingerprint', 'SSH 主机指纹（SHA256）', 'textarea');
  fingerprint.rows = 1;
  fingerprint.spellcheck = false;
  fingerprint.required = false;
  fingerprint.placeholder = '可选，留空则首次连接时记录';
  fingerprint.parentNode.classList.add('is-full');
  function hostChanged() {
    fingerprint.readOnly = settings.host === controls.host.value && settings.port === controls.port.valueAsNumber;
    fingerprint.value = fingerprint.readOnly ? settings.fingerprint : '';
  }
  controls.host.oninput = controls.port.oninput = hostChanged;
  hostChanged();

  field('interval', '采集间隔（秒）', 'number', [5, 86400]);
  field('threshold', '资源告警阈值（%）', 'number', [0, 100]);
  const message = element(form, 'div', 'sm-form-hint ssh-hint', '间隔 5～86400 秒。CPU、内存或系统盘达到阈值时告警，填 0 关闭。');
  message.setAttribute('role', 'status');
  const actions = element(form, 'div', 'sm-btn-group ssh-actions');
  function button(text, action, style = '') {
    const btn = element(actions, 'button', 'sm-btn ' + style, text);
    btn.type = action === 'save' ? 'submit' : 'button';
    if (btn.type === 'button') btn.onclick = () => run(action);
  }
  if (item) button('删除服务器', 'delete', 'sm-btn-danger');
  button('测试连接', 'test');
  button('保存服务器', 'save', 'sm-btn-primary');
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

const colors = ['#4386f5', '#9764ed', '#ed9136', '#10ac95', '#4386f5'];
const clock = time => new Date(time).toLocaleTimeString('zh-CN', { hour12: false });

function thumbnail(view) {
  scheduleRefresh(view);
  const { container, item } = view;
  // Let the launcher's width size the dock. Only the rows contribute to its height.
  container.style.cssText = 'contain:inline-size;width:100%;height:auto;display:grid;gap:9px;padding:2px 0;box-sizing:border-box;font-variant-numeric:tabular-nums';
  const head = element(container, 'div');
  head.style.cssText = 'display:flex;align-items:center;gap:6px;min-width:0';
  const dot = element(head, 'i');
  dot.style.cssText = 'flex:none;width:7px;height:7px;border-radius:50%;background:' +
    (!item.sync ? 'var(--sm-muted)' : item.status === 'normal' ? 'var(--sm-ok)' : 'var(--tone)');
  const title = element(head, 'strong', '', item.name);
  title.style.cssText = 'font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  title.title = item.name + ' · ' + item.statusText;
  if (!item.sync?.lastSyncOk) {
    element(container, 'span', '', item.sync ? '采集失败 · 查看详情' : '等待首次采集').style.fontSize = '12px';
    return;
  }
  const grid = element(container, 'div');
  grid.style.cssText = 'display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:7px;align-items:center;font-size:11px;line-height:1.3';
  item.metrics.slice(0, 3).forEach((m, i) => {
    element(grid, 'span', '', m.label).style.color = 'var(--sm-muted)';
    const bar = element(element(grid, 'div', 'sm-thumb-bar'), 'i');
    element(grid, 'strong', '', m.value).style.cssText = 'text-align:right;font-size:12px';
    bar.style.width = m.value;
    bar.style.background = m.status === 'warning' ? 'var(--sm-danger)' : colors[i];
  });
}

const dashboardCSS = `
.sm-console-dialog:has(.ssh-dashboard) {height:auto;max-height:min(90dvh,100%)}
.sm-console-dialog:has(.ssh-dashboard) .sm-console-body {flex:1 1 auto}
.sm-detail-wrap:has(.ssh-dashboard) {gap:12px}
.sm-detail-wrap:has(.ssh-dashboard) .sm-detail-head-main {flex-flow:row wrap;align-items:center;justify-content:space-between;gap:8px 14px}
.sm-detail-wrap:has(.ssh-dashboard) .sm-detail-actions {position:static;padding:12px 0}
@media (max-width:720px) {
  .sm-console-dialog:has(.ssh-dashboard) {max-height:100%}
}
.ssh-dashboard {container-type:inline-size;display:grid;gap:12px;font-size:13px;font-variant-numeric:tabular-nums}
.ssh-dashboard .ssh-row {display:flex;align-items:center;justify-content:space-between;gap:6px 14px;flex-wrap:wrap}
.ssh-dashboard .ssh-meta {font-size:12px;color:var(--sm-muted);overflow-wrap:anywhere}
.ssh-dashboard .ssh-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.ssh-dashboard .ssh-box {min-width:0;box-sizing:border-box;border:1px solid var(--sm-border);border-radius:14px;padding:14px 16px;background:var(--sm-panel)}
.ssh-dashboard .ssh-metric {display:grid;grid-template-columns:1fr auto;align-items:center;gap:6px 4px;
  background:linear-gradient(130deg,color-mix(in srgb,var(--ink) 7%,transparent),transparent 90%)}
.ssh-dashboard .ssh-metric strong {font-size:24px;letter-spacing:-.7px;line-height:1.3}
.ssh-dashboard .ssh-ring {width:58px;grid-area:1/2/4/3;transform:rotate(-90deg)}
.ssh-dashboard .ssh-sub {grid-column:1;color:var(--sm-muted);font-size:12px;overflow-wrap:anywhere}
.ssh-dashboard .ssh-title {font-size:14px;font-weight:650}
.ssh-dashboard .ssh-count {margin-inline-start:10px}
.ssh-dashboard .ssh-legend {display:flex;gap:15px;font-size:12px;color:var(--sm-muted)}
.ssh-dashboard .ssh-legend span:before {display:inline-block;content:"";width:8px;height:8px;border-radius:50%;margin-right:5px;background:var(--ink)}
.ssh-dashboard .ssh-plot {position:relative;height:116px;margin:20px 8px 10px 40px;touch-action:pan-y}
.ssh-dashboard .ssh-rule {position:absolute;inset-inline:0;border-top:1px dashed var(--sm-border)}
.ssh-dashboard .ssh-rule span {position:absolute;right:calc(100% + 9px);transform:translateY(-50%);font-size:11px;color:var(--sm-muted)}
.ssh-dashboard .ssh-chart {display:block;width:100%;height:100%;overflow:visible}
.ssh-dashboard .ssh-times {display:flex;justify-content:space-between;margin:0 8px 0 40px;color:var(--sm-muted);font-size:11px}
.ssh-dashboard .ssh-guide {position:absolute;inset-block:0;border-left:1px solid var(--sm-muted);pointer-events:none}
.ssh-dashboard .ssh-guide span {position:absolute;top:0;white-space:pre;background:var(--sm-panel);color:var(--sm-fg);box-shadow:0 3px 14px #10182822;border:1px solid var(--sm-border);padding:7px 10px;border-radius:9px;font-size:12px}
.ssh-dashboard .ssh-net {grid-template-columns:repeat(2,minmax(0,1fr))}
.ssh-dashboard .ssh-speed {display:grid;align-items:center;grid-template-columns:13ch minmax(0,1fr);gap:4px 16px}
.ssh-dashboard .ssh-speed strong {font-size:17px;letter-spacing:-.3px;white-space:nowrap}
.ssh-dashboard .ssh-speed svg {height:38px;grid-area:1/2/3/3;min-width:0}
@container (max-width:600px) {
  .ssh-dashboard .ssh-grid {gap:8px}
  .ssh-dashboard .ssh-box {padding:12px}
  .ssh-dashboard .ssh-metric {grid-template-columns:1fr;grid-template-rows:auto auto 1fr;text-align:center;justify-items:center;position:relative;gap:5px}
  .ssh-dashboard .ssh-ring,.ssh-dashboard .ssh-metric strong {grid-area:2/1}
  .ssh-dashboard .ssh-ring {width:min(82px,21cqw)}
  .ssh-dashboard .ssh-metric strong {font-size:clamp(12px,4cqw,17px);letter-spacing:-.4px}
  .ssh-dashboard .ssh-sub {font-size:11px;text-wrap:balance}
  .ssh-dashboard .ssh-speed {grid-template-columns:12ch minmax(0,1fr);gap:3px 10px}
  .ssh-dashboard .ssh-speed strong {font-size:15px}
}
@container (max-width:440px) {
  .ssh-dashboard .ssh-box {padding:8px 7px}
  .ssh-dashboard .ssh-count {display:block;margin:2px 0 0}
  .ssh-dashboard .ssh-speed {grid-template-columns:1fr}
  .ssh-dashboard .ssh-speed svg {grid-area:auto;height:28px}
  .ssh-dashboard .ssh-legend {gap:8px;font-size:11px}
  .ssh-dashboard .ssh-plot {height:100px;margin-inline:35px 5px}
  .ssh-dashboard .ssh-times {margin-inline:35px 5px}
  .ssh-dashboard .ssh-times span:nth-child(2):not(:last-child) {display:none}
}
@media (max-width:480px) {
  .ssh-dashboard {gap:9px}
}
`;

function svg(parent, tag, attrs) {
  const node = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

function metricCard(parent, metric, color, peak) {
  const box = element(parent, 'div', 'ssh-box ssh-metric');
  box.style.setProperty('--ink', color);
  element(box, 'span', '', metric.label);
  const number = element(box, 'strong', '', metric.value);
  if (metric.status === 'warning') number.style.color = 'var(--sm-danger)';
  const ring = svg(box, 'svg', { class: 'ssh-ring', viewBox: '0 0 60 60', 'aria-hidden': true });
  const circle = { cx: 30, cy: 30, r: 26, fill: 'none', 'stroke-width': 5 };
  svg(ring, 'circle', { ...circle, stroke: 'var(--sm-track)' });
  if (metric.percent > 0) svg(ring, 'circle', {
    ...circle, stroke: color, pathLength: 100, 'stroke-dasharray': metric.percent + ' 100', 'stroke-linecap': 'round',
  });
  const caption = metric.sub ? metric.sub.replace(/(\d) (\w)/g, '$1\u00a0$2') : '峰值 ' + peak + '%';
  element(box, 'span', 'ssh-sub', caption);
}

// Each point uses its actual sampling time, including gaps and interval changes.
function plot(parent, history, columns, limit) {
  const chart = svg(parent, 'svg', {
    class: 'ssh-chart', viewBox: '0 0 500 100', preserveAspectRatio: 'none', 'aria-hidden': true,
  });
  const times = history.map(point => Date.parse(point[0]));
  const duration = times.at(-1) - times[0];
  const positions = times.map(t => duration ? (t - times[0]) / duration : 0.5);
  for (const col of columns) {
    const points = history.map((p, i) => [positions[i] * 500, 100 - 100 * p[col] / limit]);
    const ink = colors[col - 1];
    if (points.length === 1) {
      const dot = element(parent, 'i');
      dot.style.cssText = 'position:absolute;left:50%;width:7px;height:7px;transform:translate(-50%,-50%);border-radius:50%';
      dot.style.top = points[0][1] + '%';
      dot.style.background = ink;
      continue;
    }
    const line = points.join(' ');
    svg(chart, 'polygon', { points: '0,100 ' + line + ' 500,100', fill: ink, opacity: columns.length === 1 ? .14 : .055 });
    svg(chart, 'polyline', { points: line, fill: 'none', stroke: ink, 'stroke-width': 2,
      'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' });
  }
  return positions;
}

function trend(parent, history, metrics, threshold) {
  const box = element(parent, 'div', 'ssh-box');
  const row = element(box, 'div', 'ssh-row');
  const heading = element(row, 'div');
  element(heading, 'span', 'ssh-title', '资源使用趋势');
  element(heading, 'span', 'ssh-count ssh-meta', '最近 ' + history.length + ' 次成功采样' + (threshold ? ' · 阈值 ' + threshold + '%' : ''));
  const legend = element(row, 'div', 'ssh-legend');
  metrics.forEach((m, i) => element(legend, 'span', '', m.label).style.setProperty('--ink', colors[i]));
  const area = element(box, 'div', 'ssh-plot');
  for (const pct of [0, 25, 50, 75, 100]) {
    const rule = element(area, 'div', 'ssh-rule');
    rule.style.bottom = pct + '%';
    element(rule, 'span', '', pct + '%');
  }
  const positions = plot(area, history, [1, 2, 3], 100);
  const times = element(box, 'div', 'ssh-times');
  const first = Date.parse(history[0][0]);
  const last = Date.parse(history.at(-1)[0]);
  const format = last - first < 86400000 ? clock : time => new Date(time).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  if (history.length === 1) times.style.justifyContent = 'center';
  element(times, 'span', '', format(first));
  if (history.length > 2) element(times, 'span', '', format((first + last) / 2));
  if (history.length > 1) element(times, 'span', '', format(last));
  const guide = element(area, 'div', 'ssh-guide');
  const tip = element(guide, 'span');
  guide.hidden = true;
  function showPoint(event) {
    const rect = area.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const index = positions.reduce((best, pos, i) => Math.abs(pos - x) < Math.abs(positions[best] - x) ? i : best, 0);
    const point = history[index];
    guide.hidden = false;
    guide.style.left = positions[index] * 100 + '%';
    tip.style.left = positions[index] < .5 ? '6px' : 'auto';
    tip.style.right = positions[index] < .5 ? 'auto' : '6px';
    tip.textContent = [format(point[0]), ...metrics.map((m, i) => m.label + '   ' + point[i + 1] + '%')].join('\n');
  }
  area.onpointerdown = area.onpointermove = showPoint;
  area.onpointerleave = () => guide.hidden = true;
}

function detail(view) {
  scheduleRefresh(view);
  const { container, item } = view;
  const { settings, system, history, lastSuccess } = item.cardData;
  container.className = 'ssh-dashboard';
  element(container, 'style', '', dashboardCSS);
  const meta = element(container, 'div', 'ssh-row ssh-meta');
  const host = item.name === settings.host ? '' : settings.host;
  element(meta, 'span', '', [system, host, lastSuccess && '已运行 ' + item.metrics[5].value].filter(Boolean).join(' · '));
  const cadence = item.enabled ? '每 ' + settings.interval + ' 秒采集' : '已暂停采集';
  element(meta, 'span', '', cadence + (lastSuccess ? ' · 更新于 ' + clock(lastSuccess) : ''));
  if (item.sync?.lastSyncError) {
    element(container, 'div', '', '采集失败 · ' + item.sync.lastSyncError).style.color = 'var(--sm-danger)';
  }
  if (!lastSuccess) {
    element(container, 'div', 'ssh-meta', item.enabled ? '等待首次采集' : '暂无采样数据');
    return;
  }
  const metrics = item.metrics.slice(0, 3);
  const grid = element(container, 'div', 'ssh-grid');
  const peakCPU = Math.max(...history.map(p => p[1]));
  metrics.forEach((m, i) => metricCard(grid, m, colors[i], peakCPU));
  trend(container, history, metrics, settings.threshold);
  const net = element(container, 'div', 'ssh-grid ssh-net');
  for (const i of [3, 4]) {
    const box = element(net, 'div', 'ssh-box ssh-speed');
    const label = element(box, 'span', 'ssh-meta');
    element(label, 'b', '', i === 3 ? '↓ ' : '↑ ').style.color = colors[i];
    label.append(item.metrics[i].label);
    element(box, 'strong', '', item.metrics[i].value);
    if (history.length > 1) plot(box, history, [i + 1], Math.max(1, ...history.map(p => p[i + 1])));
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
