import CrmReports, { type View } from "@/src/components/pages/reports/CrmReports";

const VALID_VIEWS = new Set<View>(["overview", "departments", "team", "employee", "pipeline", "campaign"]);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const initialView: View = view && VALID_VIEWS.has(view as View) ? (view as View) : "overview";
  return <CrmReports key={initialView} initialView={initialView} />;
}
