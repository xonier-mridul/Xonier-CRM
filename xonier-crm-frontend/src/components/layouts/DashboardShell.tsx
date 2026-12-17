"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSelector } from "react-redux";
import { MessageSquare } from "lucide-react";
import type { RootState } from "@/src/store";
import SideBar from "@/src/components/layouts/SideBar";
import NavBar from "@/src/components/layouts/NavBar";
import { useChat } from "@/src/components/chat/ChatProvider";

interface SidebarContextValue {
  collapsed: boolean;
  setCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  toggle: () => void;
}

const SidebarContext = createContext<SidebarContextValue>({
  collapsed: false,
  setCollapsed: () => {},
  toggle: () => {},
});

export function useSidebar() {
  return useContext(SidebarContext);
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdmin = useSelector((state: RootState) => state.auth.isAdmin);
  const { conversations, chatTheme, chatThemeAnimating } = useChat();
  const chatUnread = conversations.reduce((sum, c) => sum + (c.unread || 0), 0);
  const isCommunication = pathname.startsWith("/communication");
  const [collapsed, setCollapsed] = useState<boolean>(isCommunication);
  const prevCommRef = useRef<boolean>(isCommunication);

  useEffect(() => {
    // Auto-collapse when entering Team Chat (/communication), and auto-restore when leaving it.
    if (isCommunication && !prevCommRef.current) {
      setCollapsed(true);
    } else if (!isCommunication && prevCommRef.current) {
      setCollapsed(false);
    }
    prevCommRef.current = isCommunication;
  }, [isCommunication]);

  const toggle = () => setCollapsed(prev => !prev);

  return (
    <SidebarContext.Provider value={{ collapsed, setCollapsed, toggle }}>
      <div
        data-chat-theme={isCommunication ? chatTheme : undefined}
        className={`flex ${
          isCommunication
            ? `h-dvh overflow-hidden bg-[var(--chat-frame)] ${chatThemeAnimating ? "chat-theme-animating" : ""}`
            : "min-h-screen bg-slate-50/60 dark:bg-slate-800/60"
        }`}
      >
        {/* Fixed Sidebar */}
        <SideBar />

        {/* Main content area — smoothly expands to full width when sidebar is collapsed */}
        <div
          className={`flex flex-col flex-1 min-w-0 transition-[margin] duration-300 ${
            isCommunication ? "h-dvh" : ""
          } ${collapsed ? "lg:ml-0" : "lg:ml-72"}`}
        >
          {/* Fixed Navbar */}
          <NavBar />

          {/* Page content — offset by navbar height (h-14 + my-2 = 64px) */}
          <main
            className={`crm-dashboard-main flex-1 min-h-0 ${
              isCommunication
                ? "mt-[68px] px-3 pb-3 pt-1 overflow-hidden flex flex-col"
                : "mt-16 p-6 overflow-auto"
            }`}
          >
            {children}
          </main>
        </div>

        {/* Floating Quick Team Chat Button (bottom-right, hidden when already in Team Chat) */}
        {!isAdmin && !isCommunication && (
          <Link
            href="/communication"
            aria-label="Open Team Chat"
            title={chatUnread > 0 ? `Team Chat (${chatUnread} unread)` : "Open Team Chat"}
            className="group fixed bottom-6 right-6 z-[95] flex h-13 w-13 items-center justify-center rounded-full bg-[#01728e] text-white shadow-[0_8px_24px_rgba(1,114,142,0.38)] transition-all duration-200 hover:scale-105 hover:bg-[#015d73] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#01728e]"
          >
            <MessageSquare size={22} strokeWidth={2} />
            {chatUnread > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold leading-none text-white ring-2 ring-white dark:ring-slate-900">
                {chatUnread > 99 ? "99+" : chatUnread}
              </span>
            )}
          </Link>
        )}
      </div>
    </SidebarContext.Provider>
  );
}
