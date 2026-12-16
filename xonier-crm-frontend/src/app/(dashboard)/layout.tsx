import type { Metadata } from "next";

import "../../app/globals.css";
import DashboardShell from "@/src/components/layouts/DashboardShell";
import ChatProvider from "@/src/components/chat/ChatProvider";
import { CompanyCurrencyProvider } from "@/src/components/providers/CompanyCurrencyProvider";

export const metadata: Metadata = {
  title: "Trakeroo CRM | Smart Sales, Leads & Customer Management",
  description:
    "Trakeroo is a modern CRM platform to manage leads, deals, quotations, invoices, and customer relationships with powerful analytics and team collaboration.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <CompanyCurrencyProvider>
      <ChatProvider>
        <DashboardShell>{children}</DashboardShell>
      </ChatProvider>
    </CompanyCurrencyProvider>
  );
}
