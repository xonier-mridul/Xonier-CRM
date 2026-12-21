import { redirect } from "next/navigation";

// Legacy unauthenticated lead-staging form (browser-local, shared drafts) was
// removed. Partners submit leads from the authenticated Partner Portal.
export default function ReferralFormPage() {
  redirect("/partner/login");
}
