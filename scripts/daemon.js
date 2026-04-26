#!/usr/bin/env node
/**
 * MCP Proxy Manager - Standalone Daemon
 *
 * Runs the sidecar proxy without the Tauri GUI.
 * This is the "light mode" - only the Node.js sidecar runs,
 * reducing memory from ~226MB to ~90MB.
 *
 * Usage:
 *   node scripts/daemon.js [port]
 *
 * The port file is written to the same location as the Tauri app
 * so the GUI can reconnect on relaunch.
 */

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const os = require("os");

function getConfigDir() {
  const platform = os.platform();
  let configDir;
  if (platform === "darwin") {
    configDir = path.join(os.homedir(), "Library", "Application Support");
  } else if (platform === "win32") {
    configDir = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  } else {
    configDir = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  }
  return path.join(configDir, "mcp-proxy-manager");
}

const CONFIG_DIR = getConfigDir();
const PORT_FILE = path.join(CONFIG_DIR, "sidecar-port.json");

// Find the sidecar script
function findSidecarScript() {
  const candidates = [
    path.join(__dirname, "..", "server", "dist", "index.js"),
    path.join(__dirname, "..", "..", "server", "dist", "index.js"),
    path.join(process.cwd(), "server", "dist", "index.js"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function getSavedPort() {
  try {
    const content = fs.readFileSync(PORT_FILE, "utf-8");
    return parseInt(content.trim(), 10);
  } catch {
    return null;
  }
}

function writePort(port) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(PORT_FILE, String(port));
}

function isPortAlive(port) {
  return new Promise((resolve) => {
    const net = require("net");
    const socket = new net.Socket();
    socket.setTimeout(2000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
    socket.once("timeout", () => resolve(false));
    socket.connect(port, "127.0.0.1");
  });
}

async function findFreePort() {
  const net = require("net");
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

async function main() {
  const sidecarScript = findSidecarScript();
  if (!sidecarScript) {
    console.error("[daemon] Could not find server/dist/index.js");
    console.error("[daemon] Make sure to run `npm run build` in the server directory.");
    process.exit(1);
  }

  // Check if sidecar already running
  const savedPort = getSavedPort();
  if (savedPort && (await isPortAlive(savedPort))) {
    console.log(`[daemon] Sidecar already running on port ${savedPort}`);
    console.log(`[daemon] Use "npm run daemon:stop" to stop it.`);
    process.exit(0);
  }

  const port = parseInt(process.argv[2], 10) || (await findFreePort());
  writePort(port);

  console.log(`[daemon] Starting sidecar on port ${port}...`);
  console.log(`[daemon] Sidecar script: ${sidecarScript}`);

  const child = spawn("node", [sidecarScript, String(port)], {
    stdio: "ignore",
    detached: true,
  });

  child.on("error", (err) => {
    console.error("[daemon] Failed to start sidecar:", err.message);
    process.exit(1);
  });

  child.unref();
  console.log(`[daemon] Sidecar started in background (PID ${child.pid})`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[daemon] Error:", err);
  process.exit(1);
});
