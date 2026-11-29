import crypto from "node:crypto";
import { promises as fs } from "node:fs";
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
 * Atomically writes UTF-8 content to `targetPath` with Windows transient lock retry handling.
 */
export async function writeFileAtomic(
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
 * Creates a race-safe serialized JSON file store with single-flight initialization and atomic writes.
 */
export function createJsonStore<T>(
  targetPath: string,
  createInitial: () => T,
  normalize: (raw: unknown) => T
) {
  let queue: Promise<unknown> = Promise.resolve();

  function enqueue<R>(fn: () => Promise<R>): Promise<R> {
    const next = queue.then(fn, fn);
    queue = next.catch(() => undefined);
    return next;
  }

  async function readOrInitUnlocked(): Promise<T> {
    try {
      const raw = await fs.readFile(targetPath, "utf8");
      return normalize(JSON.parse(raw));
    } catch {
      const initial = createInitial();
      await writeFileAtomic(targetPath, JSON.stringify(initial, null, 2));
      return initial;
    }
  }

  return {
    read(): Promise<T> {
      return enqueue(() => readOrInitUnlocked());
    },
    write(value: T): Promise<void> {
      return enqueue(() =>
        writeFileAtomic(targetPath, JSON.stringify(value, null, 2))
      );
    },
    mutate<R>(mutator: (current: T) => Promise<R> | R): Promise<R> {
      return enqueue(async () => {
        const current = await readOrInitUnlocked();
        const res = await mutator(current);
        await writeFileAtomic(targetPath, JSON.stringify(current, null, 2));
        return res;
      });
    },
  };
}
