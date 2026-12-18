import { spawn } from "node:child_process";
import { accessSync, constants as fsConstants, readFileSync } from "node:fs";

const MIN_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const STOP_TIMEOUT_MS = 5_000;
const MIB = 1024 * 1024;
const MIN_NODE_HEADROOM_BYTES = 256 * MIB;
const MIN_GO_MEM_LIMIT_BYTES = 128 * MIB;
const MAX_CGROUP_LIMIT_BYTES = 1024 * 1024 * 1024 * 1024;
const SECONDARY_NETWORK_MAX_BYTES = 512 * MIB;

const DEFAULT_CGROUP_MEMORY_PATHS = [
  "/sys/fs/cgroup/memory.max",
  "/sys/fs/cgroup/memory/memory.limit_in_bytes",
];

/**
 * Reads the container cgroup memory limit in bytes, or returns null when
 * running without a finite cgroup cap.
 */
export function readCgroupMemoryLimit(paths = DEFAULT_CGROUP_MEMORY_PATHS) {
  for (const filePath of paths) {
    let raw;
    try {
      raw = readFileSync(filePath, "utf8").trim();
    } catch {
      continue;
    }
    if (!raw || raw === "max" || !/^\d+$/.test(raw)) {
      return null;
    }
    const bytes = Number(raw);
    if (
      !Number.isSafeInteger(bytes) ||
      bytes <= 0 ||
      bytes >= MAX_CGROUP_LIMIT_BYTES
    ) {
      return null;
    }
    return bytes;
  }
  return null;
}

/**
 * Computes a soft Go GOMEMLIMIT value (e.g. "3276MiB") from a container cgroup
 * memory limit, reserving headroom for the Node server and OS overhead.
 */
export function computeGoMemLimit(cgroupBytes, { key, networkKeys = [key] } = {}) {
  if (!Number.isSafeInteger(cgroupBytes) || cgroupBytes <= 0) {
    return "";
  }
  const headroom = Math.max(MIN_NODE_HEADROOM_BYTES, Math.floor(cgroupBytes * 0.2));
  const available = cgroupBytes - headroom;
  if (available < MIN_GO_MEM_LIMIT_BYTES) {
    return "";
  }

  let budget = available;
  const count = networkKeys.length;
  if (count > 1) {
    if (networkKeys.includes("mainnet") && count === 2) {
      const secondaryBudget = Math.min(
        SECONDARY_NETWORK_MAX_BYTES,
        Math.floor(available * 0.2),
      );
      budget = key === "mainnet" ? available - secondaryBudget : secondaryBudget;
    } else {
      budget = Math.floor(available / count);
    }
  }

  const mib = Math.floor(budget / MIB);
  if (mib < MIN_GO_MEM_LIMIT_BYTES / MIB) {
    return "";
  }
  return `${mib}MiB`;
}

export function redactEndpoints(text) {
  return text.replace(/https?:\/\/[^\s"]+/gi, "[redacted endpoint]");
}

/**
 * Parses a comma- or whitespace-separated list of HTTP(S) Beacon Node URLs.
 */
export function parseBeaconUrls(raw) {
  if (typeof raw !== "string") return [];
  const seen = new Set();
  const urls = [];

  for (const token of raw.split(/[\s,]+/)) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        continue;
      }
      const normalized = parsed.toString();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        urls.push(normalized);
      }
    } catch {
      // Ignore malformed entries
    }
  }

  return urls;
}

function isExecutable(filePath) {
  if (!filePath) return false;
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function pipePrefixedLines(stream, prefix, writeFn) {
  if (!stream) return;
  let buffer = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buffer += chunk;
    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trimEnd();
      if (line.length > 0) {
        writeFn(`${prefix} ${line}`);
      }
      buffer = buffer.slice(newlineIndex + 1);
      newlineIndex = buffer.indexOf("\n");
    }
  });
  stream.on("end", () => {
    const tail = buffer.trim();
    if (tail.length > 0) {
      writeFn(`${prefix} ${tail}`);
    }
  });
}

/**
 * Supervises loopback `deposit-backend` child processes for networks configured
 * with a Beacon Node REST API URL.
 */
export function createDepositBackendManager({
  binaryPath,
  networks = [],
  spawnImpl = spawn,
  readMemoryLimit = readCgroupMemoryLimit,
  log = console.log,
  logError = console.error,
} = {}) {
  const entries = new Map();
  let stopping = false;
  let started = false;
  const networkKeys = networks.map((net) => net.key);
  const cgroupBytes = typeof readMemoryLimit === "function" ? readMemoryLimit() : null;

  for (const net of networks) {
    entries.set(net.key, {
      key: net.key,
      port: net.port,
      beaconUrls: net.beaconUrls,
      refreshInterval: net.refreshInterval,
      goMemLimit: computeGoMemLimit(cgroupBytes, { key: net.key, networkKeys }),
      child: null,
      state: "disabled",
      restarts: 0,
      restartTimer: null,
      lastFailure: "",
    });
  }

  function launchEntry(entry) {
    if (stopping) return;

    const args = ["-host", "127.0.0.1", "-port", String(entry.port)];
    for (const url of entry.beaconUrls) {
      args.push("-beacon-url", url);
    }
    if (entry.refreshInterval) {
      args.push("-refreshInterval", String(entry.refreshInterval));
    }

    entry.state = "running";
    const childEnv = { PATH: process.env.PATH };
    if (entry.goMemLimit) {
      childEnv.GOMEMLIMIT = entry.goMemLimit;
    }
    const child = spawnImpl(binaryPath, args, {
      // Do not pass console authentication or unrelated node secrets to Go.
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    entry.child = child;

    const prefix = `[deposit-backend:${entry.key}]`;
    const redact = (write) => (line) => write(redactEndpoints(line));
    pipePrefixedLines(child.stdout, prefix, redact(log));
    pipePrefixedLines(child.stderr, prefix, redact(logError));

    child.once("error", (err) => {
      if (entry.child === child) {
        entry.child = null;
      }
      if (stopping) {
        entry.state = "stopped";
        return;
      }
      entry.state = "error";
      entry.lastFailure = "Failed to start the bundled backend";
      logError(`${prefix} ${entry.lastFailure}`);
      scheduleRestart(entry);
    });

    child.once("exit", (code, signal) => {
      if (entry.child === child) {
        entry.child = null;
      }
      if (stopping) {
        entry.state = "stopped";
        return;
      }
      entry.lastFailure = `Last backend exit: ${signal || "code " + code}.`;
      if (signal === "SIGKILL") {
        entry.lastFailure += " Check the Pocket memory limit" +
          (entry.key === "mainnet" ? " (at least 4 GiB for Mainnet)." : ".");
      }
      logError(`${prefix} ${entry.lastFailure} Restarting.`);
      scheduleRestart(entry);
    });
  }

  function scheduleRestart(entry) {
    if (stopping) return;
    const delayMs = Math.min(MIN_BACKOFF_MS * 2 ** Math.min(entry.restarts, 5), MAX_BACKOFF_MS);
    entry.restarts += 1;
    entry.state = "restarting";
    entry.restartTimer = setTimeout(() => {
      entry.restartTimer = null;
      launchEntry(entry);
    }, delayMs);
    entry.restartTimer.unref();
  }

  function start() {
    if (started || stopping) return;
    started = true;

    if (entries.size === 0) {
      return;
    }

    if (!isExecutable(binaryPath)) {
      for (const entry of entries.values()) {
        entry.state = "unavailable";
        entry.lastFailure = "Bundled backend binary unavailable.";
        logError(
          `[deposit-backend:${entry.key}] binary not found or not executable at ${binaryPath}`,
        );
      }
      return;
    }

    for (const entry of entries.values()) {
      const limitNote = entry.goMemLimit ? `, GOMEMLIMIT=${entry.goMemLimit}` : "";
      log(
        `[deposit-backend:${entry.key}] starting on 127.0.0.1:${entry.port} (${entry.beaconUrls.length} beacon endpoint${entry.beaconUrls.length === 1 ? "" : "s"}${limitNote})`,
      );
      launchEntry(entry);
    }
  }

  async function stop() {
    if (stopping) return;
    stopping = true;

    const waits = [];
    for (const entry of entries.values()) {
      if (entry.restartTimer) {
        clearTimeout(entry.restartTimer);
        entry.restartTimer = null;
      }
      const child = entry.child;
      if (!child || child.exitCode !== null || child.killed) {
        entry.state = "stopped";
        continue;
      }

      waits.push(
        new Promise((resolve) => {
          const timer = setTimeout(() => {
            try {
              child.kill("SIGKILL");
            } catch {
              // Ignore kill errors if already exited
            }
            resolve();
          }, STOP_TIMEOUT_MS);
          timer.unref();

          child.once("exit", () => {
            clearTimeout(timer);
            entry.state = "stopped";
            resolve();
          });

          try {
            child.kill("SIGTERM");
          } catch {
            clearTimeout(timer);
            entry.state = "stopped";
            resolve();
          }
        }),
      );
    }

    await Promise.all(waits);
  }

  function getStatus() {
    const status = {};
    for (const [key, entry] of entries.entries()) {
      status[key] = entry.state;
    }
    return status;
  }

  return {
    start,
    stop,
    getStatus,
    lastFailure: (key) => entries.get(key)?.lastFailure,
    markReady(key) {
      const entry = entries.get(key);
      if (entry) entry.lastFailure = "";
    },
  };
}
