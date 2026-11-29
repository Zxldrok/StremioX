# Phase 8 — local UI overlay and loopback proxy

Status: implemented and verified against the installed Stremio Desktop `4.4.181`.

## 1. Scope

This phase adds a local HTTP overlay that is loaded by the **official Stremio shell** through `--webui-url=`. It does not patch, replace, or extract any Stremio installation file.

The overlay:

- serves the official `shell-v4.4` HTML with a pinned UI build (`d81e11`);
- caches official assets under `%APPDATA%\StremioX\overlay\cache`;
- injects StremioX CSS/JS after the official asset tags;
- proxies all other requests to the real loopback Stremio server;
- exposes token-protected control endpoints for start/status/stop.

Themes, sandboxed local extensions, and a local/offline marketplace are implemented in later phases. `doctor` and global update checks remain unimplemented.

## 2. Request flow

```text
stremio.exe --webui-url=http://127.0.0.1:11470/
        |
        v
overlay 127.0.0.1:11470
  |-- /                -> redirects with streamingServer=http://127.0.0.1:11470/
  |-- /blob.js?ver=d81e11, /blob.css?ver=d81e11, /images/*, /favicon.ico
  |                     -> official app.strem.io asset, SHA-256 cached
  |-- /stremiox/*       -> health, shutdown, rendered marker, CSS/JS injection
  `-- everything else  -> Stremio server on loopback
```

The root redirect adds the `streamingServer` query parameter expected by the official UI. The overlay deliberately does **not** replace `window.initShellComm`; the official `blob.js` still defines it and consumes the Qt WebChannel transport injected by the shell.

## 3. Port and CORS strategy

Stremio's bundled `server.js` starts on port `11470` and can increment through `11474` on bind errors. Its CORS allowlist accepts origins such as `http://127.0.0.1:11470`, so keeping the overlay origin on that exact address avoids cross-origin changes.

On Windows, a specific `127.0.0.1:11470` listener and a general `0.0.0.0:11470` listener can coexist. End-to-end diagnostics confirmed both sockets at once:

```text
TCP    0.0.0.0:11470       LISTENING   <stremio server pid>
TCP    127.0.0.1:11470     LISTENING   <overlay pid>
```

Therefore the overlay resolves the backend through these loopback targets, in order:

1. `127.0.0.2:11470` — reaches Stremio's `0.0.0.0:11470` listener without leaving the host;
2. `127.0.0.1:11471`–`11474` and `127.0.0.2:11471`–`11474` — fallback ports.

Each discovered target is verified with a harmless `GET /` request. A target is accepted only when it returns a redirect whose `Location` contains `streamingServer=`. An explicit `--backend-port` skips port scanning but is still signature-verified before use.

The proxy's self-loop guard compares host **and** port: the legitimate `127.0.0.1:11470` → `127.0.0.2:11470` path is allowed, while a target on the overlay's own host and port (or any loopback target when the overlay binds a wildcard address) is refused with `502 stremiox-backend-self-loop`.

## 4. Cache and customization layout

```text
%APPDATA%\StremioX\
  overlay\
    overlay-state.json   port, token, source, UI build, backend config
    cache\<hash>.bin     cached upstream asset bytes
    cache\<hash>.json    source URL, content type, SHA-256, size, fetch time
    custom.css           optional user CSS
    custom.js            optional user JS
  logs\
    overlay.log          detached daemon stdout/stderr
```

Only known official paths are fetched: `/`, `blob.js?ver=<build>`, `blob.css?ver=<build>`, `/images/*`, and `/favicon.ico`. Source URLs are HTTPS-only by default (plain HTTP only via an explicit local-test opt-in), credentials and redirects are rejected, and fetches are byte/quota limited, hash-verified, and single-flight. If upstream fetch fails and a valid cache entry exists, the stale copy is served. `immutable` cache headers are used only when the `ver` value is a pinned hash.

The default injection adds a small `STREMIOX` badge and reports `/stremiox/rendered` so validation can confirm JavaScript execution. `custom.css` and `custom.js` are appended after that marker.

## 5. CLI

```powershell
pnpm cli -- overlay start [--port 11470] [--backend-port 11471] [--source <url>] [--ui-build <id>] [--json]
pnpm cli -- overlay status [--json]
pnpm cli -- overlay stop [--json]
pnpm validate:overlay
```

`overlay start` refuses to run while `stremio.exe` or `stremio-runtime.exe` is active. It spawns a detached local server, persists the child PID, polls `/stremiox/health` using a generated token and schema check, kills an orphan on timeout, and serializes start/stop. Every `/stremiox/*` control and injection endpoint requires that token (header or query); health is GET-only. `overlay stop` posts to `/stremiox/shutdown` with the token, flushes the response, and clears the state file only after the port stops responding.

`overlay serve` is the internal foreground command used by `start`; it is not intended for direct user invocation.

## 6. Implemented files

- `packages/overlay/src/server.ts` — routing, redirect, HTML patching, health/shutdown, injection.
- `packages/overlay/src/assets.ts` — source URL validation, asset allowlist, SHA-256 cache, stale fallback.
- `packages/overlay/src/patch.ts` — injects CSS/JS after official asset tags.
- `packages/overlay/src/backend.ts` — loopback target discovery and verification.
- `packages/overlay/src/proxy.ts` — streams non-UI requests to the verified backend.
- `packages/overlay/src/customization.ts` — default badge plus optional `custom.css` / `custom.js`.
- `packages/overlay/src/daemon.ts` — detached start, token state, status, safe shutdown.
- `packages/cli/src/index.ts` — `overlay start`, `overlay status`, `overlay stop`, `overlay serve`.
- `tools/validate-overlay.mjs` — end-to-end official-shell validation.

## 7. Verification evidence

Repository checks at this phase were `pnpm install`, `pnpm build`, `pnpm typecheck`, and `pnpm test` (23/23 at that time). The final suite after the P0 hardening and Marketplace is:

```text
pnpm install --frozen-lockfile -> ok
pnpm build                     -> ok
pnpm typecheck                 -> ok
pnpm test                      -> 85 tests, 82 passed, 3 skipped (Windows symlink EPERM)
```

Overlay tests: 13/13, including token denial, header stripping, backend timeout/error, backend signature/coalescing, cache hash/quota/single-flight, and both self-loop cases (same host+port rejected; distinct loopback alias on the same port allowed).

Isolated CLI smoke test (temporary `APPDATA`, port `11479`):

```text
START=ok PORT=11479
STATUS=ok RUNNING=running
STOP=ok STOPPED=True
STATUS_AFTER=error
```

`pnpm validate:overlay` launched the real `stremio.exe` with an isolated `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, `APP_PATH`, `TEMP`, and `TMP`. Key result values:

```json
{
  "status": "passed",
  "uiBuild": "d81e11",
  "patchedHtmlChecks": {
    "status": 200,
    "hasOfficialScript": true,
    "hasOfficialStyle": true,
    "hasInjectedCss": true,
    "hasInjectedJs": true,
    "hasStreamingServer": true
  },
  "checks": {
    "htmlRequested": true,
    "scriptRequested": true,
    "styleRequested": true,
    "injectedCssRequested": true,
    "injectedJsRequested": true,
    "injectionReported": true,
    "proxyUsed": true,
    "backendDetected": true,
    "proxySettingsOk": true
  },
  "activeBackendHost": "127.0.0.2",
  "activeBackendPort": 11470,
  "proxyChecks": { "settingsStatus": 200 },
  "healthTokenOk": true,
  "windowTitle": "Stremio - Freedom to Stream"
}
```

Re-verified on 2026-11-29 after the security hardening: `pnpm validate:overlay` returned `status: passed` with `proxySettingsOk: true`, `settingsStatus: 200`, `healthTokenOk: true`, and no `stremio.exe` left running. This confirms the host+port self-loop fix did not break the real `127.0.0.1:11470` → `127.0.0.2:11470` path.

The request log confirms `/blob.js?ver=d81e11`, `/blob.css?ver=d81e11`, `/stremiox/inject.css`, `/stremiox/inject.js`, and `/stremiox/rendered?marker=overlay-js`. The official shell window title confirms that the page rendered.

## 8. Safety boundaries

- No Stremio installation file or real shortcut was modified in this phase.
- No real Stremio account, library, settings, cache, or credential data was read. Validation used temporary directories only.
- The overlay listens solely on `127.0.0.1`; backend connections stay inside loopback addresses.
- The proxy streams official UI traffic but does not inspect or persist account/library payloads.
- Every `/stremiox/*` control and injection endpoint requires a token generated per overlay start; health is GET-only and schema-validated.
- The proxy forwards only an allowlist of headers, dropping cookies, authorization, origin/referrer, forwarding headers, and the overlay token; request/response timeouts prevent hung clients.
- A non-loopback bind requires an explicit opt-in; by default the overlay listens only on `127.0.0.1`.
- Closing Stremio is required before `overlay start`; validation terminates only the process tree it spawned.

## 9. Screenshots

Both captures were taken with `tools/capture-overlay.mjs` against the real shell in an isolated environment. They use demo `custom.css` content so the injection is easy to see.

![StremioX badge preview](screenshots/phase8-overlay.png)

![StremioX theme preview](screenshots/phase8-theme-preview.png)

The reusable demo theme is `screenshots/theme-preview.css`. Regenerate the themed capture with:

```powershell
$env:STREMIOX_CAPTURE_CSS = (Resolve-Path docs\screenshots\theme-preview.css)
$env:STREMIOX_CAPTURE_PATH = (Join-Path (Get-Location) 'docs\screenshots\phase8-theme-preview.png')
node tools\capture-overlay.mjs
```

## 10. Next step

Themes are implemented in `docs/PHASE9_THEMES.md`, sandboxed local extensions in `docs/PHASE10_EXTENSIONS.md`, and the local/offline marketplace in `docs/PHASE11_MARKETPLACE.md`. The remaining step is `doctor` and global update checks.
