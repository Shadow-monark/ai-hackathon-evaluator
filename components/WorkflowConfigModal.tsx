"use client";

import { useState } from "react";
import {
  Activity,
  CheckCircle2,
  Download,
  KeyRound,
  Loader2,
  Mail,
  Settings2,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ConnectionCheckItem, PublicConfigStatus } from "@/lib/types";

interface WorkflowConfigModalProps {
  open: boolean;
  config: PublicConfigStatus;
  onClose: () => void;
  onSaved: (updated: PublicConfigStatus) => void;
}

const FIXED_ITEMS = [
  {
    issue: "Screenshot-free 9-field flow",
    fix: "Removed Drive screenshot nodes (13a/13b) and aligned validation with GitHub + Live URL evidence.",
  },
  {
    issue: "2FA Email & Phone OTP",
    fix: "Added 6-digit salted-hash OTP delivery via AgentMail, Gmail SMTP (TLS) & Twilio SMS.",
  },
  {
    issue: "Strict Role Isolation",
    fix: "Proxy edge + API RBAC lock prevents students from accessing Admin routes or staff APIs.",
  },
  {
    issue: "Zero Fake Data Policy",
    fix: "Clean initial state and honest verification metrics; no fabricated AI scores without a Gemini key.",
  },
];

export function WorkflowConfigModal({
  open,
  config,
  onClose,
  onSaved,
}: WorkflowConfigModalProps) {
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState(
    config.geminiModel || "gemini-3.5-flash-lite"
  );
  const [githubToken, setGithubToken] = useState("");
  const [browserlessToken, setBrowserlessToken] = useState("");
  const [n8nWebhookUrl, setN8nWebhookUrl] = useState(config.n8nWebhookUrl || "");

  // OTP Delivery Config
  const [agentmailApiKey, setAgentmailApiKey] = useState("");
  const [agentmailInboxId, setAgentmailInboxId] = useState(
    config.agentmailInboxId || ""
  );
  const [smtpHost, setSmtpHost] = useState(config.smtpHost || "smtp.gmail.com");
  const [smtpPort, setSmtpPort] = useState(String(config.smtpPort || 465));
  const [smtpUser, setSmtpUser] = useState(config.smtpUser || "");
  const [smtpPass, setSmtpPass] = useState("");
  const [twilioAccountSid, setTwilioAccountSid] = useState("");
  const [twilioAuthToken, setTwilioAuthToken] = useState("");
  const [twilioFromNumber, setTwilioFromNumber] = useState(
    config.twilioFromNumber || ""
  );

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<ConnectionCheckItem[] | null>(
    null
  );
  const [savedMsg, setSavedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  if (!open) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg("");
    setErrorMsg("");
    try {
      const payload: Record<string, string | number> = {
        geminiModel,
        n8nWebhookUrl,
        agentmailInboxId,
        smtpHost,
        smtpPort: Number(smtpPort) || 465,
        smtpUser,
        twilioFromNumber,
      };
      if (geminiApiKey.trim()) payload.geminiApiKey = geminiApiKey.trim();
      if (githubToken.trim()) payload.githubToken = githubToken.trim();
      if (browserlessToken.trim()) payload.browserlessToken = browserlessToken.trim();
      if (agentmailApiKey.trim()) payload.agentmailApiKey = agentmailApiKey.trim();
      if (smtpPass.trim()) payload.smtpPass = smtpPass.trim();
      if (twilioAccountSid.trim()) payload.twilioAccountSid = twilioAccountSid.trim();
      if (twilioAuthToken.trim()) payload.twilioAuthToken = twilioAuthToken.trim();

      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        config?: PublicConfigStatus;
        error?: string;
      };
      if (!res.ok || !data.config) {
        throw new Error(data.error || "Failed to save configuration");
      }
      onSaved(data.config);
      setGeminiApiKey("");
      setGithubToken("");
      setBrowserlessToken("");
      setAgentmailApiKey("");
      setSmtpPass("");
      setTwilioAccountSid("");
      setTwilioAuthToken("");
      setSavedMsg("All API & OTP delivery settings saved securely on server.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnections() {
    setTesting(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/config/test", { method: "POST" });
      const data = (await res.json()) as {
        ok?: boolean;
        checks?: ConnectionCheckItem[];
        error?: string;
      };
      if (!res.ok || !data.checks) {
        throw new Error(data.error || "Connection test failed");
      }
      setTestResults(data.checks);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Connection test error");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wf-config-title"
    >
      <div className="glass-widget flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-[28px]">
        <div className="flex items-center justify-between border-b border-white/60 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-500/12 text-indigo-700">
              <Settings2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="wf-config-title"
                className="text-base font-semibold text-slate-900"
              >
                API Integrations & Email/Phone OTP Config
              </h2>
              <p className="text-xs text-slate-600">
                Test live external endpoints or connect AgentMail, Gmail SMTP, Twilio SMS, Gemini & GitHub.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workflow settings modal"
            className="cursor-pointer rounded-full bg-white/70 p-2 text-slate-600 transition hover:bg-white hover:text-slate-950"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Activity className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                Live Connection Diagnostics
              </h3>
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTestConnections()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Test All 7 Connections
              </button>
            </div>

            {testResults && (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {testResults.map((item) => (
                  <div
                    key={item.service}
                    className="glass-subwidget rounded-2xl p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold uppercase text-slate-900">
                        {item.service}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          item.ok
                            ? "bg-emerald-500/15 text-emerald-800"
                            : item.configured
                              ? "bg-rose-500/15 text-rose-800"
                              : "bg-slate-500/15 text-slate-700"
                        }`}
                      >
                        {item.status}
                        {item.latencyMs > 0 ? ` · ${item.latencyMs}ms` : ""}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="audit-heading" className="space-y-3 border-t border-white/60 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="audit-heading" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Security & Workflow Blueprints
              </h3>
              <div className="flex flex-wrap gap-2">
                <a
                  href="/api/workflow-json?file=fixed"
                  download
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-emerald-500"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Fixed Evaluator JSON
                </a>
                <a
                  href="/api/workflow-json?file=webhook"
                  download
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/80 bg-white/75 px-3.5 py-1.5 text-xs font-medium text-slate-800 transition hover:bg-white"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Webhook Ingest JSON
                </a>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {FIXED_ITEMS.map((item) => (
                <div key={item.issue} className="glass-subwidget rounded-2xl p-3.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                    {item.issue}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {item.fix}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <form onSubmit={handleSave} className="space-y-5 border-t border-white/60 pt-5">
            {savedMsg && (
              <div role="status" className="rounded-2xl border border-emerald-400/40 bg-emerald-50/85 px-4 py-2.5 text-xs text-emerald-900">
                {savedMsg}
              </div>
            )}
            {errorMsg && (
              <div role="alert" className="rounded-2xl border border-rose-400/40 bg-rose-50/85 px-4 py-2.5 text-xs text-rose-900">
                {errorMsg}
              </div>
            )}

            <div className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Mail className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                AgentMail (Zero-SMTP OTP), Gmail SMTP & Twilio SMS
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cfg-agentmail-key" className="block text-xs font-medium text-slate-700">
                    AgentMail API Key {config.hasAgentmailKey ? "(Configured)" : "(Recommended — Free)"}
                  </label>
                  <input
                    id="cfg-agentmail-key"
                    type="password"
                    value={agentmailApiKey}
                    onChange={(e) => setAgentmailApiKey(e.target.value)}
                    placeholder="am_... (or attach AgentMail in Vercel)"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-agentmail-inbox" className="block text-xs font-medium text-slate-700">
                    AgentMail Inbox Address (Optional)
                  </label>
                  <input
                    id="cfg-agentmail-inbox"
                    type="email"
                    value={agentmailInboxId}
                    onChange={(e) => setAgentmailInboxId(e.target.value)}
                    placeholder="Auto-created if blank (e.g. hackeval@agentmail.to)"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-smtp-host" className="block text-xs font-medium text-slate-700">
                    SMTP Host & Port (Fallback)
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      id="cfg-smtp-host"
                      type="text"
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                      placeholder="smtp.gmail.com"
                      className="glass-input flex-1 rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                    />
                    <input
                      aria-label="SMTP Port"
                      type="number"
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(e.target.value)}
                      placeholder="465"
                      className="glass-input w-20 rounded-2xl px-3 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="cfg-smtp-user" className="block text-xs font-medium text-slate-700">
                    Gmail / SMTP Sender Address
                  </label>
                  <input
                    id="cfg-smtp-user"
                    type="email"
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                    placeholder="yourhackathon@gmail.com"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-smtp-pass" className="block text-xs font-medium text-slate-700">
                    Gmail App Password {config.hasSmtpPass ? "(Configured)" : "(Optional)"}
                  </label>
                  <input
                    id="cfg-smtp-pass"
                    type="password"
                    value={smtpPass}
                    onChange={(e) => setSmtpPass(e.target.value)}
                    placeholder="Leave blank to keep current"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-twilio-from" className="block text-xs font-medium text-slate-700">
                    Twilio From Number {config.hasTwilioConfig ? "(Configured)" : "(Optional)"}
                  </label>
                  <input
                    id="cfg-twilio-from"
                    type="text"
                    value={twilioFromNumber}
                    onChange={(e) => setTwilioFromNumber(e.target.value)}
                    placeholder="+14155551234"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-twilio-sid" className="block text-xs font-medium text-slate-700">
                    Twilio Account SID (Optional)
                  </label>
                  <input
                    id="cfg-twilio-sid"
                    type="password"
                    value={twilioAccountSid}
                    onChange={(e) => setTwilioAccountSid(e.target.value)}
                    placeholder="AC..."
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-twilio-token" className="block text-xs font-medium text-slate-700">
                    Twilio Auth Token (Optional)
                  </label>
                  <input
                    id="cfg-twilio-token"
                    type="password"
                    value={twilioAuthToken}
                    onChange={(e) => setTwilioAuthToken(e.target.value)}
                    placeholder="Leave blank to keep current"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t border-white/60 pt-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <KeyRound className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                AI & Verification API Credentials
              </h3>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cfg-gemini-key" className="block text-xs font-medium text-slate-700">
                    Gemini API Key {config.hasGeminiKey ? `(${config.geminiKeyPreview})` : "(Optional)"}
                  </label>
                  <input
                    id="cfg-gemini-key"
                    type="password"
                    value={geminiApiKey}
                    onChange={(e) => setGeminiApiKey(e.target.value)}
                    placeholder="Leave blank to keep current"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-gemini-model" className="block text-xs font-medium text-slate-700">
                    Gemini Model ID
                  </label>
                  <input
                    id="cfg-gemini-model"
                    type="text"
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                    placeholder="gemini-3.5-flash-lite"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-github-token" className="block text-xs font-medium text-slate-700">
                    GitHub Token {config.hasGithubToken ? "(Configured)" : "(Optional)"}
                  </label>
                  <input
                    id="cfg-github-token"
                    type="password"
                    value={githubToken}
                    onChange={(e) => setGithubToken(e.target.value)}
                    placeholder="ghp_..."
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-browserless-token" className="block text-xs font-medium text-slate-700">
                    Browserless Token {config.hasBrowserlessToken ? "(Configured)" : "(Optional)"}
                  </label>
                  <input
                    id="cfg-browserless-token"
                    type="password"
                    value={browserlessToken}
                    onChange={(e) => setBrowserlessToken(e.target.value)}
                    placeholder="Optional Browserless token"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="cfg-n8n-webhook" className="block text-xs font-medium text-slate-700">
                    n8n Webhook URL (Optional)
                  </label>
                  <input
                    id="cfg-n8n-webhook"
                    type="url"
                    value={n8nWebhookUrl}
                    onChange={(e) => setN8nWebhookUrl(e.target.value)}
                    placeholder="http://localhost:5678/webhook/hackathon-submit"
                    className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-full border border-white/80 bg-white/70 px-5 py-2 text-xs font-medium text-slate-700 transition hover:bg-white"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="cursor-pointer rounded-full bg-indigo-600 px-5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save Configuration"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
