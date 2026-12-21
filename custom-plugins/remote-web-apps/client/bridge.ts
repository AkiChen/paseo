import { dashboardIconUri } from "./dashboard-icon";

// This script runs in the sandboxed HtmlFrame, before the dashboard's own script.
// All local HTTP access goes through explicit daemon RPCs, never the device's loopback.
const bridge = String.raw`
(() => {
  const pending = new Map();
  let sequence = 0;
  const send = (message) => window.parent.postMessage(message, '*');
  window.addEventListener('message', ({data}) => {
    if (data?.channel !== 'dashboard-response') return;
    const request = pending.get(data.id);
    if (!request) return;
    if (data.error) { pending.delete(data.id); request.cleanup(); request.reject(new Error(data.error)); return; }
    request.chunks.push(data.chunk);
    if (!data.done) return;
    pending.delete(data.id);
    request.cleanup();
    request.resolve(new Response(request.chunks.join(''), {
      status: data.status, headers: {'Content-Type': data.contentType}
    }));
  });
  window.fetch = (path, options = {}) => new Promise((resolve, reject) => {
    const id = String(++sequence);
    const signal = options.signal;
    const abort = () => { pending.delete(id); cleanup(); reject(new DOMException('Aborted', 'AbortError')); };
    const cleanup = () => signal?.removeEventListener('abort', abort);
    if (signal?.aborted) return abort();
    pending.set(id, { resolve, reject, chunks: [], cleanup });
    signal?.addEventListener('abort', abort, { once: true });
    send({channel:'dashboard-request', id, path:String(path), method:options.method ?? 'GET', body:options.body});
  });
  window.open = (path) => {
    const match = /^\/runs\/console\?job_id=(dlc[a-z0-9]{8,40})$/.exec(String(path));
    if (match) send({channel:'dashboard-console', jobId:match[1]});
    return null;
  };
  // HtmlFrame prohibits browser form submission. Dispatch the dashboard's own
  // submit handlers without initiating a navigation or weakening the sandbox.
  const dashboardForm = (form) => form?.id === 'alias-form' || form?.id === 'add-run';
  const submitForm = (form, button) => {
    if (!button.disabled && form.reportValidity()) {
      form.dispatchEvent(new Event('submit', {bubbles:true, cancelable:true}));
    }
  };
  document.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button[type="submit"]') : null;
    if (!button || !dashboardForm(button.form)) return;
    event.preventDefault();
    submitForm(button.form, button);
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || !(event.target instanceof HTMLInputElement)) return;
    const form = event.target.form;
    if (!dashboardForm(form)) return;
    const button = form.querySelector('button[type="submit"]');
    if (!button) return;
    event.preventDefault();
    if (!event.repeat) submitForm(form, button);
  }, true);
  const storage = Object.assign(Object.create(null), INITIAL_STORAGE);
  Object.defineProperties(storage, {
    length: {get: () => Object.keys(storage).length},
    key: {value: index => Object.keys(storage)[index] ?? null},
    getItem: {value: key => Object.hasOwn(storage, key) ? storage[key] : null},
    setItem: {value: (key, value) => {
      key = String(key); value = String(value);
      storage[key] = value;
      send({channel:'dashboard-storage', key, value});
    }},
    removeItem: {value: key => {
      key = String(key); delete storage[key];
      send({channel:'dashboard-storage', key, value:null});
    }},
    clear: {value: () => Object.keys(storage).forEach(key => storage.removeItem(key))}
  });
  Object.defineProperty(window, 'localStorage', {value:storage, configurable:true});
})();`;

export function prepareDashboardHtml(html: string, storage: Record<string, string>) {
  const initial = JSON.stringify(storage).replace(/</g, "\\u003c");
  const script = `<script>${bridge.replace("INITIAL_STORAGE", () => initial)}</script>`;
  // Installing the bridge first preserves the original page's scripts and UI.
  return html
    .replace(/<head(?:\s[^>]*)?>/i, (head) => head + script)
    .replace(/<link\b[^>]*rel=["']icon["'][^>]*>/gi, "")
    .replace(
      /(<img\b[^>]*\bsrc=)["']\/favicon\.png["']/gi,
      (_, prefix) => `${prefix}"${dashboardIconUri}"`,
    );
}
