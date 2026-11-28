# Phase 1 — Stremio Desktop technical analysis

Status: analysis report only. No project code was implemented in this phase and no Stremio installation files were modified.

## 1. Objective and boundaries

StremioX should customize the **official Stremio Desktop installation on Windows**, rather than becoming an independent player or a web clone. The customization layer must preserve the real shell, local server, login flow, library, add-ons, and update mechanism.

Safety rules adopted for this analysis:

- Never modify Stremio without a verified backup and a tested restoration path.
- Never read, copy, or depend on Stremio account credentials, personal library data, or `%APPDATA%\stremio` user content.
- Never bypass application security, signing, DRM, or access controls.
- Prefer reversible, update-tolerant integration points over binary patching.
- Treat every untested command or capability as unimplemented.

## 2. Verified local installation

| Item | Verified value |
| --- | --- |
| Product | Stremio |
| Version | `4.4.181` |
| Publisher / company | `Smart Code Ltd` |
| Install root | `C:\Users\Adrien\AppData\Local\Programs\LNV\Stremio-4` |
| Main executable | `stremio.exe` |
| Uninstall registry key | `HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Stremio` |
| Uninstall string | `C:\Users\Adrien\AppData\Local\Programs\LNV\Stremio-4\Uninstall.exe` |
| Start Menu shortcut | `C:\Users\Adrien\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Stremio\Stremio.lnk` |
| Shortcut arguments | empty |

The registry entry was the reliable detection source. Standard per-user and system Program Files locations did not reveal the installation because it is installed under the `LNV` vendor directory in local app data.

Executable metadata was read without launching the application:

- `stremio.exe`: `FileVersion` and `ProductVersion` = `4.4.181`, `ProductName` = `Stremio`, `CompanyName` = `Smart Code Ltd`, `FileDescription` = `Freedom to Stream`.
- `stremio-runtime.exe`: `ProductName` = `Node.js`, `FileVersion` / Node version = `22.22.0`, `FileDescription` = `Stremio JavaScript Runtime`.

## 3. Verified architecture

Stremio Desktop 4.4.181 is **not Electron** and does not contain a Stremio `.asar` in the installation directory. Observed components:

| Component | Role |
| --- | --- |
| `stremio.exe` | Qt5 application shell / QML host |
| `Qt5*.dll`, `QtWebEngineCore.dll`, `QtWebEngineProcess.exe` | Qt WebEngine rendering stack |
| `resources\*.pak` | Chromium / QtWebEngine resources |
| `stremio-runtime.exe` | Bundled Node.js runtime |
| `server.js` | Local Stremio server, default port `11470` |
| `%APPDATA%\stremio\stremio-server` | Server/user data location; not inspected for customization purposes |

Relevant strings in `stremio.exe` include `qrc:/main.qml`, `server.js`, `stremio.asar`, `serverSum`, `asarSum`, `shellVersion`, and `QTWEBENGINE_CHROMIUM_FLAGS`. The presence of `stremio.asar` strings does **not** imply that the current installation has an accessible Stremio ASAR file; no such file was found.

`main.cpp` loads the embedded QML entrypoint with `engine->load(QUrl(QStringLiteral("qrc:/main.qml")))` and sets `QTWEBENGINE_CHROMIUM_FLAGS` internally with `--autoplay-policy=no-user-gesture-required`. An externally supplied Chromium flag value is therefore overwritten during shell startup.

## 4. Verified UI-loading flow

Evidence was taken from the exact upstream tag `v4.4.181` of `stremio-shell`, cross-checked against strings and files in the installed binary.

The shell's `getWebUrl()` argument precedence is:

1. `--webui-url=<url>` — explicit local or remote UI URL.
2. `--development` — development server.
3. `--staging` — staging server.
4. Default: `https://app.strem.io/shell-v4.4/` with `#?loginFlow=desktop`.

The default version segment is derived from the first two components of `Qt.application.version`, so `4.4.181` resolves to `shell-v4.4`.

The shell creates a `WebEngineView`, initializes a Qt WebChannel transport / `initShellComm()` bridge, and loads the selected URL. Main-frame navigation is restricted to the host of the initially loaded UI URL.

The bundled server resolves its web UI location from:

1. `--webui-location=<path-or-url>`
2. `WEBUI_LOCATION` environment variable
3. Default `https://app.strem.io/shell-v4.4/`

The server listens on port `11470`. Its CORS allowlist includes `.strem.io`, `.stremio.net`, `https://app.strem.io`, and localhost origins such as `(127.0.0.1|localhost):11470`.

## 5. Integration implications

### Preferred direction: non-invasive shell argument injection

The verified `--webui-url=` argument is the cleanest integration point found so far. A StremioX-managed launcher, shortcut, or launch wrapper could point the official shell at a StremioX-controlled local UI while still using the official server and shell.

Important constraints:

- A local UI must be self-contained or capable of proxying/using the official server endpoints under an allowed origin.
- Because navigation is restricted to the initial URL host, a local UI should keep its own origin consistent rather than redirecting to another host.
- The shell overwrites `QTWEBENGINE_CHROMIUM_FLAGS`, so remote debugging or Chromium flags cannot be relied upon without a separate, explicitly verified strategy.
- Custom UI code must be version-aware because the upstream `shell-v4.4` UI can change at any time.

### Direct installed-asset patching

No local Stremio HTML/JS asset entrypoint was found in the installed application. The `.pak` files are QtWebEngine/Chromium resources, and an initial Qt resource extraction attempt from `stremio.exe` failed with `TQSD magic not found`. Exact QML behavior was therefore verified from the matching upstream source tag, not from extracted embedded binary resources.

Direct binary or resource modification is **not** planned. It would be invasive, fragile against updates, and harder to restore safely.

### Customization-tooling analogy

The useful pattern is procedural, not structural:

1. Back up the original state.
2. Generate patched copies in a managed overlay.
3. Inject user CSS/JS at a verified entrypoint.
4. Keep the original bytes immutable.
5. Abort on version mismatch and restore from backup on failure.

StremioX should adopt the backup/overlay/restore discipline while using Stremio's actual Qt/Node architecture rather than assuming an Electron-style layout.

## 6. Update and compatibility risks

- The updater performs partial file updates and may launch a new installer on Windows. Strings and updater code reference `server.js`, `stremio.asar`, `serverSum`, `asarSum`, and `shellVersion`.
- Any shortcut or launcher modification may be overwritten by an installer or updater.

- The remote UI at `shell-v4.4` is outside the local installation and was not captured in this phase. Selectors, DOM structure, and API usage may change without a local Stremio version change.
- A local mirror of the UI may require careful handling of service-worker, asset, and API URLs.
- No runtime injection was performed or observed; the final viability of a local UI entrypoint remains to be validated.

## 7. Explicit unknowns

These are not claims of impossibility; they are simply unverified:

- Exact HTML/CSS/JS structure currently served at `https://app.strem.io/shell-v4.4/`.
- Whether `--webui-url=http://127.0.0.1:<port>/...` renders successfully end-to-end with a functional Stremio login and library.
- Whether a QtWebEngine remote-debugging port can be enabled for the installed shell.
- Whether any safe local asset override exists beyond the shell argument.
- Whether updater-added files invalidate a given overlay.
- Whether arbitrary custom JavaScript can be loaded reliably from the UI entrypoint without breaking Stremio's own module system.

## 8. Conclusions

- Detection is feasible and should start from the HKCU uninstall registry key, then validate the executable and version.
- The strongest non-invasive customization route is `--webui-url=` with a managed local UI overlay and complete restore of launcher/shortcut state.
- Binary patching and ASAR assumptions should be excluded from the architecture.
- Phase 2 should separate detection, backup/restore, compatibility checks, UI overlay generation, extension/theme management, and CLI so that each risky operation has an independent safety boundary.
- Runtime validation of the local UI route must happen before any patcher or extension API is considered implemented.

## 9. Phase 1 file/status record

- Files created in this phase: `docs/PHASE1_ANALYSIS.md`.
- Stremio installation files modified: none.
- Stremio user data/account/library touched: none.
- REA active binary target from the analysis was closed; retained evidence remained only in the REA session and was not exported as project state.
