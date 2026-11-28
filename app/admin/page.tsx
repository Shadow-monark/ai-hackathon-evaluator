import type { Metadata } from "next";
import { AdminShell } from "@/components/AdminShell";
import { readConfig, readDatabase, toPublicConfigStatus } from "@/lib/storage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "HackEval — Admin & Faculty Studio",
};

export default async function AdminPage() {
  const [database, cfg] = await Promise.all([readDatabase(), readConfig()]);
  return (
    <AdminShell
      initialDatabase={database}
      initialConfig={toPublicConfigStatus(cfg)}
    />
  );
}
