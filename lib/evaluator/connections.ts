import type { ConnectionCheckItem, RuntimeConfig } from "@/lib/types";
import { buildGeminiCandidateModels } from "@/lib/evaluator/ai-scoring";
import { assertSafeExternalUrl } from "@/lib/security/network";
import {
  testAgentMailConnection,
  testSmtpConnection,
} from "@/lib/security/otp-delivery";

async function timedProbe(
  url: string,
  init: RequestInit,
  timeoutMs = 8000
): Promise<{ res: Response; latencyMs: number }> {
  const start = Date.now();
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { res, latencyMs: Date.now() - start };
}

/**
 * Tests real connectivity for AI, GitHub, Browserless, n8n, Gmail SMTP, and Twilio SMS integrations.
 */
export async function testAllConnections(
  cfg: RuntimeConfig
): Promise<ConnectionCheckItem[]> {
  return Promise.all([
    // 1. Gemini API
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.geminiApiKey.trim()) {
        return {
          service: "gemini",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "No GEMINI_API_KEY configured — add key to enable AI pre-scoring.",
        };
      }
      const candidates = buildGeminiCandidateModels(cfg.geminiModel);
      let lastStatus = "Unreachable";
      let lastLatency = 0;
      let lastDetail = "Gemini API key or model rejected probe.";

      for (const candidate of candidates) {
        const modelPath = `models/${candidate}`;
        try {
          const { res, latencyMs } = await timedProbe(
            `https://generativelanguage.googleapis.com/v1beta/${modelPath}:generateContent?key=${encodeURIComponent(cfg.geminiApiKey.trim())}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: "Respond with OK" }] }],
                generationConfig: { maxOutputTokens: 128, temperature: 0 },
              }),
            },
            8000
          );
          if (res.ok) {
            return {
              service: "gemini",
              configured: true,
              ok: true,
              status: `Connected (${res.status})`,
              latencyMs,
              detail: `Model ${candidate} responded cleanly.`,
            };
          }
          lastStatus = `HTTP ${res.status}`;
          lastLatency = latencyMs;
          lastDetail = `Model ${candidate} returned HTTP ${res.status}.`;
          if (res.status !== 404 && res.status !== 429 && res.status < 500) {
            break;
          }
        } catch (err) {
          lastStatus = "Unreachable";
          lastDetail = err instanceof Error ? err.message : "Network failure";
        }
      }

      return {
        service: "gemini",
        configured: true,
        ok: false,
        status: lastStatus,
        latencyMs: lastLatency,
        detail: lastDetail,
      };
    })(),

    // 2. GitHub API
    (async (): Promise<ConnectionCheckItem> => {
      const headers: Record<string, string> = {
        Accept: "application/vnd.github+json",
        "User-Agent": "AI-Hackathon-Master-Evaluator/1.0",
      };
      if (cfg.githubToken.trim()) {
        headers.Authorization = `Bearer ${cfg.githubToken.trim()}`;
      }
      try {
        const { res, latencyMs } = await timedProbe(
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
              ? `${cfg.githubToken.trim() ? "Authenticated" : "Public"} quota: ${remaining}/${limit} remaining.`
              : "GitHub API probe failed.",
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

    // 3. Browserless headless
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.browserlessToken.trim()) {
        return {
          service: "browserless",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "Optional — website checks use SSRF-safe direct HTTP audit.",
        };
      }
      try {
        const { res, latencyMs } = await timedProbe(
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
            ? "Browserless headless runner authenticated."
            : "Browserless token rejected or quota exceeded.",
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

    // 4. n8n Webhook
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.n8nWebhookUrl.trim()) {
        return {
          service: "n8n",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "Optional — native TypeScript evaluation pipeline runs directly.",
        };
      }
      try {
        await assertSafeExternalUrl(cfg.n8nWebhookUrl.trim(), {
          allowLocalhost: true,
        });
        const { res, latencyMs } = await timedProbe(cfg.n8nWebhookUrl.trim(), {
          method: "HEAD",
        });
        const reachable = res.status > 0 && res.status < 500;
        return {
          service: "n8n",
          configured: true,
          ok: reachable,
          status: `HTTP ${res.status}`,
          latencyMs,
          detail: reachable ? "n8n webhook host reachable." : "n8n server error.",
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

    // 5. AgentMail OTP API
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.agentmailApiKey.trim()) {
        return {
          service: "agentmail",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "Connect AgentMail in Vercel or add AGENTMAIL_API_KEY for zero-SMTP OTP emails.",
        };
      }
      const start = Date.now();
      try {
        const inboxId = await testAgentMailConnection({
          apiKey: cfg.agentmailApiKey.trim(),
          inboxId: cfg.agentmailInboxId.trim(),
        });
        return {
          service: "agentmail",
          configured: true,
          ok: true,
          status: "Connected (API)",
          latencyMs: Date.now() - start,
          detail: `Ready sender inbox: ${inboxId}`,
        };
      } catch (err) {
        return {
          service: "agentmail",
          configured: true,
          ok: false,
          status: "API Failed",
          latencyMs: Date.now() - start,
          detail: err instanceof Error ? err.message : "AgentMail check failed",
        };
      }
    })(),

    // 6. Gmail SMTP OTP delivery
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.smtpUser.trim() || !cfg.smtpPass.trim()) {
        return {
          service: "gmail-smtp",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "Add Gmail address + App Password to email 6-digit OTPs.",
        };
      }
      const start = Date.now();
      try {
        await testSmtpConnection({
          host: cfg.smtpHost || "smtp.gmail.com",
          port: cfg.smtpPort || 465,
          user: cfg.smtpUser.trim(),
          pass: cfg.smtpPass.trim(),
        });
        return {
          service: "gmail-smtp",
          configured: true,
          ok: true,
          status: "Authenticated (TLS)",
          latencyMs: Date.now() - start,
          detail: `Connected to ${cfg.smtpHost}:${cfg.smtpPort} as ${cfg.smtpUser}.`,
        };
      } catch (err) {
        return {
          service: "gmail-smtp",
          configured: true,
          ok: false,
          status: "Auth / TLS Failed",
          latencyMs: Date.now() - start,
          detail: err instanceof Error ? err.message : "SMTP test failed",
        };
      }
    })(),

    // 6. Twilio SMS OTP delivery
    (async (): Promise<ConnectionCheckItem> => {
      if (!cfg.twilioAccountSid.trim() || !cfg.twilioAuthToken.trim()) {
        return {
          service: "twilio-sms",
          configured: false,
          ok: false,
          status: "Not Configured",
          latencyMs: 0,
          detail: "Add Twilio SID, Auth Token & From number for Phone SMS OTPs.",
        };
      }
      try {
        const creds = Buffer.from(
          `${cfg.twilioAccountSid.trim()}:${cfg.twilioAuthToken.trim()}`,
          "utf8"
        ).toString("base64");
        const { res, latencyMs } = await timedProbe(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.twilioAccountSid.trim())}.json`,
          { headers: { Authorization: `Basic ${creds}` } }
        );
        return {
          service: "twilio-sms",
          configured: true,
          ok: res.ok,
          status: res.ok ? `Connected (${res.status})` : `HTTP ${res.status}`,
          latencyMs,
          detail: res.ok
            ? "Twilio SMS API credentials authenticated."
            : "Twilio rejected SID or Auth Token.",
        };
      } catch (err) {
        return {
          service: "twilio-sms",
          configured: true,
          ok: false,
          status: "Unreachable",
          latencyMs: 0,
          detail: err instanceof Error ? err.message : "Twilio test failed",
        };
      }
    })(),
  ]);
}
