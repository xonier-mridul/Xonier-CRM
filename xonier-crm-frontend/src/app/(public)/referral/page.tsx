import { redirect } from "next/navigation";

// The legacy unauthenticated demo panel (hard-coded partner/admin data) was
// removed: it showed the same fake data to every visitor. Partners must use the
// isolated, tenant- and partner-scoped portal.
export default function ReferralPage() {
  redirect("/partner/login");
}
