import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Partner Portal | Trakeroo",
  description: "Isolated external Partner Portal for referral partners and channel resellers.",
};

export default function PartnerPortalRootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {children}
    </div>
  );
}
