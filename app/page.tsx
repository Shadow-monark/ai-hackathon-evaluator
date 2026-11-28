import { redirect } from "next/navigation";
import { StudentShell } from "@/components/StudentShell";
import { readConfig, readDatabase, toPublicConfigStatus } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const resolved = await searchParams;
  if (resolved.view === "admin") {
    redirect("/admin");
  }

  const [database, cfg] = await Promise.all([readDatabase(), readConfig()]);
  return (
    <StudentShell
      initialDatabase={database}
      initialConfig={toPublicConfigStatus(cfg)}
    />
  );
}
