import CrmReports from "@/src/components/pages/reports/CrmReports";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const initialView = view === "campaign" ? "campaign" : "overview";
  return <CrmReports key={initialView} initialView={initialView} />;
}
