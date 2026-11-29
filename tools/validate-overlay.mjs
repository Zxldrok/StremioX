import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import net from "node:net";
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
// STREMIO_EXE is intentionally honored so validation never assumes the default install path.
const DEFAULT_EXE =
  process.env.STREMIO_EXE ??
  "C:\\Users\\Adrien\\AppData\\Local\\Programs\\LNV\\Stremio-4\\stremio.exe";
const EXECUTABLE_NAME = path.basename(DEFAULT_EXE).toLowerCase();
const CONTROL_TOKEN = randomBytes(24).toString("hex");
const TIMEOUT_MS = Number(process.env.STREMIOX_OVERLAY_TIMEOUT ?? 60000);
const PORT = DEFAULT_OVERLAY_PORT;
const URL = `http://127.0.0.1:${PORT}/`;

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
  if (process.platform !== "win32" || !pid) return "";
  const script = `
$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
if ($p) { [string]$p.MainWindowTitle } else { '' }
`;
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

async function terminateTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    await execFileAsync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
    }).catch(() => undefined);
  } else {
    child.kill("SIGTERM");
  }
}

async function probeTcp(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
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
    checkedAt: new Date().toISOString(),
    executable: DEFAULT_EXE,
    webuiUrl: URL,
    uiBuild: DEFAULT_UI_BUILD,
    timeoutMs: TIMEOUT_MS,
    patchedHtmlChecks: {},
    runtimeState: null,
    requests: [],
    windowTitle: "",
    childExitCode: null,
    stdoutTail: "",
    stderrTail: "",
    messages: [],
    checks: {},
    healthTokenOk: false,
    backendProbe: {},
    proxyChecks: {},
    listeningSockets: [],
  };

  let tempRoot;
  let handle;
  let child;

  try {
    await stat(DEFAULT_EXE);
  } catch (error) {
    result.messages.push(`Executable not found: ${error.message}`);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = 1;
    return;
  }

  if (await isStremioRunning()) {
    result.messages.push("Close all Stremio instances before running this validation");
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = 1;
    return;
  }

  try {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-validate-"));
    const directories = {
      appData: path.join(tempRoot, "appdata"),
      localAppData: path.join(tempRoot, "localappdata"),
      userProfile: path.join(tempRoot, "userprofile"),
      appPath: path.join(tempRoot, "server-data"),
      temp: path.join(tempRoot, "temp"),
    };
    for (const directory of Object.values(directories)) {
      await mkdir(directory, { recursive: true });
    }

    const env = {
      ...process.env,
      APPDATA: directories.appData,
      LOCALAPPDATA: directories.localAppData,
      USERPROFILE: directories.userProfile,
      APP_PATH: directories.appPath,
      TEMP: directories.temp,
      TMP: directories.temp,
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

    const healthResponse = await fetch(`${URL}stremiox/health`, {
      headers: { "x-stremiox-token": CONTROL_TOKEN },
      signal: AbortSignal.timeout(5000),
    });
    result.healthTokenOk = healthResponse.status === 200;
    if (!result.healthTokenOk) throw new Error("Token-authenticated health check failed");

    const patchedUrl = `${URL}?streamingServer=${encodeURIComponent(URL)}`;
    const patchedResponse = await fetch(patchedUrl, { signal: AbortSignal.timeout(45000) });
    const patchedHtml = await patchedResponse.text();
    result.patchedHtmlChecks = {
      status: patchedResponse.status,
      hasOfficialScript: patchedHtml.includes(`blob.js?ver=${DEFAULT_UI_BUILD}`),
      hasOfficialStyle: patchedHtml.includes(`blob.css?ver=${DEFAULT_UI_BUILD}`),
      hasInjectedCss: patchedHtml.includes("/stremiox/inject.css"),
      hasInjectedJs: patchedHtml.includes("/stremiox/inject.js"),
      hasStreamingServer: patchedHtml.includes(URL.slice(0, -1)),
    };

    if (
      patchedResponse.status !== 200 ||
      !result.patchedHtmlChecks.hasOfficialScript ||
      !result.patchedHtmlChecks.hasInjectedCss ||
      !result.patchedHtmlChecks.hasInjectedJs
    ) {
      throw new Error("Patched shell HTML failed verification");
    }

    child = spawn(DEFAULT_EXE, [`--webui-url=${URL}`], {
      cwd: path.dirname(DEFAULT_EXE),
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: false,
    });

    let spawnError;
    child.on("error", (error) => {
      spawnError = error;
    });
    child.stdout.on("data", (chunk) => {
      result.stdoutTail = `${result.stdoutTail}${chunk.toString()}`.slice(-2000);
    });
    child.stderr.on("data", (chunk) => {
      result.stderrTail = `${result.stderrTail}${chunk.toString()}`.slice(-2000);
    });

    const deadline = Date.now() + TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) break;
      const state = handle.getState();
      if (
        state.lastRequests.some((entry) => entry.url.startsWith("/stremiox/rendered")) &&
        state.lastRequests.some((entry) => entry.url.includes("blob.js"))
      ) {
        break;
      }
      result.windowTitle = await readWindowTitle(child.pid);
      await delay(250);
    }

    await delay(1500);

    result.backendProbe = {
      ipv4: Object.fromEntries(
        await Promise.all(
          [11470, 11471, 11472, 11473, 11474].map(async (port) => [
            String(port),
            await probeTcp("127.0.0.1", port),
          ]),
        ),
      ),
      alias127002: Object.fromEntries(
        await Promise.all(
          [11470, 11471, 11472, 11473, 11474].map(async (port) => [
            String(port),
            await probeTcp("127.0.0.2", port),
          ]),
        ),
      ),
      ipv6Loopback: Object.fromEntries(
        await Promise.all(
          [11470, 11471, 11472, 11473, 11474].map(async (port) => [
            String(port),
            await probeTcp("::1", port),
          ]),
        ),
      ),
    };

    try {
      const settingsResponse = await fetch(`${URL}settings`, {
        signal: AbortSignal.timeout(20000),
      });
      result.proxyChecks = {
        settingsStatus: settingsResponse.status,
        bodyTail: (await settingsResponse.text()).slice(0, 300),
      };
    } catch (error) {
      result.proxyChecks = {
        error: error instanceof Error ? error.message : String(error),
      };
    }

    try {
      const { stdout } = await execFileAsync("netstat.exe", ["-ano", "-p", "tcp"], {
        windowsHide: true,
      });
      result.listeningSockets = stdout
        .split(/\r?\n/)
        .filter((line) => /:1147\d\b/.test(line) && /LISTENING/i.test(line))
        .map((line) => line.trim());
    } catch (error) {
      result.listeningSockets = [
        `netstat failed: ${error instanceof Error ? error.message : String(error)}`,
      ];
    }

    result.runtimeState = handle.getState();
    result.requests = result.runtimeState.lastRequests;
    result.childExitCode = child.exitCode;

    const urls = result.requests.map((entry) => entry.url);
    const checks = {
      htmlRequested: urls.some((entry) => entry === "/" || entry.startsWith("/?")),
      scriptRequested: urls.some((entry) => entry.startsWith("/blob.js")),
      styleRequested: urls.some((entry) => entry.startsWith("/blob.css")),
      injectedCssRequested: urls.some((entry) => entry.startsWith("/stremiox/inject.css")),
      injectedJsRequested: urls.some((entry) => entry.startsWith("/stremiox/inject.js")),
      injectionReported: urls.some((entry) => entry.startsWith("/stremiox/rendered")),
      proxyUsed: result.requests.some((entry) => entry.kind === "proxy"),
      backendDetected: result.runtimeState.activeBackendPort !== null,
      proxySettingsOk: result.proxyChecks.settingsStatus === 200,
    };
    result.checks = checks;

    const coreChecks = [
      checks.htmlRequested,
      checks.scriptRequested,
      checks.styleRequested,
      checks.injectedCssRequested,
      checks.injectedJsRequested,
      checks.injectionReported,
      checks.backendDetected,
      checks.proxyUsed,
      checks.proxySettingsOk,
    ];
    if (coreChecks.every(Boolean)) {
      result.status = "passed";
      result.messages.push(
        "The official shell loaded the local overlay, official assets, and StremioX injection",
      );
    } else {
      result.messages.push("The overlay loaded partially; review checks and requests");
    }
  } catch (error) {
    result.messages.push(error instanceof Error ? error.message : String(error));
  } finally {
    if (child) {
      await terminateTree(child);
      await delay(750);
    }
    if (handle) {
      await fetch(`${URL}stremiox/shutdown`, {
        method: "POST",
        headers: { "x-stremiox-token": CONTROL_TOKEN },
        signal: AbortSignal.timeout(3000),
      }).catch(() => undefined);
      await handle.stop();
    }
    if (tempRoot) {
      try {
        await removeDirectoryWithRetries(tempRoot);
      } catch (error) {
        result.messages.push(
          `Temporary directory cleanup warning: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.status !== "passed") process.exitCode = 1;
}

await main();
