import type { ExtensionRuntimeDescriptor } from "./types.js";

const DESCRIPTOR_PLACEHOLDER = "__STREMIOX_EXTENSION_DESCRIPTORS__";

/*
 * Security contract of the generated runtime:
 *
 * - The sandboxed iframe has an opaque origin, so `event.origin === 'null'` is
 *   required on every window message the parent accepts. Because every opaque
 *   origin serialises to the same string, a per-frame unguessable nonce and an
 *   exact `event.source === iframe.contentWindow` check are mandatory too.
 * - PostMessage target origins are explicit: the child posts to the parent's
 *   real origin, and the parent replies over a transferred MessagePort (a
 *   capability, so no wildcard targetOrigin is needed or used).
 * - Any navigation/reload (a second `load` event), protocol violation, nonce
 *   mismatch or unexpected message destroys the frame immediately.
 *
 * Escape sequences below are written for the *generated* script: a single
 * backslash before `u003c`/`u2028`/`u2029` in the emitted source, which the
 * browser's JS parser turns back into the original character inside a string
 * literal without ever exposing `</script>` or a line terminator to the HTML
 * parser.
 */
const RUNTIME_TEMPLATE = `(function () {
  'use strict';
  var descriptors = __STREMIOX_EXTENSION_DESCRIPTORS__;
  if (!descriptors.length) return;

  var EXPECTED_ORIGIN = 'null';
  var PARENT_ORIGIN = window.location.origin || (window.location.protocol + '//' + window.location.host);
  var frames = [];
  var allowedActions = { setBadgeText: 'badge', showNotice: 'notice' };

  function escapeForScript(value) {
    return value
      .replace(/</g, '\\\\u003c')
      .replace(/\\u2028/g, '\\\\u2028')
      .replace(/\\u2029/g, '\\\\u2029');
  }

  function jsonForScript(value) {
    return escapeForScript(JSON.stringify(value));
  }

  function createNonce() {
    var bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var index = 0; index < bytes.length; index += 1) {
        bytes[index] = Math.floor(Math.random() * 256);
      }
    }
    var nonce = '';
    for (var offset = 0; offset < bytes.length; offset += 1) {
      nonce += ('0' + bytes[offset].toString(16)).slice(-2);
    }
    return nonce;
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

  function destroyFrame(entry) {
    if (entry.destroyed) return;
    entry.destroyed = true;
    var index = frames.indexOf(entry);
    if (index >= 0) frames.splice(index, 1);
    if (entry.port) {
      try { entry.port.close(); } catch (error) {}
      entry.port = null;
    }
    if (entry.frame.parentNode) entry.frame.parentNode.removeChild(entry.frame);
  }

  function handleAction(entry, data) {
    if (entry.destroyed) return;
    if (!data || typeof data !== 'object' || data.source !== 'stremiox-extension') return;
    if (typeof data.nonce !== 'string' || data.nonce !== entry.nonce) {
      destroyFrame(entry);
      return;
    }
    if (data.type === 'action') applyAction(entry.extension, data.action, data.payload);
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (event.origin !== EXPECTED_ORIGIN || event.source === null) return;
    for (var index = 0; index < frames.length; index += 1) {
      var entry = frames[index];
      if (event.source !== entry.frame.contentWindow) continue;
      if (entry.destroyed || !data || typeof data !== 'object' || data.source !== 'stremiox-extension') return;
      if (typeof data.nonce !== 'string' || data.nonce !== entry.nonce) {
        destroyFrame(entry);
        return;
      }
      if (data.type === 'ready') {
        if (entry.ready || !data.port || typeof data.port.postMessage !== 'function') {
          destroyFrame(entry);
          return;
        }
        entry.ready = true;
        entry.port = data.port;
        entry.port.onmessage = function (portEvent) {
          var payload = portEvent && portEvent.data;
          if (!payload || payload.source !== 'stremiox-extension' || payload.nonce !== entry.nonce) {
            destroyFrame(entry);
            return;
          }
          handleAction(entry, payload);
        };
        entry.port.postMessage({ source: 'stremiox-parent', nonce: entry.nonce, type: 'ui-ready' });
        return;
      }
      handleAction(entry, data);
      return;
    }
  });

  function buildSandboxDocument(extension, nonce, parentOrigin) {
    var bootstrap = [
      '(function () {',
      '  var expectedNonce = ' + jsonForScript(nonce) + ';',
      '  var parentOrigin = ' + jsonForScript(parentOrigin) + ';',
      '  var permissions = ' + jsonForScript(extension.permissions) + ';',
      '  var listeners = {};',
      '  var channel = new MessageChannel();',
      '  var toParent = channel.port1;',
      '  var fromParent = channel.port2;',
      '  function allowed(name) { return permissions.indexOf(name) >= 0; }',
      '  function decodeBase64(value) {',
      '    var binary = atob(value);',
      '    var bytes = new Uint8Array(binary.length);',
      '    for (var index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);',
      '    return new TextDecoder().decode(bytes);',
      '  }',
      '  function dispatch(type, payload) {',
      '    var callbacks = listeners[type];',
      '    if (!callbacks) return;',
      '    for (var index = 0; index < callbacks.length; index += 1) callbacks[index](payload);',
      '  }',
      '  function send(action, payload) {',
      '    parent.postMessage({ source: "stremiox-extension", nonce: expectedNonce, type: "action", action: action, payload: payload }, parentOrigin);',
      '  }',
      '  var api = {',
      '    getInfo: function () { return { id: ' + jsonForScript(extension.id) + ', name: ' + jsonForScript(extension.name) + ', version: ' + jsonForScript(extension.version) + ' }; },',
      '    on: function (type, handler) {',
      '      if (typeof type !== "string" || typeof handler !== "function") return;',
      '      if (!listeners[type]) listeners[type] = [];',
      '      listeners[type].push(handler);',
      '    },',
      '    setBadgeText: function (text) {',
      '      if (allowed("badge")) send("setBadgeText", String(text));',
      '    },',
      '    showNotice: function (text) {',
      '      if (allowed("notice")) send("showNotice", String(text));',
      '    },',
      '  };',
      '  window.StremioX = Object.freeze(api);',
      '  fromParent.onmessage = function (event) {',
      '    var data = event && event.data;',
      '    if (!data || data.source !== "stremiox-parent" || data.nonce !== expectedNonce) return;',
      '    dispatch(data.type, data.payload);',
      '  };',
      '  window.addEventListener("message", function (event) {',
      '    if (event.source !== parent || event.origin !== parentOrigin) return;',
      '    var data = event.data;',
      '    if (!data || data.source !== "stremiox-parent" || data.nonce !== expectedNonce) return;',
      '    dispatch(data.type, data.payload);',
      '  });',
      '  var script = document.createElement("script");',
      '  script.textContent = decodeBase64(' + jsonForScript(extension.source) + ');',
      '  document.body.appendChild(script);',
      '  parent.postMessage({ source: "stremiox-extension", nonce: expectedNonce, type: "ready", port: toParent }, parentOrigin, [toParent]);',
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
    var nonce = createNonce();
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.display = 'none';
    iframe.srcdoc = buildSandboxDocument(extension, nonce, PARENT_ORIGIN);
    var entry = {
      frame: iframe,
      extension: extension,
      nonce: nonce,
      loaded: false,
      ready: false,
      destroyed: false,
      port: null
    };
    iframe.addEventListener('load', function () {
      if (entry.destroyed) return;
      if (entry.loaded) {
        destroyFrame(entry);
        return;
      }
      entry.loaded = true;
    });
    document.body.appendChild(iframe);
    frames.push(entry);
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
