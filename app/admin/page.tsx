import type { Metadata } from "next";
import { AdminShell } from "@/components/AdminShell";
import { getStorageBackendMode } from "@/lib/atomic-fs";
import {
  getServerSession,
  isAdminSetupRequired,
  listRegisteredStudentsForAdmin,
} from "@/lib/security/auth";
import { readConfig, readDatabase, toPublicConfigStatus } from "@/lib/storage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "HackEval — Admin & AI Studio",
};

export default async function AdminPage() {
  const [session, setupRequired, cfg] = await Promise.all([
    getServerSession("admin"),
    isAdminSetupRequired(),
    readConfig(),
  ]);

  const storageBackend = getStorageBackendMode();
  const otpChannels = {
    emailReady: Boolean(cfg.agentmailApiKey || (cfg.smtpUser && cfg.smtpPass)),
    phoneReady: Boolean(
      cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber
    ),
  };

  if (session?.role !== "admin") {
    return (
      <AdminShell
        initialDatabase={null}
        initialConfig={null}
        initialStudents={[]}
        setupRequired={setupRequired}
        storageBackend={storageBackend}
        otpChannels={otpChannels}
      />
    );
  }

  const [database, students] = await Promise.all([
    readDatabase(),
    listRegisteredStudentsForAdmin(),
  ]);

  return (
    <AdminShell
      initialDatabase={database}
      initialConfig={toPublicConfigStatus(cfg)}
      initialStudents={students}
      setupRequired={false}
      storageBackend={storageBackend}
      otpChannels={otpChannels}
    />
  );
}
