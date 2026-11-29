"use client";

import { useState } from "react";
import { ArrowLeft, Loader2, MailCheck, ShieldCheck, Smartphone } from "lucide-react";
import type { OtpChannel, UserRole } from "@/lib/types";

export interface OtpChallengeState {
  challengeId: string;
  channel: OtpChannel;
  provider: string;
  destinationMasked: string;
}

interface OtpVerifyStepProps {
  expectedRole: UserRole;
  challenge: OtpChallengeState;
  onBack: () => void;
  onVerified: (data: {
    session: { id: string; role: UserRole; name: string; verifiedContact?: string };
  }) => Promise<void> | void;
}

/**
 * Reusable 6-digit OTP verification step for Student & Admin logins.
 */
export function OtpVerifyStep({
  expectedRole,
  challenge,
  onBack,
  onVerified,
}: OtpVerifyStepProps) {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          code: code.trim(),
          expectedRole,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        session?: {
          id: string;
          role: UserRole;
          name: string;
          verifiedContact?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.ok || !data.session) {
        throw new Error(data.error || "Invalid OTP code");
      }
      await onVerified({ session: data.session });
    } catch (err) {
      setError(err instanceof Error ? err.message : "OTP verification failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleVerify} className="mt-5 space-y-4">
      <div className="glass-subwidget rounded-2xl p-4 text-xs text-slate-700">
        <p className="flex items-center gap-2 font-semibold text-slate-900">
          {challenge.channel === "email" ? (
            <MailCheck className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          ) : (
            <Smartphone className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          )}
          6-Digit OTP Sent to {challenge.destinationMasked}
        </p>
        <p className="mt-1 text-[11px] text-slate-600">
          {challenge.provider === "server-console"
            ? "AgentMail / Gmail SMTP / Twilio SMS is not configured yet — check server logs or ask your Admin to connect OTP delivery."
            : challenge.provider === "agentmail"
              ? "Delivered via AgentMail. Valid for 5 minutes (also check Spam or Updates folder if needed)."
              : `Delivered via ${challenge.provider}. Valid for 5 minutes.`}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-2.5 text-xs text-rose-900"
        >
          {error}
        </div>
      )}

      <div>
        <label
          htmlFor="otp-code-input"
          className="block text-xs font-semibold text-slate-700"
        >
          Enter 6-Digit Verification OTP
        </label>
        <input
          id="otp-code-input"
          type="text"
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="6-digit code"
          className="glass-input mt-1.5 w-full rounded-2xl px-4 py-3 text-center font-mono text-lg font-bold tracking-[0.4em] text-slate-900 placeholder:text-xs placeholder:tracking-normal placeholder:font-normal placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        />
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="glass-pill inline-flex cursor-pointer items-center gap-1 rounded-full px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-white/70"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back
        </button>
        <button
          type="submit"
          disabled={loading || code.length !== 6}
          className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          )}
          Verify OTP & Enter
        </button>
      </div>
    </form>
  );
}
