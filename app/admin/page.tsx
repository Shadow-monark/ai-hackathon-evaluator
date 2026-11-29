import type { Metadata } from "next";
import { AdminShell } from "@/components/AdminShell";
import {
  getServerSession,
  isAdminSetupRequired,
  listPublicEvaluators,
} from "@/lib/security/auth";
import { readConfig, readDatabase, toPublicConfigStatus } from "@/lib/storage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "HackEval — Admin & Faculty Studio",
};

export default async function AdminPage() {
  const [session, setupRequired] = await Promise.all([
    getServerSession(),
    isAdminSetupRequired(),
  ]);

  if (session?.role !== "admin") {
    return (
      <AdminShell
        initialDatabase={null}
        initialEvaluators={[]}
        initialConfig={null}
        setupRequired={setupRequired}
      />
    );
  }

  const [database, evaluators, cfg] = await Promise.all([
    readDatabase(),
    listPublicEvaluators(),
    readConfig(),
  ]);

  return (
    <AdminShell
      initialDatabase={database}
      initialEvaluators={evaluators}
      initialConfig={toPublicConfigStatus(cfg)}
      setupRequired={false}
    />
  );
}
