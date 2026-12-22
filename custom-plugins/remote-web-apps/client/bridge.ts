import { dashboardIconUri } from "./dashboard-icon";

// This script runs in the sandboxed HtmlFrame, before the dashboard's own script.
// All local HTTP access goes through explicit daemon RPCs, never the device's loopback.
const bridge = String.raw`
(() => {
  const pending = new Map();
  const warmRequests = new Set();
  let sequence = 0;
  const send = (message) => window.parent.postMessage(message, '*');
  // The webpage's automatic mode should follow Paseo's resolved appearance, including a
  // manual app theme override. Other media queries still use the WebView's normal behavior.
  let appearance = INITIAL_APPEARANCE;
  const mediaQueries = new Set();
  const nativeMatchMedia = window.matchMedia?.bind(window);
  if (appearance && nativeMatchMedia) {
    window.matchMedia = (query) => {
      const requested = /^\(prefers-color-scheme:\s*(dark|light)\)$/.exec(query)?.[1];
      if (!requested) return nativeMatchMedia(query);
      const media = new EventTarget();
      Object.defineProperties(media, {
        media: {value: query},
        matches: {get: () => appearance === requested},
        onchange: {value: null, writable: true},
        addListener: {value: listener => media.addEventListener('change', listener)},
        removeListener: {value: listener => media.removeEventListener('change', listener)}
      });
      mediaQueries.add(media);
      return media;
    };
  }
  window.addEventListener('message', ({data}) => {
    if (data?.channel === 'dashboard-theme') {
      if ((data.appearance !== 'dark' && data.appearance !== 'light') || data.appearance === appearance) return;
      appearance = data.appearance;
      for (const media of mediaQueries) {
        const event = new Event('change');
        Object.defineProperties(event, {matches: {value: media.matches}, media: {value: media.media}});
        media.dispatchEvent(event);
        media.onchange?.(event);
      }
      return;
    }
    if (data?.channel !== 'dashboard-response') return;
    const request = pending.get(data.id);
    if (!request) return;
    if (data.error) { pending.delete(data.id); request.cleanup(); request.reject(new Error(data.error)); return; }
    request.chunks.push(data.chunk);
    if (!data.done) return;
    pending.delete(data.id);
    request.cleanup();
    const headers = {'Content-Type': data.contentType};
    if (data.cachedAt) {
      headers['X-Paseo-Cached-At'] = String(data.cachedAt);
      window.__paseoWarmUsed = true;
    }
    request.resolve(new Response(request.chunks.join(''), {status: data.status, headers}));
  });
  window.fetch = (path, options = {}) => new Promise((resolve, reject) => {
    const id = String(++sequence);
    const signal = options.signal;
    const abort = () => { pending.delete(id); cleanup(); reject(new DOMException('Aborted', 'AbortError')); };
    const cleanup = () => signal?.removeEventListener('abort', abort);
    if (signal?.aborted) return abort();
    pending.set(id, { resolve, reject, chunks: [], cleanup });
    signal?.addEventListener('abort', abort, { once: true });
    const method = options.method ?? 'GET';
    const key = method + ' ' + String(path);
    const warm = window.__paseoUseWarmCache === true && !warmRequests.has(key);
    warmRequests.add(key);
    send({channel:'dashboard-request', id, path:String(path), method, body:options.body, warm});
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

export type DashboardAppearance = "light" | "dark";

export function dashboardAppearance(surfaceColor: string): DashboardAppearance | null {
  const match = /^#([0-9a-f]{6})$/i.exec(surfaceColor);
  if (!match) return null;
  const [red, green, blue] = match[1]!.match(/.{2}/g)!.map((channel) => parseInt(channel, 16));
  const brightness = 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  return brightness < 128 ? "dark" : "light";
}

export function prepareDashboardHtml(
  html: string,
  storage: Record<string, string>,
  appearance: DashboardAppearance | null = null,
) {
  const initial = JSON.stringify(storage).replace(/</g, "\\u003c");
  const script = `<script>${bridge.replace("INITIAL_STORAGE", () => initial).replace("INITIAL_APPEARANCE", () => JSON.stringify(appearance))}</script>`;
  // Only opt into a warm start if both upstream refresh integration points exist. If the
  // dashboard changes its implementation, normal uncached requests remain functional.
  const startup = /(^|\n)refresh\(\);(?=\r?\n)/;
  const status = "refreshStatus = '已更新 ' + new Date().toLocaleTimeString() + ' · 每 30 秒刷新';";
  const warmHtml =
    startup.test(html) && html.includes(status)
      ? html
          .replace(
            startup,
            (_, prefix) =>
              `${prefix}window.__paseoUseWarmCache = true;\nvoid refresh().finally(() => {\n  window.__paseoUseWarmCache = false;\n  if (window.__paseoWarmUsed && !document.hidden && !dataRequest) void refresh();\n});`,
          )
          .replace(
            status,
            "const cachedAt = Number(response.headers.get('X-Paseo-Cached-At'));\n    refreshStatus = cachedAt ? '缓存 ' + new Date(cachedAt).toLocaleTimeString() + ' · 正在同步' : '已更新 ' + new Date().toLocaleTimeString() + ' · 每 30 秒刷新';",
          )
      : html;
  // Installing the bridge first preserves the original page's scripts and UI.
  return warmHtml
    .replace(/<head(?:\s[^>]*)?>/i, (head) => head + script)
    .replace(/<link\b[^>]*rel=["']icon["'][^>]*>/gi, "")
    .replace(
      /(<img\b[^>]*\bsrc=)["']\/favicon\.png["']/gi,
      (_, prefix) => `${prefix}"${dashboardIconUri}"`,
    );
}
