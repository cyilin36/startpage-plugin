import { failure } from './core.mjs';

const profileName = /^[a-z][a-z0-9-]{0,47}$/;
const mailPresets = new Set(['resend', 'brevo', 'postmark']);
const signedPresets = new Set(['feishu', 'dingtalk']);
const genericPresets = new Set(['generic-json', 'generic-text']);

function invalid() {
  const { code, error } = failure('invalid-config');
  throw Object.assign(new Error(error), { code });
}

function object(value) {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function list(value) {
  if (typeof value !== 'string') invalid();
  return value.split(/[\r\n,，]+/).map(item => item.trim()).filter(Boolean);
}

export function readDeliveryConfig(settings) {
  if (!settings || !Object.hasOwn(settings, 'delivery')) return {};
  const { delivery } = settings;
  if (!object(delivery) || !Array.isArray(delivery.targets) || delivery.targets.length > 30) invalid();

  const profiles = {};
  for (const row of delivery.targets) {
    if (!object(row) || typeof row.name !== 'string' || !profileName.test(row.name) || Object.hasOwn(profiles, row.name)) invalid();
    const { preset } = row;
    const target = { preset };
    if (mailPresets.has(preset)) {
      target.token = row.token;
      target.from = row.from;
      target.to = list(row.to);
    } else if (preset !== 'push-lite') {
      target.url = row.url;
      if (signedPresets.has(preset) && row.secret !== undefined && row.secret !== '') target.secret = row.secret;
      if (genericPresets.has(preset)) {
        target.allowHosts = list(row.allowHosts);
        if (row.token !== undefined && row.token !== '') target.token = row.token;
      }
    }
    profiles[row.name] = target;
  }
  const { allowBrowser, allowInProcess, defaultProfile } = delivery;
  return { profiles, allowBrowser, allowInProcess, defaultProfile: defaultProfile === '@auto' ? undefined : defaultProfile };
}
