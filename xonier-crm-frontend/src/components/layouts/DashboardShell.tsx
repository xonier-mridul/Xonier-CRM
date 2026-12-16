"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import SideBar from "@/src/components/layouts/SideBar";
import NavBar from "@/src/components/layouts/NavBar";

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
        className={`flex bg-slate-50/60 dark:bg-slate-800/60 ${
          isCommunication ? "h-dvh overflow-hidden" : "min-h-screen"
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
      </div>
    </SidebarContext.Provider>
  );
}
