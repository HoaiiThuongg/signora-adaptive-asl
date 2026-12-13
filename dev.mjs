import { spawn, spawnSync } from "node:child_process";
import { access } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const host = "127.0.0.1";
const python = join(".venv", "Scripts", "python.exe");
const ai = {
  name: "ai",
  folder: join("ai", "hmi-asl-model-api"),
  port: 8001,
  module: "api.main:app",
};
const services = [
  {
    name: "Backend",
    folder: "backend",
    port: 8002,
    module: "app.main:app",
    reload: true,
  },
  ai,
  { name: "Frontend", folder: "frontend", port: 5174 },
];

function stopOnWindowsClose() {
  if (process.platform !== "win32") return Promise.resolve();

  return new Promise((resolve, reject) => {
    // The helper owns the job handle and closes it when this launcher exits.
    // Windows then terminates every process created by this launcher.
    const guard = spawn("powershell.exe", [
      "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-File", join(root, "dev-job.ps1"), "-LauncherPid", String(process.pid),
    ], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
    const lines = createInterface({ input: guard.stdout });
    guard.once("error", reject);
    guard.once("exit", (code) => reject(new Error(`Không tạo được nhóm tiến trình Signora (mã ${code}).`)));
    lines.on("line", (line) => {
      if (line.trim() !== "READY") return;
      lines.close();
      guard.stdout.destroy();
      guard.unref();
      resolve();
    });
  });
}

function checkPort(service) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", (error) => {
      const message =
        error.code === "EADDRINUSE"
          ? `Cổng ${service.port} của ${service.name} đang được sử dụng. Dừng server cũ rồi chạy lại.`
          : `Không kiểm tra được cổng ${service.port} của ${service.name}: ${error.message}`;
      reject(new Error(message, { cause: error }));
    });
    server.listen(service.port, host, () => server.close(resolve));
  });
}

const children = new Set();
let stopping = false;

function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const child of children) {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    }
  }
}

function start(service) {
  const cwd = join(root, service.folder);
  const command = service.module
    ? join(cwd, python)
    : process.env.ComSpec || "cmd.exe";
  const args = service.module
    ? [
        "-u",
        "-m",
        "uvicorn",
        service.module,
        "--host",
        host,
        "--port",
        String(service.port),
      ]
    : // Vite's project lock can outlive a Windows process and its PID may be reused.
      // The port check and Vite's strictPort still prevent another server on 5174.
      [
        "/d",
        "/c",
        "npm.cmd",
        "run",
        "dev",
        "--",
        "--host",
        host,
        "--bypass-lock",
      ];
  if (service.reload) args.push("--reload", "--reload-dir", "app");
  const env = service.module
    ? process.env
    : { ...process.env, SIGNORA_AI_URL: `http://${host}:${ai.port}` };
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  children.add(child);

  for (const output of [child.stdout, child.stderr]) {
    createInterface({ input: output }).on("line", (line) =>
      console.log(`[${service.name}] ${line}`),
    );
  }
  child.once("error", (error) => {
    console.error(`[${service.name}] ${error.message}`);
    stop(1);
  });
  child.once("close", (code, signal) => {
    children.delete(child);
    if (stopping) return;
    console.error(
      `[${service.name}] Đã thoát (${signal ?? code}). Đang dừng các server còn lại.`,
    );
    stop(1);
  });
}

try {
  for (const service of services) {
    const required = service.module
      ? python
      : join("node_modules", "vite", "package.json");
    const file = join(root, service.folder, required);
    await access(file).catch(() => {
      throw new Error(
        `Thiếu ${file}. Hãy cài thư viện cho ${service.name} trước.`,
      );
    });
    try {
      await checkPort(service);
    } catch (error) {
      if (service !== ai || error.cause?.code !== "EADDRINUSE") throw error;
      ai.port = 8003;
      await checkPort(ai);
      console.log(
        "Cổng 8001 đang bận. ai sẽ chạy trên 8003 và frontend sẽ dùng cổng này.",
      );
    }
  }

  await stopOnWindowsClose();
  process.on("SIGINT", () => stop(0));
  process.on("SIGTERM", () => stop(0));
  console.log(
    `Đang khởi động Signora tại http://${host}:5174/. Nhấn Ctrl+C hoặc đóng cửa sổ CMD để dừng cả ba server.`,
  );
  for (const service of services) start(service);
} catch (error) {
  console.error(error.message);
  stop(1);
}

