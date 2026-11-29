import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/auth";
import { assertSafeExternalUrl } from "@/lib/security/network";
import { sanitizeText } from "@/lib/security/validate";
import { recordAuditEvent, writeConfig } from "@/lib/storage";

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  let body: {
    geminiApiKey?: string;
    geminiModel?: string;
    githubToken?: string;
    browserlessToken?: string;
    n8nWebhookUrl?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const webhook =
    body.n8nWebhookUrl !== undefined ? sanitizeText(body.n8nWebhookUrl, 400) : undefined;
  if (webhook) {
    try {
      await assertSafeExternalUrl(webhook, { allowLocalhost: true });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Webhook URL failed SSRF validation",
        },
        { status: 422 }
      );
    }
  }

  try {
    const config = await writeConfig({
      geminiApiKey: body.geminiApiKey !== undefined ? sanitizeText(body.geminiApiKey, 256) : undefined,
      geminiModel: body.geminiModel !== undefined ? sanitizeText(body.geminiModel, 64) : undefined,
      githubToken: body.githubToken !== undefined ? sanitizeText(body.githubToken, 256) : undefined,
      browserlessToken:
        body.browserlessToken !== undefined ? sanitizeText(body.browserlessToken, 256) : undefined,
      n8nWebhookUrl: webhook,
    });

    await recordAuditEvent({
      actorRole: "admin",
      actorId: auth.session.sub,
      action: "CONFIG_UPDATED",
      target: "runtime-config",
      outcome: "success",
      detail: `Updated integration settings (Model=${config.geminiModel}, Gemini=${config.hasGeminiKey}, GitHub=${config.hasGithubToken}, Browserless=${config.hasBrowserlessToken})`,
    });

    return NextResponse.json({ ok: true, config });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to save config",
      },
      { status: 400 }
    );
  }
}
