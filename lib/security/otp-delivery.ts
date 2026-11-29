import net from "node:net";
import tls from "node:tls";
import { AgentMailClient } from "agentmail";
import type { OtpChannel, RuntimeConfig, UserRole } from "@/lib/types";
import { maskContact } from "@/lib/security/validate";

export interface OtpDeliveryResult {
  delivered: boolean;
  provider: "agentmail" | "gmail-smtp" | "twilio-sms" | "server-console";
  destinationMasked: string;
  notConfigured?: boolean;
  error?: string;
}

export function normalizeSmtpPassword(host: string, rawPass: string): string {
  const trimmed = rawPass.trim();
  if (
    host.toLowerCase().includes("gmail") &&
    /^[a-z]{4}(\s+[a-z]{4}){3}$/i.test(trimmed)
  ) {
    return trimmed.replace(/\s+/g, "");
  }
  return trimmed;
}

function sanitizeHeader(raw: string): string {
  return raw.replace(/[\r\n]+/g, " ").trim();
}

/**
 * Shared RFC 5321 SMTP TLS session helper: executes AUTH LOGIN and optionally sends an email.
 */
async function runSmtpSession(params: {
  host: string;
  port: number;
  user: string;
  pass: string;
  rejectUnauthorized?: boolean;
  mail?: { to: string; subject: string; text: string };
}): Promise<void> {
  const socket: tls.TLSSocket | net.Socket =
    params.port === 587
      ? await new Promise<net.Socket>((resolve, reject) => {
          const s = net.connect({ host: params.host, port: params.port }, () =>
            resolve(s)
          );
          s.setTimeout(10000, () => reject(new Error("SMTP connection timed out")));
          s.on("error", reject);
        })
      : await new Promise<tls.TLSSocket>((resolve, reject) => {
          const s = tls.connect(
            {
              host: params.host,
              port: params.port,
              servername: params.host,
              rejectUnauthorized: params.rejectUnauthorized ?? true,
            },
            () => resolve(s)
          );
          s.setTimeout(10000, () => reject(new Error("SMTP TLS timed out")));
          s.on("error", reject);
        });

  let activeSock: tls.TLSSocket | net.Socket = socket;
  let buffer = "";
  let lineResolver: ((res: { code: number; text: string }) => void) | null = null;
  let lineRejecter: ((err: Error) => void) | null = null;

  const attachReader = (s: tls.TLSSocket | net.Socket) => {
    s.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\r\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line && /^\d{3}\s/.test(line) && lineResolver) {
          const resolver = lineResolver;
          lineResolver = null;
          lineRejecter = null;
          resolver({ code: Number(line.slice(0, 3)), text: line });
        }
      }
    });
    s.on("error", (err) => {
      if (lineRejecter) lineRejecter(err);
    });
  };

  attachReader(activeSock);

  const waitCode = (expectedPrefix: number) =>
    new Promise<{ code: number; text: string }>((resolve, reject) => {
      lineResolver = (res) => {
        if (Math.floor(res.code / 100) !== expectedPrefix) {
          reject(new Error(`SMTP error (${res.code}): ${res.text}`));
        } else {
          resolve(res);
        }
      };
      lineRejecter = reject;
    });

  const sendCmd = async (cmd: string, expectedPrefix: number) => {
    const p = waitCode(expectedPrefix);
    activeSock.write(`${cmd}\r\n`);
    return p;
  };

  try {
    await waitCode(2);
    await sendCmd("EHLO hackeval.local", 2);

    if (params.port === 587) {
      await sendCmd("STARTTLS", 2);
      activeSock = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const up = tls.connect(
          {
            socket: activeSock,
            servername: params.host,
            rejectUnauthorized: params.rejectUnauthorized ?? true,
          },
          () => resolve(up)
        );
        up.on("error", reject);
      });
      attachReader(activeSock);
      await sendCmd("EHLO hackeval.local", 2);
    }

    await sendCmd("AUTH LOGIN", 3);
    await sendCmd(Buffer.from(params.user.trim(), "utf8").toString("base64"), 3);
    await sendCmd(
      Buffer.from(normalizeSmtpPassword(params.host, params.pass), "utf8").toString(
        "base64"
      ),
      2
    );

    if (params.mail) {
      const from = sanitizeHeader(params.user);
      const to = sanitizeHeader(params.mail.to);
      const subject = sanitizeHeader(params.mail.subject);
      const body = params.mail.text
        .replace(/\r?\n/g, "\r\n")
        .replace(/^\./gm, "..");

      await sendCmd(`MAIL FROM:<${from}>`, 2);
      await sendCmd(`RCPT TO:<${to}>`, 2);
      await sendCmd("DATA", 3);
      await sendCmd(
        `From: HackEval Security <${from}>\r\n` +
          `To: <${to}>\r\n` +
          `Subject: ${subject}\r\n` +
          `Date: ${new Date().toUTCString()}\r\n` +
          `MIME-Version: 1.0\r\n` +
          `Content-Type: text/plain; charset=utf-8\r\n\r\n` +
          `${body}\r\n.`,
        2
      );
    }

    await sendCmd("QUIT", 2).catch(() => undefined);
  } finally {
    activeSock.end();
  }
}

export async function sendEmailViaSmtp(params: {
  host: string;
  port: number;
  user: string;
  pass: string;
  to: string;
  subject: string;
  text: string;
  rejectUnauthorized?: boolean;
}): Promise<void> {
  return runSmtpSession({
    host: params.host,
    port: params.port,
    user: params.user,
    pass: params.pass,
    rejectUnauthorized: params.rejectUnauthorized,
    mail: { to: params.to, subject: params.subject, text: params.text },
  });
}

export async function testSmtpConnection(params: {
  host: string;
  port: number;
  user: string;
  pass: string;
  rejectUnauthorized?: boolean;
}): Promise<void> {
  return runSmtpSession(params);
}

async function sendSmsViaTwilio(params: {
  accountSid: string;
  authToken: string;
  fromNumber: string;
  toNumber: string;
  body: string;
}): Promise<void> {
  const creds = Buffer.from(
    `${params.accountSid}:${params.authToken}`,
    "utf8"
  ).toString("base64");
  const form = new URLSearchParams({
    From: params.fromNumber,
    To: params.toNumber,
    Body: params.body,
  });
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(params.accountSid)}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${creds}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Twilio HTTP ${res.status}: ${errText.slice(0, 160)}`);
  }
}

async function resolveAgentMailInbox(
  client: AgentMailClient,
  preferredInboxId?: string
): Promise<string> {
  const cleaned = preferredInboxId?.trim();
  if (cleaned) return cleaned;
  const listed = await client.inboxes.list({ limit: 10 });
  const active = listed.inboxes.find((b) => b.status !== "deactivated");
  if (active) return active.inboxId;
  const created = await client.inboxes.create({
    displayName: "HackEval Verification",
    clientId: "hackeval-otp-sender",
  });
  return created.inboxId;
}

export async function testAgentMailConnection(params: {
  apiKey: string;
  inboxId?: string;
}): Promise<string> {
  const client = new AgentMailClient({ apiKey: params.apiKey });
  const inboxId = await resolveAgentMailInbox(client, params.inboxId);
  return inboxId;
}

async function sendEmailViaAgentMail(params: {
  apiKey: string;
  inboxId?: string;
  to: string;
  subject: string;
  text: string;
}): Promise<void> {
  const client = new AgentMailClient({ apiKey: params.apiKey });
  const inboxId = await resolveAgentMailInbox(client, params.inboxId);
  await client.inboxes.messages.send(inboxId, {
    to: sanitizeHeader(params.to),
    subject: sanitizeHeader(params.subject),
    text: params.text,
    labels: ["hackeval", "otp"],
  });
}

/**
 * Dispatches a 6-digit OTP via AgentMail / Gmail SMTP or Twilio SMS; fails closed in production if unconfigured.
 */
export async function deliverOtpCode(params: {
  cfg: RuntimeConfig;
  channel: OtpChannel;
  destination: string;
  code: string;
  role: UserRole;
  subjectName: string;
}): Promise<OtpDeliveryResult> {
  const masked = maskContact(params.destination);
  const roleLabel =
    params.role === "admin" ? "Admin Studio" : "Student Portal";

  const message =
    `HackEval Verification Code: ${params.code}\n` +
    `Portal: ${roleLabel} (${params.subjectName})\n` +
    `Valid for 5 minutes. Never share this code with anyone.`;

  if (params.channel === "email" && params.cfg.agentmailApiKey) {
    try {
      await sendEmailViaAgentMail({
        apiKey: params.cfg.agentmailApiKey,
        inboxId: params.cfg.agentmailInboxId,
        to: params.destination,
        subject: `HackEval ${roleLabel} OTP: ${params.code}`,
        text: message,
      });
      return { delivered: true, provider: "agentmail", destinationMasked: masked };
    } catch (err) {
      return {
        delivered: false,
        provider: "agentmail",
        destinationMasked: masked,
        error:
          err instanceof Error ? err.message : "AgentMail OTP delivery failed",
      };
    }
  }

  if (params.channel === "email" && params.cfg.smtpUser && params.cfg.smtpPass) {
    try {
      await sendEmailViaSmtp({
        host: params.cfg.smtpHost || "smtp.gmail.com",
        port: params.cfg.smtpPort || 465,
        user: params.cfg.smtpUser,
        pass: params.cfg.smtpPass,
        to: params.destination,
        subject: `HackEval ${roleLabel} OTP: ${params.code}`,
        text: message,
      });
      return { delivered: true, provider: "gmail-smtp", destinationMasked: masked };
    } catch (err) {
      return {
        delivered: false,
        provider: "gmail-smtp",
        destinationMasked: masked,
        error: err instanceof Error ? err.message : "Gmail SMTP delivery failed",
      };
    }
  }

  if (
    params.channel === "phone" &&
    params.cfg.twilioAccountSid &&
    params.cfg.twilioAuthToken &&
    params.cfg.twilioFromNumber
  ) {
    try {
      await sendSmsViaTwilio({
        accountSid: params.cfg.twilioAccountSid,
        authToken: params.cfg.twilioAuthToken,
        fromNumber: params.cfg.twilioFromNumber,
        toNumber: params.destination,
        body: `HackEval ${roleLabel} OTP: ${params.code} (valid 5 min).`,
      });
      return { delivered: true, provider: "twilio-sms", destinationMasked: masked };
    } catch (err) {
      return {
        delivered: false,
        provider: "twilio-sms",
        destinationMasked: masked,
        error: err instanceof Error ? err.message : "Twilio SMS delivery failed",
      };
    }
  }

  const allowLocalConsoleFallback =
    process.env.VERCEL !== "1" &&
    process.env.OTP_REQUIRE_EXTERNAL_PROVIDER !== "true" &&
    (process.env.OTP_ALLOW_CONSOLE_FALLBACK === "true" ||
      process.env.NODE_ENV === "development");

  if (!allowLocalConsoleFallback) {
    return {
      delivered: false,
      provider: params.channel === "email" ? "agentmail" : "twilio-sms",
      destinationMasked: masked,
      notConfigured: true,
      error:
        params.channel === "email"
          ? "Email OTP delivery is not configured yet (AgentMail or Gmail SMTP). Admin must connect AgentMail or set SMTP_USER / SMTP_PASS."
          : "SMS OTP (Twilio) is not configured yet. Switch to Email OTP or configure Twilio SMS credentials.",
    };
  }

  // Strictly for local dev / explicit offline E2E test harness — never used on Vercel or default production builds
  console.info(
    `[HackEval OTP] role=${params.role} channel=${params.channel} target=${masked} code=${params.code} (valid 5m)`
  );
  return { delivered: true, provider: "server-console", destinationMasked: masked };
}
