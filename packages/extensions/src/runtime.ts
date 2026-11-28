import type { ExtensionRuntimeDescriptor } from "./types.js";

const DESCRIPTOR_PLACEHOLDER = "__STREMIOX_EXTENSION_DESCRIPTORS__";

const RUNTIME_TEMPLATE = `(function () {
  'use strict';
  var descriptors = __STREMIOX_EXTENSION_DESCRIPTORS__;
  if (!descriptors.length) return;

  var frames = [];
  var allowedActions = { setBadgeText: 'badge', showNotice: 'notice' };

  function jsonForScript(value) {
    return JSON.stringify(value).replace(/</g, '\\\\u003c');
  }

  function badgeElement() {
    var element = document.getElementById('stremiox-badge');
    if (!element) {
      element = document.createElement('div');
      element.id = 'stremiox-badge';
      document.body.appendChild(element);
    }
    return element;
  }

  function showNotice(text) {
    var element = document.createElement('div');
    element.className = 'stremiox-extension-notice';
    element.textContent = text;
    element.style.cssText = 'position:fixed;z-index:2147482990;right:12px;top:12px;max-width:320px;padding:8px 12px;border-radius:6px;background:rgba(17,17,22,.92);color:#f5f2ff;font:500 12px/1.5 sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.4)';
    document.body.appendChild(element);
    setTimeout(function () {
      if (element.parentNode) element.parentNode.removeChild(element);
    }, 5000);
  }

  function applyAction(extension, action, payload) {
    if (allowedActions[action] !== undefined) {
      if (extension.permissions.indexOf(allowedActions[action]) < 0) return;
    } else {
      return;
    }
    var message = typeof payload === 'string' ? payload : '';
    if (action === 'setBadgeText') {
      badgeElement().textContent = message.slice(0, 40);
    } else if (action === 'showNotice') {
      showNotice(message.slice(0, 160));
    }
  }

  window.addEventListener('message', function (event) {
    for (var index = 0; index < frames.length; index += 1) {
      var entry = frames[index];
      if (event.source !== entry.frame.contentWindow) continue;
      var data = event.data;
      if (!data || data.source !== 'stremiox-extension') return;
      if (data.type === 'action') applyAction(entry.extension, data.action, data.payload);
      return;
    }
  });

  function buildSandboxDocument(extension) {
    var bootstrap = [
      '(function () {',
      '  var permissions = ' + JSON.stringify(extension.permissions) + ';',
      '  function allowed(name) { return permissions.indexOf(name) >= 0; }',
      '  function decodeBase64(value) {',
      '    var binary = atob(value);',
      '    var bytes = new Uint8Array(binary.length);',
      '    for (var index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);',
      '    return new TextDecoder().decode(bytes);',
      '  }',
      '  function send(action, payload) {',
      '    parent.postMessage({ source: "stremiox-extension", type: "action", action: action, payload: payload }, "*");',
      '  }',
      '  var api = {',
      '    getInfo: function () { return { id: ' + JSON.stringify(extension.id) + ', name: ' + jsonForScript(extension.name) + ', version: ' + JSON.stringify(extension.version) + ' }; },',
      '    on: function (type, handler) {',
      '      window.addEventListener("message", function (event) {',
      '        if (event.source !== parent || !event.data || event.data.source !== "stremiox-parent") return;',
      '        if (event.data.type === type && typeof handler === "function") handler(event.data.payload);',
      '      });',
      '    },',
      '    setBadgeText: function (text) {',
      '      if (allowed("badge")) send("setBadgeText", String(text));',
      '    },',
      '    showNotice: function (text) {',
      '      if (allowed("notice")) send("showNotice", String(text));',
      '    }',
      '  };',
      '  window.StremioX = Object.freeze(api);',
      '  var script = document.createElement("script");',
      '  script.textContent = decodeBase64(' + JSON.stringify(extension.source) + ');',
      '  document.body.appendChild(script);',
      '  parent.postMessage({ source: "stremiox-extension", type: "ready" }, "*");',
      '})();'
    ].join('\\n');

    return [
      '<!doctype html><html><head>',
      '<meta http-equiv="Content-Security-Policy" content="default-src \\'none\\'; script-src \\'unsafe-inline\\'; connect-src \\'none\\'; img-src \\'none\\'; style-src \\'unsafe-inline\\'; form-action \\'none\\'; base-uri \\'none\\'; object-src \\'none\\'; frame-src \\'none\\'">',
      '</head><body><script>',
      bootstrap,
      '</script></body></html>'
    ].join('');
  }

  function start(extension) {
    var iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.display = 'none';
    iframe.srcdoc = buildSandboxDocument(extension);
    iframe.addEventListener('load', function () {
      iframe.contentWindow.postMessage({ source: 'stremiox-parent', type: 'ui-ready' }, '*');
    });
    document.body.appendChild(iframe);
    frames.push({ frame: iframe, extension: extension });
  }

  function startAll() {
    if (!document.body) return;
    for (var index = 0; index < descriptors.length; index += 1) start(descriptors[index]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startAll);
  } else {
    startAll();
  }
})();
`;

export function buildExtensionRuntime(
  descriptors: readonly ExtensionRuntimeDescriptor[],
): string {
  if (descriptors.length === 0) return "";
  const encoded = JSON.stringify(descriptors)
    .replace(/</g, () => "\\u003c")
    .replace(/\u2028/g, () => "\\u2028")
    .replace(/\u2029/g, () => "\\u2029");
  return RUNTIME_TEMPLATE.replace(DESCRIPTOR_PLACEHOLDER, () => encoded);
}
