import type { ConnectionCheckItem, RuntimeConfig } from "@/lib/types";
import { assertSafeExternalUrl } from "@/lib/security/network";

async function timedFetch(
  url: string,
  init: RequestInit,
  timeoutMs = 8000
): Promise<{ res: Response; latencyMs: number }> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    return { res, latencyMs: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tests real external connectivity for configured API integrations (Gemini, GitHub, Browserless, n8n).
 */
export async function testAllConnections(
  cfg: RuntimeConfig
): Promise<ConnectionCheckItem[]> {
  const checks = await Promise.all([
    // 1. Gemini API probe
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.geminiApiKey.trim()) {
        return {
          service: "gemini",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "No GEMINI_API_KEY configured — add key to enable automated AI pre-scoring.",
        };
      }
      const modelPath = cfg.geminiModel.startsWith("models/")
        ? cfg.geminiModel
        : `models/${cfg.geminiModel}`;
      try {
        const { res, latencyMs } = await timedFetch(
          `https://generativelanguage.googleapis.com/v1beta/${modelPath}:generateContent?key=${encodeURIComponent(cfg.geminiApiKey.trim())}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: "Respond with OK" }] }],
              generationConfig: { maxOutputTokens: 8, temperature: 0 },
            }),
          }
        );
        return {
          service: "gemini",
          configured: true,
          ok: res.ok,
          status: res.ok ? `Connected (${res.status})` : `HTTP ${res.status}`,
          latencyMs,
          detail: res.ok
            ? `Model ${cfg.geminiModel} responded cleanly.`
            : "Gemini API key or model rejected the probe request.",
        };
      } catch (err) {
        return {
          service: "gemini",
          configured: true,
          ok: false,
          status: "Unreachable",
          latencyMs: 0,
          detail: err instanceof Error ? err.message : "Network failure",
        };
      }
    })(),

    // 2. GitHub API rate-limit probe
    (async (): Promise<ConnectionCheckItem> => {
      const headers: Record<string, string> = {
        Accept: "application/vnd.github+json",
        "User-Agent": "AI-Hackathon-Master-Evaluator/1.0",
      };
      if (cfg.githubToken.trim()) {
        headers.Authorization = `Bearer ${cfg.githubToken.trim()}`;
      }
      try {
        const { res, latencyMs } = await timedFetch(
          "https://api.github.com/rate_limit",
          { headers }
        );
        const body = (await res.json().catch(() => ({}))) as {
          resources?: { core?: { remaining?: number; limit?: number } };
        };
        const remaining = body.resources?.core?.remaining;
        const limit = body.resources?.core?.limit;
        return {
          service: "github",
          configured: Boolean(cfg.githubToken.trim()),
          ok: res.ok,
          status: res.ok ? `Connected (${res.status})` : `HTTP ${res.status}`,
          latencyMs,
          detail:
            res.ok && remaining !== undefined && limit !== undefined
              ? `${cfg.githubToken.trim() ? "Authenticated" : "Public"} rate limit: ${remaining}/${limit} remaining.`
              : "GitHub API request failed or token is invalid.",
        };
      } catch (err) {
        return {
          service: "github",
          configured: Boolean(cfg.githubToken.trim()),
          ok: false,
          status: "Unreachable",
          latencyMs: 0,
          detail: err instanceof Error ? err.message : "Network failure",
        };
      }
    })(),

    // 3. Browserless headless probe
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.browserlessToken.trim()) {
        return {
          service: "browserless",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "Optional token missing — website audits use SSRF-safe direct HTTP fetch.",
        };
      }
      try {
        const { res, latencyMs } = await timedFetch(
          `https://production-sfo.browserless.io/function?token=${encodeURIComponent(cfg.browserlessToken.trim())}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              code: "export default async function () { return { data: { ok: true }, type: 'application/json' }; }",
            }),
          }
        );
        return {
          service: "browserless",
          configured: true,
          ok: res.ok,
          status: res.ok ? `Connected (${res.status})` : `HTTP ${res.status}`,
          latencyMs,
          detail: res.ok
            ? "Browserless headless Chromium runner authenticated."
            : "Browserless rejected token or quota exceeded.",
        };
      } catch (err) {
        return {
          service: "browserless",
          configured: true,
          ok: false,
          status: "Unreachable",
          latencyMs: 0,
          detail: err instanceof Error ? err.message : "Network failure",
        };
      }
    })(),

    // 4. n8n Webhook URL probe
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.n8nWebhookUrl.trim()) {
        return {
          service: "n8n",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "No n8n webhook configured — running native TypeScript pipeline directly.",
        };
      }
      try {
        await assertSafeExternalUrl(cfg.n8nWebhookUrl.trim(), {
          allowLocalhost: true,
        });
        const { res, latencyMs } = await timedFetch(cfg.n8nWebhookUrl.trim(), {
          method: "HEAD",
        });
        const reachable = res.status > 0 && res.status < 500;
        return {
          service: "n8n",
          configured: true,
          ok: reachable,
          status: `HTTP ${res.status}`,
          latencyMs,
          detail: reachable
            ? "n8n webhook host responded cleanly."
            : "n8n webhook returned server error.",
        };
      } catch (err) {
        return {
          service: "n8n",
          configured: true,
          ok: false,
          status: "Blocked / Unreachable",
          latencyMs: 0,
          detail: err instanceof Error ? err.message : "Webhook check failed",
        };
      }
    })(),
  ]);

  return checks;
}
