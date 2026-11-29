import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const TRANSIENT_FS_ERRORS = new Set(["EPERM", "EBUSY", "EACCES"]);

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrnoCode(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err) {
    return String((err as { code?: unknown }).code ?? "");
  }
  return "";
}

/**
 * Resolves the persistent data directory (supports Render/Docker volume env and Vercel /tmp fallback).
 */
export function resolveDataDir(): string {
  const override = process.env.HACKEVAL_DATA_DIR?.trim() || process.env.DATA_DIR?.trim();
  if (override) return path.resolve(override);
  if (process.env.VERCEL === "1" || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join(os.tmpdir(), "hackeval-data");
  }
  return path.join(process.cwd(), "data");
}

function getRemoteKvConfig(): { url: string; token: string } | null {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim() ||
    ""
  ).replace(/\/+$/, "");
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim() ||
    "";
  return url && token ? { url, token } : null;
}

export function getStorageBackendMode():
  | "upstash-redis"
  | "temporary-serverless"
  | "filesystem" {
  if (getRemoteKvConfig()) return "upstash-redis";
  if (process.env.VERCEL === "1" || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return "temporary-serverless";
  }
  return "filesystem";
}

function toKvKey(targetPath: string): string {
  const base = path.basename(targetPath, ".json").replace(/[^a-zA-Z0-9_-]/g, "_");
  const prefix = process.env.HACKEVAL_KV_PREFIX?.trim() || "hackeval";
  return `${prefix}:${base}`;
}

async function kvGet(key: string): Promise<string | null> {
  const cfg = getRemoteKvConfig();
  if (!cfg) return null;
  const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${cfg.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`KV read failed (${res.status})`);
  }
  const data = (await res.json()) as { result?: string | null };
  return typeof data.result === "string" ? data.result : null;
}

async function kvSet(key: string, value: string): Promise<void> {
  const cfg = getRemoteKvConfig();
  if (!cfg) return;
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["SET", key, value]),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`KV write failed (${res.status})`);
  }
}

/**
 * Atomically writes UTF-8 content to `targetPath` with Windows transient lock retry handling.
 */
async function writeFileAtomic(
  targetPath: string,
  content: string
): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tmpPath, content, "utf8");

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fs.rename(tmpPath, targetPath);
      return;
    } catch (err) {
      const code = getErrnoCode(err);
      if (TRANSIENT_FS_ERRORS.has(code) && attempt < 4) {
        await delay(15 * (attempt + 1));
        continue;
      }
      if (TRANSIENT_FS_ERRORS.has(code)) {
        await fs.writeFile(targetPath, content, "utf8");
        await fs.rm(tmpPath, { force: true }).catch(() => undefined);
        return;
      }
      await fs.rm(tmpPath, { force: true }).catch(() => undefined);
      throw err;
    }
  }
}

/**
 * Creates a race-safe JSON store supporting both local/mounted disks and Upstash/Vercel KV REST.
 */
export function createJsonStore<T>(
  targetPath: string,
  createInitial: () => T,
  normalize: (raw: unknown) => T
) {
  let queue: Promise<unknown> = Promise.resolve();
  const kvKey = toKvKey(targetPath);

  function enqueue<R>(fn: () => Promise<R>): Promise<R> {
    const next = queue.then(fn, fn);
    queue = next.catch(() => undefined);
    return next;
  }

  async function readRawString(): Promise<string | null> {
    if (getRemoteKvConfig()) {
      return kvGet(kvKey);
    }
    try {
      return await fs.readFile(targetPath, "utf8");
    } catch {
      return null;
    }
  }

  async function persistRawString(serialized: string): Promise<void> {
    if (getRemoteKvConfig()) {
      await kvSet(kvKey, serialized);
      return;
    }
    await writeFileAtomic(targetPath, serialized);
  }

  async function readOrInitUnlocked(): Promise<T> {
    try {
      const raw = await readRawString();
      if (raw !== null) {
        return normalize(JSON.parse(raw));
      }
    } catch {
      // Fall back to fresh initial object
    }
    const initial = createInitial();
    await persistRawString(JSON.stringify(initial, null, 2));
    return initial;
  }

  return {
    read(): Promise<T> {
      return enqueue(() => readOrInitUnlocked());
    },
    write(value: T): Promise<void> {
      return enqueue(() => persistRawString(JSON.stringify(value, null, 2)));
    },
    mutate<R>(mutator: (current: T) => Promise<R> | R): Promise<R> {
      return enqueue(async () => {
        const current = await readOrInitUnlocked();
        const res = await mutator(current);
        await persistRawString(JSON.stringify(current, null, 2));
        return res;
      });
    },
  };
}
