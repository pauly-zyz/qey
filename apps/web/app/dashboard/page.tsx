import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
import { Dashboard } from "@/components/dashboard/Dashboard";

export const metadata: Metadata = { title: "Dashboard - QEY" };

export default function DashboardPage() {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl px-6 py-12">
        <Dashboard />
      </main>
    </>
  );
}
