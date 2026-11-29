import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import { assertSafeExternalUrl } from "@/lib/security/network";
import { sanitizeText } from "@/lib/security/validate";
import { recordAuditEvent, writeConfig } from "@/lib/storage";

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody<{
    geminiApiKey?: string;
    geminiModel?: string;
    githubToken?: string;
    browserlessToken?: string;
    n8nWebhookUrl?: string;
    agentmailApiKey?: string;
    agentmailInboxId?: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPass?: string;
    twilioAccountSid?: string;
    twilioAuthToken?: string;
    twilioFromNumber?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data;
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
      geminiApiKey:
        body.geminiApiKey !== undefined ? sanitizeText(body.geminiApiKey, 256) : undefined,
      geminiModel:
        body.geminiModel !== undefined ? sanitizeText(body.geminiModel, 64) : undefined,
      githubToken:
        body.githubToken !== undefined ? sanitizeText(body.githubToken, 256) : undefined,
      browserlessToken:
        body.browserlessToken !== undefined
          ? sanitizeText(body.browserlessToken, 256)
          : undefined,
      n8nWebhookUrl: webhook,
      agentmailApiKey:
        body.agentmailApiKey !== undefined
          ? sanitizeText(body.agentmailApiKey, 256)
          : undefined,
      agentmailInboxId:
        body.agentmailInboxId !== undefined
          ? sanitizeText(body.agentmailInboxId, 160)
          : undefined,
      smtpHost: body.smtpHost !== undefined ? sanitizeText(body.smtpHost, 120) : undefined,
      smtpPort: body.smtpPort,
      smtpUser: body.smtpUser !== undefined ? sanitizeText(body.smtpUser, 160) : undefined,
      smtpPass: body.smtpPass !== undefined ? sanitizeText(body.smtpPass, 160) : undefined,
      twilioAccountSid:
        body.twilioAccountSid !== undefined
          ? sanitizeText(body.twilioAccountSid, 120)
          : undefined,
      twilioAuthToken:
        body.twilioAuthToken !== undefined
          ? sanitizeText(body.twilioAuthToken, 160)
          : undefined,
      twilioFromNumber:
        body.twilioFromNumber !== undefined
          ? sanitizeText(body.twilioFromNumber, 32)
          : undefined,
    });

    await recordAuditEvent({
      actorRole: "admin",
      actorId: auth.session.sub,
      action: "CONFIG_UPDATED",
      target: "runtime-config",
      outcome: "success",
      detail: `Updated settings (Gemini=${config.hasGeminiKey}, GitHub=${config.hasGithubToken}, AgentMail=${config.hasAgentmailKey}, SMTP=${Boolean(config.smtpUser && config.hasSmtpPass)}, Twilio=${config.hasTwilioConfig})`,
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
