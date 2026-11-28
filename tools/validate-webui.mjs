import { execFile, spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, stat } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const DEFAULT_EXE =
  process.env.STREMIO_EXE ??
  "C:\\Users\\Adrien\\AppData\\Local\\Programs\\LNV\\Stremio-4\\stremio.exe";
const TIMEOUT_MS = Number(process.env.STREMIOX_VALIDATE_TIMEOUT ?? 20000);
const TITLE_MARKER = "STREMIOX_WEBUI_OK";

const HTML = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <title>${TITLE_MARKER}</title>
    <style>
      html, body { background: #101014; color: #f5f5f7; font-family: sans-serif; }
      body { align-items: center; display: flex; height: 100vh; justify-content: center; margin: 0; }
      main { text-align: center; }
    </style>
  </head>
  <body>
    <main>
      <h1>StremioX WebUI validation</h1>
      <p>The official shell loaded this local page via --webui-url.</p>
    </main>
    <script>
      document.title = '${TITLE_MARKER}';
      window.stremioxValidation = true;
      window.initShellComm = function initShellComm() {
        document.title = '${TITLE_MARKER}';
        fetch('/stremiox-rendered?title=' + encodeURIComponent(document.title), { cache: 'no-store' });
        return true;
      };
    </script>
  </body>
</html>
`;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isStremioRunning() {
  if (process.platform !== "win32") return false;
  try {
    const { stdout } = await execFileAsync(
      "tasklist.exe",
      ["/FI", "IMAGENAME eq stremio.exe", "/NH", "/FO", "CSV"],
      { windowsHide: true },
    );
    return stdout.toLowerCase().includes('"stremio.exe"');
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

async function main() {
  const exe = process.env.STREMIO_EXE ?? DEFAULT_EXE;
  const result = {
    status: "failed",
    checkedAt: new Date().toISOString(),
    executable: exe,
    webuiUrl: null,
    requestCount: 0,
    requests: [],
    windowTitle: "",
    childExitCode: null,
    stdoutTail: "",
    stderrTail: "",
    messages: [],
  };

  let tempRoot;
  let server;
  let child;

  try {
    await stat(exe);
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
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "stremiox-webui-validate-"));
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

    server = http.createServer((req, res) => {
      result.requests.push({ method: req.method, url: req.url ?? "" });
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(HTML);
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Could not determine local validation port");
    }
    const url = `http://127.0.0.1:${address.port}/`;
    result.webuiUrl = url;

    const env = {
      ...process.env,
      APPDATA: directories.appData,
      LOCALAPPDATA: directories.localAppData,
      USERPROFILE: directories.userProfile,
      APP_PATH: directories.appPath,
      TEMP: directories.temp,
      TMP: directories.temp,
    };

    child = spawn(exe, [`--webui-url=${url}`], {
      cwd: path.dirname(exe),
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
      if (result.requests.length > 0) {
        result.windowTitle = await readWindowTitle(child.pid);
        if (result.windowTitle.includes(TITLE_MARKER)) break;
      }
      await delay(250);
    }

    result.requestCount = result.requests.length;
    result.childExitCode = child.exitCode;
    const rendered = result.requests.some(
      (request) => request.url?.startsWith("/stremiox-rendered"),
    );

    if (result.requestCount > 0 && rendered) {
      result.status = "passed";
      result.messages.push(
        "The official shell loaded the local page and executed its injected initShellComm hook",
      );
    } else if (result.requestCount > 0) {
      result.status = "partial";
      result.messages.push(
        "The local page was requested, but the injected initShellComm hook did not report back",
      );
    } else {
      result.messages.push("The official shell did not request the local validation URL");
    }
  } catch (error) {
    result.messages.push(error instanceof Error ? error.message : String(error));
  } finally {
    if (child) await terminateTree(child);
    if (server) {
      await new Promise((resolve) => server.close(resolve)).catch(() => undefined);
    }
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.status === "passed" ? 0 : 1;
}

await main();
