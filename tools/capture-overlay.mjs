import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  createOverlayServer,
  DEFAULT_OVERLAY_PORT,
  DEFAULT_SOURCE_URL,
  DEFAULT_UI_BUILD,
} from "../packages/overlay/dist/index.js";

const execFileAsync = promisify(execFile);
// STREMIO_EXE is intentionally honored so capture never assumes the default install path.
const DEFAULT_EXE =
  process.env.STREMIO_EXE ??
  "C:\\Users\\Adrien\\AppData\\Local\\Programs\\LNV\\Stremio-4\\stremio.exe";
const EXECUTABLE_NAME = path.basename(DEFAULT_EXE).toLowerCase();
const CONTROL_TOKEN = randomBytes(24).toString("hex");
const CAPTURE_PATH =
  process.env.STREMIOX_CAPTURE_PATH ??
  path.resolve("docs/screenshots/phase8-overlay.png");
const PORT = DEFAULT_OVERLAY_PORT;
const URL = `http://127.0.0.1:${PORT}/`;
const WAIT_MS = Number(process.env.STREMIOX_CAPTURE_WAIT ?? 3500);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isStremioRunning() {
  if (process.platform !== "win32") return false;
  try {
    const { stdout } = await execFileAsync(
      "tasklist.exe",
      ["/FI", `IMAGENAME eq ${EXECUTABLE_NAME}`, "/NH", "/FO", "CSV"],
      { windowsHide: true },
    );
    return stdout.toLowerCase().includes(`"${EXECUTABLE_NAME}"`);
  } catch {
    return false;
  }
}

async function readWindowTitle(pid) {
  if (!pid) return "";
  const script = `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue\nif ($p) { [string]$p.MainWindowTitle } else { '' }`;
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true },
    );
    return stdout.trim();
  } catch {
    return "";
  }
}

async function captureScreen(pid, outputPath) {
  const psPath = `'${outputPath.replace(/'/g, "''")}'`;
  const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class StremioXWinApi {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@
$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
  [StremioXWinApi]::ShowWindow($p.MainWindowHandle, 3) | Out-Null
  [StremioXWinApi]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
}
Start-Sleep -Milliseconds 900
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bitmap = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bitmap.Save(${psPath}, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()
`;
  await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true,
  });
}

async function terminateTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  await execFileAsync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
    windowsHide: true,
  }).catch(() => undefined);
}

async function removeDirectoryWithRetries(target) {
  let lastError;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      await rm(target, { recursive: true, force: true });
      return;
    } catch (error) {
      lastError = error;
      await delay(500);
    }
  }
  throw lastError;
}

async function main() {
  const result = {
    status: "failed",
    capturedAt: new Date().toISOString(),
    executable: DEFAULT_EXE,
    webuiUrl: URL,
    capturePath: CAPTURE_PATH,
    windowTitle: "",
    requests: [],
    messages: [],
  };

  if (await isStremioRunning()) {
    result.messages.push("Close Stremio before capturing the overlay screenshot");
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = 1;
    return;
  }

  let tempRoot;
  let handle;
  let child;

  try {
    await stat(DEFAULT_EXE);
    await mkdir(path.dirname(CAPTURE_PATH), { recursive: true });

    tempRoot = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-capture-"));
    const dirs = {
      appData: path.join(tempRoot, "appdata"),
      localAppData: path.join(tempRoot, "localappdata"),
      userProfile: path.join(tempRoot, "userprofile"),
      appPath: path.join(tempRoot, "server-data"),
      temp: path.join(tempRoot, "temp"),
    };
    for (const directory of Object.values(dirs)) await mkdir(directory, { recursive: true });

    const sampleCss = `
/* Temporary screenshot theme: makes the StremioX injection easy to see. */
html[data-stremiox-overlay="1"] #stremiox-badge {
  background: #9a7cff !important;
  color: #0e0e13 !important;
  font-size: 13px !important;
  padding: 5px 10px !important;
  opacity: 1 !important;
}
`;
    const themeCssSource = process.env.STREMIOX_CAPTURE_CSS;
    const themeCss = themeCssSource ? await readFile(themeCssSource, "utf8") : sampleCss;
    const customCssPath = path.join(dirs.appData, "StremioX", "overlay", "custom.css");
    await mkdir(path.dirname(customCssPath), { recursive: true });
    await writeFile(customCssPath, themeCss, "utf8");

    const env = {
      ...process.env,
      APPDATA: dirs.appData,
      LOCALAPPDATA: dirs.localAppData,
      USERPROFILE: dirs.userProfile,
      APP_PATH: dirs.appPath,
      TEMP: dirs.temp,
      TMP: dirs.temp,
    };

    handle = createOverlayServer({
      host: "127.0.0.1",
      port: PORT,
      sourceUrl: DEFAULT_SOURCE_URL,
      uiBuild: DEFAULT_UI_BUILD,
      backendPort: null,
      env,
      token: CONTROL_TOKEN,
      showBadge: true,
    });
    await new Promise((resolve, reject) => {
      handle.server.once("error", reject);
      handle.server.listen(PORT, "127.0.0.1", resolve);
    });

    child = spawn(DEFAULT_EXE, [`--webui-url=${URL}`], {
      cwd: path.dirname(DEFAULT_EXE),
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: false,
    });

    let spawnError;
    child.once("error", (error) => {
      spawnError = error;
    });

    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) break;
      if (
        handle
          .getState()
          .lastRequests.some((entry) => entry.url.startsWith("/stremiox/rendered"))
      ) {
        break;
      }
      await delay(200);
    }

    await delay(WAIT_MS);
    result.windowTitle = await readWindowTitle(child.pid);
    await captureScreen(child.pid, CAPTURE_PATH);
    result.requests = handle.getState().lastRequests;
    result.status = "passed";
    result.messages.push(`Screenshot written to ${CAPTURE_PATH}`);
  } catch (error) {
    result.messages.push(error instanceof Error ? error.message : String(error));
  } finally {
    if (child) {
      await terminateTree(child);
      await delay(750);
    }
    if (handle) await handle.stop();
    if (tempRoot) {
      try {
        await removeDirectoryWithRetries(tempRoot);
      } catch (error) {
        result.messages.push(
          `Temporary cleanup warning: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.status !== "passed") process.exitCode = 1;
}

await main();
