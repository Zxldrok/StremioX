# Phase 6 — `--webui-url` runtime validation

Status: validation passed for the shell argument itself. Full local UI functionality remains unverified.

## 1. What was tested

A temporary local HTTP server served a minimal self-contained page. The official `stremio.exe` was launched with:

```text
--webui-url=http://127.0.0.1:<generated-port>/
```

The launch used an isolated environment:

- `APPDATA` → temporary directory
- `LOCALAPPDATA` → temporary directory
- `USERPROFILE` → temporary directory
- `APP_PATH` → temporary Stremio server data directory
- `TEMP` / `TMP` → temporary directory

Only the launched process tree was terminated afterward.

## 2. Verified result

Validation command:

```powershell
node tools\validate-webui.mjs
```

Result:

```json
{
  "status": "passed",
  "requestCount": 3,
  "requests": [
    { "method": "GET", "url": "/" },
    { "method": "GET", "url": "/stremiox-rendered?title=STREMIOX_WEBUI_OK" },
    { "method": "GET", "url": "/favicon.ico" }
  ],
  "windowTitle": "Stremio - Freedom to Stream"
}
```

Interpretation:

- The official shell honored `--webui-url=` and requested the local page.
- JavaScript in the local page executed in the renderer: the page reported back through `/stremiox-rendered`.
- The Qt window title stays `Stremio - Freedom to Stream`; it is not a reliable signal for page identity.

## 3. Important shell behavior discovered

Exact upstream `main.qml` at tag `v4.4.181` shows that the shell injects this into every loaded UI page:

```js
try { initShellComm() } catch (e) { ... }
```

A local UI page **must define `window.initShellComm`**, or the shell shows an error dialog stating that the UI could not be loaded. The validation page defined a no-op hook that reported back to the local server, which is why the run passed.

`main.qml` also starts `server.js` with all shell arguments:

```js
[applicationDirPath + "/server.js"].concat(Qt.application.arguments.slice(1))
```

Therefore `--webui-url=` is also passed to the server, which ignores it.

## 4. Verified remote UI entrypoint

The current `https://app.strem.io/shell-v4.4/` HTML is an AngularJS application. Relevant entrypoint tags:

```html
<link rel="stylesheet" href="blob.css?ver=d81e11">
<script src="blob.js?ver=d81e11"></script>
```

It also uses relative `images/...` assets. A practical local overlay would need to mirror or proxy `blob.js`, `blob.css`, and `images/`, then patch the HTML to add StremioX CSS/JS after those tags. This is the first confirmed Spicetify-like injection point.

## 5. CORS / origin constraint

`server.js` serves `/` by redirecting to `webUILocation` with a `streamingServer` query parameter. Its CORS allowlist includes localhost origins on port `11470`, but not arbitrary local ports.

Consequences:

- A minimal diagnostic page on a random local port works for proving `--webui-url` support.
- A full local UI on a random port cannot assume it can call the Stremio server API directly.
- A real overlay should either:
  1. serve from an origin allowed by the server, or
  2. use a local same-origin proxy in front of the Stremio server, or
  3. keep the official remote UI origin and inject only CSS/JS through a verified entrypoint.

This constraint is not yet solved; no patch strategy has been implemented.

## 6. Safety record

- No Stremio installation file was modified.
- No real Stremio user data was read or written; server data was redirected with `APP_PATH`.
- No account, credential, library, or media-cache content was accessed.
- The validation process was isolated and terminated by its own PID tree.
- `tasklist` confirmed no `stremio.exe` remained afterward.

## 7. Files created

- `tools/validate-webui.mjs`
- Root `package.json` script: `validate:webui`
- This report: `docs/PHASE6_RUNTIME_VALIDATION.md`
