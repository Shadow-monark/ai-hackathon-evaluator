/**
 * Browser-safe input validation, XSS URL guards, CSV neutralization, JSON helpers & CSRF checks.
 */

const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{2,32}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^\+?[1-9]\d{7,14}$/;

export function isSafeHttpUrlString(raw: unknown): boolean {
  const s = String(raw ?? "").trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function sanitizeText(value: unknown, maxLength = 4000): string {
  return String(value ?? "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, maxLength);
}

export function isValidTeamId(teamId: unknown): boolean {
  return SAFE_ID_REGEX.test(String(teamId ?? "").trim());
}

export function isValidEvaluatorId(id: unknown): boolean {
  return /^[A-Za-z0-9_-]{2,24}$/.test(String(id ?? "").trim());
}

export function isValidEmail(email: unknown): boolean {
  const s = String(email ?? "").trim();
  return s.length <= 160 && EMAIL_REGEX.test(s);
}

export function normalizePhoneNumber(raw: unknown): string {
  const cleaned = String(raw ?? "").replace(/[\s\-()]/g, "").trim();
  return cleaned;
}

export function isValidPhoneNumber(phone: unknown): boolean {
  const cleaned = normalizePhoneNumber(phone);
  return PHONE_REGEX.test(cleaned);
}

export function maskContact(value: string): string {
  const v = value.trim();
  if (!v) return "";
  if (v.includes("@")) {
    const [local, domain] = v.split("@");
    const head = local.slice(0, Math.min(2, local.length));
    return `${head}***@${domain}`;
  }
  if (v.length >= 6) {
    return `${v.slice(0, 3)}****${v.slice(-3)}`;
  }
  return "***";
}

export function clampFiniteScore(
  raw: unknown,
  min: number,
  max: number
): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return null;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    return null;
  }
  return Number(n.toFixed(2));
}

export function parseJsonSafe<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Neutralizes spreadsheet formula injection when exporting strings to CSV.
 */
export function escapeCsvCell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Verifies same-origin for browser requests carrying Origin or Referer headers (CSRF guard).
 */
export function assertSameOrigin(req: Request): boolean {
  const host = (
    req.headers.get("x-forwarded-host") ??
    req.headers.get("host") ??
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();

  if (!host) return true;

  const origin = req.headers.get("origin");
  if (origin && origin !== "null") {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === host;
    } catch {
      return false;
    }
  }

  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      return refHost === host;
    } catch {
      return false;
    }
  }

  return true;
}
