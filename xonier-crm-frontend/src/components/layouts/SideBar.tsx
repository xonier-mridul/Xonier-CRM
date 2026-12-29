"use client";

import Image from "next/image";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BiHome, BiSupport, BiUserCheck } from "react-icons/bi";
import { AiOutlineTeam } from "react-icons/ai";
import { IoChevronDown } from "react-icons/io5";
import { motion, AnimatePresence } from "framer-motion";
import { SIDEBAR_WIDTH } from "@/src/constants/constants";
import { HiOutlineAdjustments } from "react-icons/hi";
import { SlCalender } from "react-icons/sl";
import { TbNotes, TbMoneybag, TbReportAnalytics } from "react-icons/tb";
import { BsBarChart, BsBuildingGear } from "react-icons/bs";
import { MdEmail, MdKeyboardDoubleArrowRight, MdOutlineHelpOutline, MdOutlineLogout, MdOutlineNotificationsActive } from "react-icons/md";
import { useDispatch, useSelector } from "react-redux";
import ConfirmPopup from "../ui/ConfirmPopup";
import { AuthService } from "@/src/services/auth.service";
import { logout } from "@/src/store/slices/authSlice";
import { toast } from "react-toastify";
import { RiLockPasswordLine } from "react-icons/ri";
import { TiGlobeOutline } from "react-icons/ti";
import { RootState } from "@/src/store";
import checkRole from "@/src/app/utils/roleCheck.utils";
import { FiUserCheck, FiUser } from "react-icons/fi";
import { GoTasklist } from "react-icons/go";
import { IoKeyOutline } from "react-icons/io5";
import { MdOutlineLeaderboard } from "react-icons/md";
import { usePermissions } from "@/src/hooks/usePermissions";
import { FEATURES, PERMISSIONS } from "@/src/constants/enum";
import { FaRegUser ,FaTasks } from "react-icons/fa";
import { CiMail } from "react-icons/ci";
import { IoMailOutline } from "react-icons/io5";
import { useFeatures } from "@/src/hooks/useFeatures";
import { useTranslation } from "react-i18next";
import { LuTicket } from "react-icons/lu";
import { ChatNavLink } from "@/src/components/chat/ChatProvider";
import { FaWhatsapp, FaLinkedin, FaHandshake } from "react-icons/fa";
import { useSidebar } from "./DashboardShell";


const SubDot = () => (
  <span
    aria-hidden="true"
    className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-65"
  />
);

const SideBar = () => {
  const pathname = usePathname();
  const {t} = useTranslation()
  const { collapsed } = useSidebar();

  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [activeDashboard,setActiveDashboard] = useState<boolean >(false)

  const dispatch = useDispatch();

  const { hasPermission, canAccessReports } = usePermissions();

  const { hasFeature} = useFeatures()

  const auth = useSelector((state: RootState) => state.auth);

  const router = useRouter();
  const USER_ID = auth.user?._id;


  const handleLogout = async (): Promise<void> => {
    try {

      const {isConfirmed} = await ConfirmPopup({
  title: t("logout"),
  text: t("are_you_sure_you_want_to_logout"),
  btnTxt: t("yes_logout")
});

      if (isConfirmed) {
        const isLogout = await AuthService.logout()
        if (isLogout) {
          dispatch(logout())
          router.push("/login")
          toast.success("Logout successfully")
        }
      }
    }
    catch (error) {
      toast.error("Logout Failed")
    }

  };

  useEffect(() => {
    if (pathname.startsWith("/teams")) {
      setOpenMenu("team");
    }
    if (pathname.startsWith("/users") || pathname.startsWith("/deleteduser")) {
      setOpenMenu("user");
    }
    if (pathname.startsWith("/plans") || pathname.startsWith("/subscriptions")) {
      setOpenMenu("plans");
    }
   if ( pathname === "/companies" || pathname.startsWith("/companies/create") || pathname.startsWith("/companies/deleted-companies") ) 
    if (pathname.startsWith("/roles")) {
      setOpenMenu("user");
    }
    
    if (pathname.startsWith("/enquiry")) {
      setOpenMenu("sales")
    }
    if (pathname.startsWith("/leads") || pathname.startsWith("/sales/tasks")) {
      setOpenMenu("sales")
    }
    if (pathname.startsWith("/pipeline") || pathname.startsWith("/campaigns")) {
      setOpenMenu("sales")
    }
    if (pathname.startsWith("/deals")) {
      setOpenMenu("sales")
    }
    if (pathname.startsWith("/quotations")) {
      setOpenMenu("sales")
    }
    if (pathname.startsWith("/invoice")) {
      setOpenMenu("sales")
    }
    if (pathname.startsWith("/prospects")) {
      setOpenMenu("prospects")
    }
    if (pathname.startsWith("/people") || pathname.startsWith("/prospects")) {
      setOpenMenu("prospects")
    }
    if (
      pathname.startsWith("/communication") ||
      pathname.startsWith("/whatsapp") ||
      pathname.startsWith("/linkedin") ||
      pathname.startsWith("/emailManagement") ||
      pathname.startsWith("/message") ||
      pathname.startsWith("/telephone")
    ) {
      setOpenMenu("communication")
    }
    if (pathname.startsWith("/task")) {
      setOpenMenu("task")
    }
    if (pathname.startsWith("/category")) {
      setOpenMenu("task")
    }
    if (pathname.startsWith("/status")) {
      setOpenMenu("task")
    }
    if (pathname.startsWith("/reports") || pathname.startsWith("/report/create")) {
      setOpenMenu("task")
    }
    if (pathname.startsWith("/referral-program")) {
      setOpenMenu("referral")
    }


  }, [pathname]);

  const toggleMenu = (menu: string) => {
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  const isActive = (path: string) => pathname.startsWith(path);

  
  const isMenuActive = (menu: string) => {
    switch (menu) {
      case "team":
        return pathname.startsWith("/teams")
          
         
        case "plans":
          return pathname.startsWith("/plans") ||
          pathname.startsWith("/subscriptions")

        case "notifications":
          return pathname.startsWith("/notifications")

        case "company": // Parent menu is active for all company-related pages 
          return ( pathname === "/companies" || pathname.startsWith("/companies/create") || pathname.startsWith("/companies/deleted-companies") );

      case "sales":
        return pathname.startsWith("/enquiry") ||
          pathname.startsWith("/leads") ||
          pathname.startsWith("/sales/tasks") ||
          pathname.startsWith("/pipeline") ||
          pathname.startsWith("/campaigns") ||
          pathname.startsWith("/deals") ||
          pathname.startsWith("/quotations") ||
          pathname.startsWith("/invoice");
      case "user": return pathname.startsWith("/users") || pathname.startsWith("/deleteduser") || pathname.startsWith("/roles");
      case "prospects":
        return pathname.startsWith("/prospects");
      case "emailManagement":
        return pathname.startsWith("/templates") || pathname.startsWith("/emailManagement") || pathname.startsWith("/outbox");
      case "communication":
        return (
          pathname.startsWith("/communication") ||
          pathname.startsWith("/whatsapp") ||
          pathname.startsWith("/linkedin") ||
          pathname.startsWith("/emailManagement") ||
          pathname.startsWith("/templates") ||
          pathname.startsWith("/outbox") ||
          pathname.startsWith("/message") ||
          pathname.startsWith("/telephone")
        );
      case "task":
        return pathname.startsWith("/task")|| pathname.startsWith("/category") || pathname.startsWith("/status")|| pathname.startsWith("/reports") || pathname.startsWith("/report/create");
      case "referral":
        return pathname.startsWith("/referral-program");
      default:
        return false;
    }
  };
  const handleClick =()=>{
    setActiveDashboard(!activeDashboard)
  }

const isCompanyAdmin = auth.user?.userRole?.some(
  (role) => role.code === "COMPANY_ADMIN"
);

const isSuperAdmin = auth.user?.userRole?.some(
  (role) => role.code === "SUPER_ADMIN"
);

const canManageReferral =
  !!isCompanyAdmin ||
  hasPermission(PERMISSIONS.manageReferral) ||
  hasPermission(PERMISSIONS.settingsReferral) ||
  hasPermission(PERMISSIONS.payoutReferral);

const canAccessReferralModule =
  !isSuperAdmin &&
  !auth.isAdmin &&
  hasFeature(FEATURES.REFERRAL) &&
  (canManageReferral ||
    hasPermission(PERMISSIONS.readReferral) ||
    hasPermission(PERMISSIONS.readLead));

  const handleNavClick = (targetPath: string) => (e: React.MouseEvent) => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("app:navigation", { detail: { path: targetPath } }));
    }
    if (pathname === targetPath) {
      if (typeof window !== "undefined" && (window.location.search || window.location.hash)) {
        e.preventDefault();
        router.replace(targetPath);
      }
    }
    if (activeDashboard) {
      setActiveDashboard(false);
    }
  };


  return (
    <div className={`fixed top-0 left-0 w-72 p-6 z-100 ${activeDashboard ? "translate-x-0" : "-translate-x-full"} ${collapsed ? "lg:-translate-x-full" : "lg:translate-x-0"} transition-transform duration-300 bg-slate-50 h-screen dark:bg-gray-800 flex flex-col gap-6 border border-slate-900/15 dark:border-gray-700 `}>
      <button className={`block lg:hidden absolute z-20 left-full top-50`} onClick={handleClick} >
        <span className={`w-10 rounded-tr-xl rounded-br-xl h-10 border dark:bg-gray-800 border-slate-900/15 dark:border-gray-700  bg-slate-50 text-slate-400 hover:text-slate-500  flex justify-center items-center`}><MdKeyboardDoubleArrowRight className={`text-2xl  ${activeDashboard ?'rotate-180':''} transition-all duration-300`} /></span></button>
      <div className="h-[89vh] overflow-y-scroll flex flex-col gap-6 custom-scrollbar">
        <Link href={"/"}>
          <Image
            src="/images/trakeroo.png"
            height={200}
            width={220}
            alt={t("xonier_logo")}
            className="w-46 dark:hidden"
          />
          <Image
            src="/images/trakeroo-light.png"
            height={200}
            width={220}
            alt={t("xonier_logo")}
            className="w-46 hidden dark:block "
          />
        </Link>

        <div className="flex flex-col gap-3 ">
          <h2 className="uppercase text-xs text-gray-500 dark:text-gray-400 pl-3">
            {t('home')}
          </h2>

          <ul className="flex flex-col gap-1 ">
          
            <li>
              <Link
                href="/dashboard"
                onClick={handleNavClick("/dashboard")}
                className={`${isActive("/dashboard")
                  ? " dark:text-[#5aa8ba] text-[#01728e]   border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex items-center gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
              <span  className={`${isActive("/dashboard")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                <BiHome className="text-lg" />

              </span>
               {t("dashboard")}

              </Link>
            </li>
            {(hasPermission(PERMISSIONS.readSalesDashbord) && !auth.isAdmin )&& (
              <li>
                <Link
                  href="/sales-dashboard"
                  onClick={handleNavClick("/sales-dashboard")}
                  className={`${isActive("/sales-dashboard")
                    ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                    : "border-l-2 border-transparent"
                    } flex items-center gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
                >
                  <span  className={`${isActive("/sales-dashboard")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                  <MdOutlineLeaderboard className="text-lg" />

                  </span>
               {t("Sales Dashboard")}


                </Link>
              </li>
            )}
            {(hasPermission(PERMISSIONS.readEvent) && hasFeature(FEATURES.CALENDER)) &&
             <li>
              <Link
                href="/calender"
                onClick={handleNavClick("/calender")}
                className={`${isActive("/calender")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex items-center gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
              <span  className={`${isActive("/calender")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                
                <SlCalender className="text-lg" />
                </span>
               {t("calender")}

                
              </Link>
            </li>}

            {( hasPermission(PERMISSIONS.readProspects) && hasFeature(FEATURES.CRM) && !auth.isAdmin) &&
             <li>
              <button
                onClick={() => toggleMenu("prospects")}
                className={`${isMenuActive("prospects")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  }
               flex w-full items-center justify-between px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                <span className="flex items-center gap-3">
                   <span  className={`${isMenuActive("prospects")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                

                  <HiOutlineAdjustments className="text-lg" /></span>
                                 {t("prospects")}

                  
                </span>

                <IoChevronDown
                  className={`transition-transform ${openMenu === "prospects" ? "rotate-180" : ""
                    }`}
                />
              </button>
              <AnimatePresence>
                {openMenu === "prospects" && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="ml-8 mt-1 flex flex-col gap-1 overflow-hidden"
                  >
                    {(hasPermission(PERMISSIONS.readProspects)&& (hasFeature(FEATURES.CRM)) ) && <li>
                      <Link
                        href="/prospects/people"
                        onClick={handleNavClick("/prospects/people")}
                        className={`${isActive("/prospects/people")
                          ? "dark:text-[#5aa8ba] text-[#01728e]   border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                         <SubDot />
                         {t("people")}

                        
                      </Link>
                    </li>
                    }
                    {
                      (hasPermission(PERMISSIONS.readProspects) && (hasFeature(FEATURES.CRM)) )&& <li>
                        <Link
                          href="/prospects/company"
                          onClick={handleNavClick("/prospects/company")}
                          className={`${isActive("/prospects/company")
                            ? "dark:text-[#5aa8ba] text-[#01728e]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                            : "border-l-2 border-transparent"
                            } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                        >
                         <SubDot />
                         {t("company")}

                          
                        </Link>
                      </li>
                    }

                  </motion.ul>
                )}
              </AnimatePresence>
            </li>}
            { (hasPermission(PERMISSIONS.readNote) && (hasFeature(FEATURES.NOTE))) && <li>
              <Link
                href="/notes"
                onClick={handleNavClick("/notes")}
                className={`${isActive("/notes")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex items-center gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                       <span  className={`${isActive("/notes")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                <TbNotes className="text-lg" />
                </span>
                {t("notes")}
              </Link>
            </li>}
              {
             <li>
              <Link
                href="/notifications"
                onClick={handleNavClick("/notifications")}
                className={`${isActive("/notifications")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex items-center gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
              <span  className={`${isActive("/notifications")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                
                <MdOutlineNotificationsActive className="text-lg" />
                </span>
                      {t("notifications")}
                
              </Link>
            </li>}
            
           

            {(auth.isAdmin) && <li>
              <button
                onClick={() => toggleMenu("plans")}
                className={`${isMenuActive("plans")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex w-full items-center justify-between px-2 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                <span className="flex items-center gap-2 whitespace-nowrap">
                  <span  className={`${isMenuActive("plans")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                  
                  <FiUser className="text-lg" />
                  </span>
                  {t("plans_and_subscriptions")}
                </span>

                <IoChevronDown
                  className={`transition-transform ${openMenu === "plans" ? "rotate-180" : ""
                    }`}
                />
              </button>

              <AnimatePresence>
                {openMenu === "plans" && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="ml-8 mt-1 flex flex-col gap-1 overflow-hidden"
                  >
                    
                    { <li>
                      <Link
                        href="/plans"
                        onClick={handleNavClick("/plans")}
                        className={`${isActive("/plans")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("plans")}
                      </Link>
                    </li>}
                    { <li>
                        <Link
                          href="/subscriptions"
                          onClick={handleNavClick("/subscriptions")}
                          className={`${isActive("/subscriptions")
                            ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                            : "border-l-2 border-transparent"
                            } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                        >
                          <SubDot />
                          {t("subscriptions")}
                          </Link>
                      </li>
                    }
                  </motion.ul>
                )}
              </AnimatePresence>
            </li>}

            {(auth.isAdmin) && <li>
              <button
                onClick={() => toggleMenu("company")}
                className={`${isMenuActive("company")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex w-full items-center justify-between px-2 py-2.5 whitespace-nowrap rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                <span className="flex items-center gap-2">
                  <span  className={`${isMenuActive("company")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>


                  <BsBuildingGear className="text-lg " /></span>
                  {t("company_management")}
                </span>

                <IoChevronDown
                  className={`transition-transform ${openMenu === "company" ? "rotate-180" : ""
                    }`}
                />
              </button>

              <AnimatePresence>
                {openMenu === "company" && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="ml-8 mt-1 flex flex-col gap-1 overflow-hidden"
                  >
                    
                    { <li>
                      <Link
                        href="/companies"
                        onClick={handleNavClick("/companies")}
                        className={`${pathname === "/companies"
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 px-3 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent px-4"
                          } flex items-center gap-2.5  py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("companies")}
                      </Link>
                    </li>}
                    { <li>
                      <Link
                        href="/companies/create"
                        onClick={handleNavClick("/companies/create")}
                        className={`${isActive("/companies/create")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("create_companies")}
                      </Link>
                    </li>}
                    { <li>
                      <Link
                        href="/companies/deleted-companies"
                        onClick={handleNavClick("/companies/deleted-companies")}
                        className={`${isActive("/companies/deleted-companies")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("deleted_companies")}
                      </Link>
                    </li>}
                    
                  </motion.ul>
                )}
              </AnimatePresence>
            </li>}

          
            {
              (((hasPermission(PERMISSIONS.readTask)) || hasPermission(PERMISSIONS.taskCategoryRead) || hasPermission(PERMISSIONS.taskStatusRead)) && (hasFeature(FEATURES.TASK)) && !auth.isAdmin) && <li>
                 <button
                onClick={() => toggleMenu("task")}
                className={`${isMenuActive("task")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex w-full items-center justify-between px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                <span className="flex items-center gap-3">
                  <span  className={`${isMenuActive("task")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                    <GoTasklist  className="text-lg"/>
                  </span>
                  {t("task_management")}
                </span>

                <IoChevronDown
                  className={`transition-transform ${openMenu === "task" ? "rotate-180" : ""
                    }`}
                />
              </button>
              <AnimatePresence>
                {openMenu === "task" && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="ml-8 mt-1 flex flex-col gap-1 overflow-hidden"
                  >
                    {( hasPermission(PERMISSIONS.readTask) &&  (hasFeature(FEATURES.TASK)) ) && <li>
                      <Link
                        href="/task"
                        onClick={handleNavClick("/task")}
                        className={`${isActive("/task")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("tasks")}
                      </Link>
                    </li>}
                    
                    {(hasPermission(PERMISSIONS.taskCategoryRead)&&  (hasFeature(FEATURES.TASK))) && <li>
                      <Link
                        href="/category"
                        onClick={handleNavClick("/category")}
                        className={`${isActive("/category")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        Department Workflows
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.taskStatusRead) && (hasFeature(FEATURES.TASK))) && <li>
                      <Link
                        href="/status"
                        onClick={handleNavClick("/status")}
                        className={`${isActive("/status")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("task_status")}
                      </Link>
                    </li>}
                    {
                      (hasPermission(PERMISSIONS.readTaskReport)&&  (hasFeature(FEATURES.TASK))) && <li>
                        <Link
                          href="/reports"
                          onClick={handleNavClick("/reports")}
                          className={`${isActive("/reports")
                            ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                            : "border-l-2 border-transparent"
                            } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                        >
                          <SubDot />
                          {t("task_reports")}
                        </Link>
                      </li>
                    }
                    {
                      (hasPermission(PERMISSIONS.createTaskReport)&&  (hasFeature(FEATURES.TASK))) && <li>
                        <Link
                          href={`/report/create/${USER_ID||"new"}`}
                          onClick={handleNavClick(`/report/create/${USER_ID||"new"}`)}
                          className={`${isActive(`/report/create/${USER_ID||"new"}`)
                            ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                            : "border-l-2 border-transparent"
                            } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                        >
                          <SubDot />
                          {t("today's_task")}
                        </Link>
                      </li>
                    }
                  </motion.ul>
                )}
              </AnimatePresence>
              </li>
            }

            {(hasPermission(PERMISSIONS.readUser) || hasPermission(PERMISSIONS.deletedUserView)) && <li>
              <button
                onClick={() => toggleMenu("user")}
                className={`${isMenuActive("user")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex w-full items-center justify-between px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                <span className="flex items-center gap-3">
                  <span className={`${isMenuActive("user") ?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`} >
                  <FiUser className="text-lg" />

                  </span>
                  {t("user_management")}
                </span>

                <IoChevronDown
                  className={`transition-transform ${openMenu === "user" ? "rotate-180" : ""
                    }`}
                />
              </button>

              <AnimatePresence>
                {openMenu === "user" && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="ml-8 mt-1 flex flex-col gap-1 overflow-hidden"
                  >
                    
                    {hasPermission(PERMISSIONS.readUser) && <li>
                      <Link
                        href="/users"
                        onClick={handleNavClick("/users")}
                        className={`${isActive("/users")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("users")}
                      </Link>
                    </li>}
                    {hasPermission(PERMISSIONS.readRole) && <li>
                      <Link
                        href="/roles"
                        onClick={handleNavClick("/roles")}
                        className={`${isActive("/roles")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("roles")}
                      </Link>
                    </li>}
                    {
                      hasPermission(PERMISSIONS.deletedUserView) && <li>
                        <Link
                          href="/deleteduser"
                          onClick={handleNavClick("/deleteduser")}
                          className={`${isActive("/deleteduser")
                            ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                            : "border-l-2 border-transparent"
                            } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                        >
                          <SubDot />
                          {t("deleted_users")}
                          </Link>
                      </li>
                    }
                  </motion.ul>
                )}
              </AnimatePresence>
            </li>}
            { !isSuperAdmin && ( hasPermission(PERMISSIONS.readRole) || hasPermission(PERMISSIONS.createTeam) || hasPermission(PERMISSIONS.readTeamCategory) || hasPermission(PERMISSIONS.readTeam)) && <li>
              <button
                onClick={() => toggleMenu("team")}
                className={`${isMenuActive("team")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex w-full items-center justify-between px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                <span className="flex items-center gap-3">
                   <span className={`${isMenuActive("team") ?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`} >


                  <AiOutlineTeam className="text-lg" />
                  </span>
                  {t("team_management")}
                </span>

                <IoChevronDown
                  className={`transition-transform ${openMenu === "team" ? "rotate-180" : ""
 }`}
                />
              </button>

              <AnimatePresence>
                {openMenu === "team" && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="ml-8 mt-1 flex flex-col gap-1 overflow-hidden"
                  >
                    
                    {(hasPermission(PERMISSIONS.readTeamCategory) && !auth.isAdmin ) && <li>
                      <Link
                        href="/teams/categories"
                        onClick={handleNavClick("/teams/categories")}
                        className={`${isActive("/teams/categories")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        Departments
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readTeam)&& !auth.isAdmin) && <li>
                      <Link
                        href="/teams"
                        onClick={handleNavClick("/teams")}
                        className={`${(isActive("/teams") && !isActive("/teams/categories"))
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("teams")}
                      </Link>
                    </li>}
                    
                  </motion.ul>
                )}
              </AnimatePresence>
            </li>}

            {(( hasPermission(PERMISSIONS.readCampaign) || hasPermission(PERMISSIONS.readEnquiry) || hasPermission(PERMISSIONS.readLead) || hasPermission(PERMISSIONS.readDeal) || hasPermission(PERMISSIONS.readQuote) || hasPermission(PERMISSIONS.readInvoice))  &&  (hasFeature(FEATURES.SALES)) && !auth.isAdmin) && <li>
              <button
                onClick={() => toggleMenu("sales")}
                className={`${isMenuActive("sales")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba] "
                  : "border-l-2 border-transparent"
                  } flex w-full items-center justify-between px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                <span className="flex items-center gap-3">
                   <span className={`${isMenuActive("sales") ?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`} >
                  <BsBarChart className="text-lg" />
                  </span>
                  {t("sales")}
                </span>

                <IoChevronDown
                  className={`transition-transform ${openMenu === "sales" ? "rotate-180" : ""
                    }`}
                />
              </button>

              <AnimatePresence>
                {openMenu === "sales" && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="ml-8 mt-1 flex flex-col gap-1 overflow-hidden"
                  >
                    {(hasPermission(PERMISSIONS.readDeal) && hasFeature(FEATURES.CRM)) && <li>
                      <Link href="/pipeline" onClick={handleNavClick("/pipeline")}
                        className={`${isActive("/pipeline") ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]" : "border-l-2 border-transparent"} flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}>
                        <SubDot />
                        {t("pipeline", { defaultValue: "Pipeline" })}
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readLead) &&  (hasFeature(FEATURES.CRM))) && <li>
                      <Link
                        href="/leads"
                        onClick={handleNavClick("/leads")}
                        className={`${isActive("/leads")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("leads")}
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readLead) && hasFeature(FEATURES.CRM)) && <li>
                      <Link href="/sales/tasks" onClick={handleNavClick("/sales/tasks")}
                        className={`${isActive("/sales/tasks") ? "text-[#01728e] dark:text-[#5aa8ba] border-[#01728e] bg-[#01728e]/10 dark:bg-[#01728e]/20" : "border-transparent"} flex items-center gap-2.5 rounded-md border-l-2 px-3 py-2 text-sm hover:bg-cyan-600/5`}>
                        <SubDot />
                        {t("sales_tasks_nav", { defaultValue: "Tasks" })}
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readDeal) &&  (hasFeature(FEATURES.CRM))) && <li>
                      <Link
                        href="/deals"
                        onClick={handleNavClick("/deals")}
                        className={`${isActive("/deals")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("deals")}
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readDeal) && hasFeature(FEATURES.CRM)) && <li>
                      <Link href="/revenue-forecast" onClick={handleNavClick("/revenue-forecast")}
                        className={`${isActive("/revenue-forecast") ? "text-[#01728e] dark:text-[#5aa8ba] border-l-2 border-[#01728e] bg-[#01728e]/10 dark:bg-[#01728e]/20" : "border-l-2 border-transparent"} flex items-center gap-2.5 rounded-md px-3 py-2 text-sm hover:bg-cyan-600/5`}>
                        <SubDot />
                        Revenue forecast
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readQuote) &&  (hasFeature(FEATURES.CRM))) && <li>
                      <Link
                        href="/quotations"
                        onClick={handleNavClick("/quotations")}
                        className={`${isActive("/quotations")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("quotations")}
                      </Link>
                    </li>}
                    {hasFeature(FEATURES.CRM) && <li>
                      <Link
                        href="/contracts"
                        onClick={handleNavClick("/contracts")}
                        className={`${isActive("/contracts")
                          ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        Contracts &amp; E-Sign
                      </Link>
                    </li>}
                    {hasFeature(FEATURES.CRM) && <li>
                      <Link
                        href="/renewals"
                        onClick={handleNavClick("/renewals")}
                        className={`${isActive("/renewals")
                          ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        Subscriptions &amp; Renewals
                      </Link>
                    </li>}
                    {hasFeature(FEATURES.CRM) && <li>
                      <Link
                        href="/projects"
                        onClick={handleNavClick("/projects")}
                        className={`${isActive("/projects")
                          ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        Projects &amp; Timesheets
                      </Link>
                    </li>}
                    {hasFeature(FEATURES.CRM) && <li>
                      <Link
                        href="/customer-success"
                        onClick={handleNavClick("/customer-success")}
                        className={`${isActive("/customer-success")
                          ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        Customer Success
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readInvoice) &&  (hasFeature(FEATURES.CRM))) && <li>
                      <Link
                        href="/invoice"
                        onClick={handleNavClick("/invoice")}
                        className={`${isActive("/invoice")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("invoice")}
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readCampaign) &&  (hasFeature(FEATURES.CRM))) && <li>
                      <Link
                        href="/campaigns"
                        onClick={handleNavClick("/campaigns")}
                        className={`${isActive("/campaigns")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("campaigns", { defaultValue: "Campaigns" })}
                      </Link>
                    </li>}
                    {(hasPermission(PERMISSIONS.readEnquiry)&&  (hasFeature(FEATURES.CRM))) && <li>
                      <Link
                        href="/enquiry"
                        onClick={handleNavClick("/enquiry")}
                        className={`${isActive("/enquiry")
                          ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                          : "border-l-2 border-transparent"
                          } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                      >
                        <SubDot />
                        {t("enquiry")}
                      </Link>
                    </li>}
                  </motion.ul>
                )}
              </AnimatePresence>
            </li>}
            {canAccessReferralModule && <li>
              <button
                onClick={() => toggleMenu("referral")}
                className={`${isMenuActive("referral")
                  ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex w-full items-center justify-between px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                <span className="flex items-center gap-3">
                  <span className={`${isMenuActive("referral") ? "bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl" : ""}`}>
                    <FaHandshake className="text-lg" />
                  </span>
                  {t("referral_program", { defaultValue: "Referral Program" })}
                </span>
                <IoChevronDown
                  className={`transition-transform ${openMenu === "referral" ? "rotate-180" : ""}`}
                />
              </button>

              <AnimatePresence>
                {openMenu === "referral" && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="ml-8 mt-1 flex flex-col gap-1 overflow-hidden"
                  >
                    {canManageReferral ? (
                      <>
                        <li>
                          <Link
                            href="/referral-program"
                            onClick={handleNavClick("/referral-program")}
                            className={`${pathname === "/referral-program"
                              ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                              : "border-l-2 border-transparent"
                              } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                          >
                            <SubDot />
                            Overview
                          </Link>
                        </li>
                        <li>
                          <Link
                            href="/referral-program/partners"
                            onClick={handleNavClick("/referral-program/partners")}
                            className={`${isActive("/referral-program/partners")
                              ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                              : "border-l-2 border-transparent"
                              } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                          >
                            <SubDot />
                            Partners
                          </Link>
                        </li>
                        <li>
                          <Link
                            href="/referral-program/commission-plans"
                            onClick={handleNavClick("/referral-program/commission-plans")}
                            className={`${isActive("/referral-program/commission-plans")
                              ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                              : "border-l-2 border-transparent"
                              } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                          >
                            <SubDot />
                            Commission Plans
                          </Link>
                        </li>
                        <li>
                          <Link
                            href="/referral-program/leads"
                            onClick={handleNavClick("/referral-program/leads")}
                            className={`${isActive("/referral-program/leads")
                              ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                              : "border-l-2 border-transparent"
                              } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                          >
                            <SubDot />
                            Referral Leads
                          </Link>
                        </li>
                        <li>
                          <Link
                            href="/referral-program/open-pool"
                            onClick={handleNavClick("/referral-program/open-pool")}
                            className={`${isActive("/referral-program/open-pool")
                              ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                              : "border-l-2 border-transparent"
                              } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                          >
                            <SubDot />
                            Open Pool
                          </Link>
                        </li>
                        {(isCompanyAdmin || hasPermission(PERMISSIONS.payoutReferral)) && (
                          <li>
                            <Link
                              href="/referral-program/payouts"
                              onClick={handleNavClick("/referral-program/payouts")}
                              className={`${isActive("/referral-program/payouts")
                                ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                                : "border-l-2 border-transparent"
                                } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                            >
                              <SubDot />
                              Payouts
                            </Link>
                          </li>
                        )}
                        {(isCompanyAdmin || hasPermission(PERMISSIONS.settingsReferral)) && (
                          <li>
                            <Link
                              href="/referral-program/settings"
                              onClick={handleNavClick("/referral-program/settings")}
                              className={`${isActive("/referral-program/settings")
                                ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                                : "border-l-2 border-transparent"
                                } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                            >
                              <SubDot />
                              Rules & Settings
                            </Link>
                          </li>
                        )}
                      </>
                    ) : (
                      <>
                        <li>
                          <Link
                            href="/referral-program/my-leads"
                            onClick={handleNavClick("/referral-program/my-leads")}
                            className={`${isActive("/referral-program/my-leads")
                              ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                              : "border-l-2 border-transparent"
                              } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                          >
                            <SubDot />
                            My Referral Leads
                          </Link>
                        </li>
                        <li>
                          <Link
                            href="/referral-program/open-pool"
                            onClick={handleNavClick("/referral-program/open-pool")}
                            className={`${isActive("/referral-program/open-pool")
                              ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                              : "border-l-2 border-transparent"
                              } flex items-center gap-2.5 px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                          >
                            <SubDot />
                            Open Pool
                          </Link>
                        </li>
                      </>
                    )}
                  </motion.ul>
                )}
              </AnimatePresence>
            </li>}
            {canAccessReports && hasFeature(FEATURES.CRM) && (hasPermission(PERMISSIONS.readLead) || hasPermission(PERMISSIONS.readDeal) || hasPermission(PERMISSIONS.readQuote)) && (
              <li>
                <Link
                  href="/crm-reports"
                  onClick={handleNavClick("/crm-reports")}
                  aria-current={isActive("/crm-reports") ? "page" : undefined}
                  className={`${isActive("/crm-reports")
                    ? "border-[#01728e] bg-[#01728e]/10 text-[#01728e] dark:bg-[#01728e]/20 dark:text-[#5aa8ba]"
                    : "border-transparent"} flex items-center gap-3 rounded-md border-l-2 px-4 py-2.5 text-sm transition-colors hover:bg-cyan-600/10`}
                >
                  <TbReportAnalytics className="text-lg" />
                  {t("reports", { defaultValue: "Reports" })}
                </Link>
              </li>
            )}
            {hasPermission(PERMISSIONS.readTicket) && hasFeature(FEATURES.CRM) && !auth.isAdmin && (
              <li>
                <Link
                  href="/customer-support"
                  onClick={handleNavClick("/customer-support")}
                  aria-current={isActive("/customer-support") ? "page" : undefined}
                  className={`${isActive("/customer-support")
                    ? "border-[#01728e] bg-[#01728e]/10 text-[#01728e] dark:bg-[#01728e]/20 dark:text-[#5aa8ba]"
                    : "border-transparent"} flex items-center gap-3 rounded-md border-l-2 px-4 py-2.5 text-sm transition-colors hover:bg-cyan-600/10`}
                >
                  <LuTicket className="text-lg" />
                  {t("customer_support", { defaultValue: "Customer Support" })}
                </Link>
              </li>
            )}
            {((hasPermission(PERMISSIONS.readClient) || hasPermission(PERMISSIONS.readLead) || hasPermission(PERMISSIONS.readDeal)) && (hasFeature(FEATURES.CRM)) && !auth.isAdmin) && <li>
              <Link
                href="/clients"
                onClick={handleNavClick("/clients")}
                className={`${(isActive("/clients") || isActive("/organizations"))
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex items-center gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                       <span  className={`${(isActive("/clients") || isActive("/organizations")) ? 'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                <FiUserCheck className="text-lg" />
                </span>
                {t("clients")}
              </Link>
            </li>}
            {!auth.isAdmin && (auth.user?.companyId || ((hasPermission(PERMISSIONS.readTemplate) || hasPermission(PERMISSIONS.createTemplate) || hasPermission(PERMISSIONS.readEmailLog) || hasPermission(PERMISSIONS.emailProspects)) && hasFeature(FEATURES.CRM))) && (
              <li>
                <button
                  type="button"
                  onClick={() => toggleMenu("communication")}
                  className={`${isMenuActive("communication")
                    ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                    : "border-l-2 border-transparent"
                    } flex w-full items-center justify-between px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
                >
                  <span className="flex items-center gap-3">
                    <span className={`${isMenuActive("communication") ? "bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl" : ""}`}>
                      <IoMailOutline className="text-lg" />
                    </span>
                    Communication
                  </span>
                  <IoChevronDown
                    className={`transition-transform ${openMenu === "communication" ? "rotate-180" : ""}`}
                  />
                </button>

                <AnimatePresence>
                  {openMenu === "communication" && (
                    <motion.ul
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25 }}
                      className="ml-6 mt-1 flex flex-col gap-1 overflow-hidden"
                    >
                      {auth.user?.companyId && (
                        <li>
                          <ChatNavLink />
                        </li>
                      )}
                      {auth.user?.companyId && (
                        <li>
                          <Link
                            href="/whatsapp"
                            onClick={handleNavClick("/whatsapp")}
                            className={`${isActive("/whatsapp")
                              ? "dark:text-emerald-300 text-emerald-700 dark:bg-slate-700 bg-emerald-50 border-emerald-600"
                              : "border-transparent"
                              } flex items-center gap-2.5 border-l-2 px-3 py-2 rounded-md text-sm hover:bg-emerald-600/10 transition-all`}
                          >
                            <FaWhatsapp className="text-base" />
                            WhatsApp
                          </Link>
                        </li>
                      )}
                      {auth.user?.companyId && (
                        <li>
                          <Link
                            href="/linkedin"
                            onClick={handleNavClick("/linkedin")}
                            className={`${isActive("/linkedin")
                              ? "dark:text-sky-300 text-sky-700 dark:bg-slate-700 bg-sky-50 border-sky-600"
                              : "border-transparent"
                              } flex items-center gap-2.5 border-l-2 px-3 py-2 rounded-md text-sm hover:bg-sky-600/10 transition-all`}
                          >
                            <FaLinkedin className="text-base" />
                            LinkedIn
                          </Link>
                        </li>
                      )}
                      {(hasPermission(PERMISSIONS.readTemplate) || hasPermission(PERMISSIONS.createTemplate) || hasPermission(PERMISSIONS.readEmailLog) || hasPermission(PERMISSIONS.emailProspects)) && hasFeature(FEATURES.CRM) && (
                        <li>
                          <Link
                            href="/emailManagement/mail"
                            onClick={handleNavClick("/emailManagement/mail")}
                            className={`${isMenuActive("emailManagement")
                              ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                              : "border-l-2 border-transparent"
                              } flex items-center gap-2.5 px-3 py-2 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
                          >
                            <IoMailOutline className="text-base" />
                            {t("emailManagement")}
                          </Link>
                        </li>
                      )}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </li>
            )}
{/* 
              <li>
              <Link
                href="/support"
                className={`${isActive("/support")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex items-center gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                       <span  className={`${isActive("/support")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                <BiSupport className="text-lg" />
                </span>
                {t("supports")}
              </Link>
            </li> */}
            {(auth.isAdmin)  && <li>
              <Link
                href="/query"
                onClick={handleNavClick("/query")}
                className={`${isActive("/query")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } flex items-center gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all`}
              >
                       <span  className={`${isActive("/query")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                <TbNotes className="text-lg" />
                </span>
                {t("query")}
              </Link>
            </li>}
           
            {/* {
              hasPermission(PERMISSIONS.readOTP) && <li>
                
                <Link
                  href="/otp"
                  className={`${isActive("/otp")
                    ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                    : "border-l-2 border-transparent"
                    } block px-3 py-2 text-sm rounded-md hover:bg-cyan-600/5 transition-all`}
                >
                  <span className="flex items-center gap-3">

                         <span  className={`${isActive("/otp")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                  <IoKeyOutline className="text-lg" />

                    </span>

                  OTP
                  </span>
                </Link>
              </li>
            } */}
          </ul>
        </div>
    
        <div className="flex flex-col gap-3">
          <h2 className="uppercase text-xs text-gray-500 dark:text-gray-400 pl-3">
            {t("auth")}
          </h2>
          <ul className="flex flex-col gap-1 w-full">
            <li>
              <button
                onClick={() => handleLogout()}
                className={`w-full flex items-center cursor-pointer gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all border-l-2 border-transparent`}
              >
                <MdOutlineLogout className="text-lg" />
                {t("logout")}
              </button>
            </li>
            <li>
             <div
                  onClick={() => router.push(`/users/${auth?.user?.id}`)}
                  className={`${
                    isActive("/profile")
                      ? "dark:text-[#5aa8ba] text-[#01728e] border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                      : "border-l-2 border-transparent"
                  } w-full flex items-center cursor-pointer gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all capitalize`}
                >
                  <span
                    className={`${
                      isActive("/profile")
                        ? "bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl"
                        : ""
                    }`}
                  >
                    <FaRegUser className="text-lg" />
                  </span>

                  {t("profile")}
                </div>
            </li>
            <li>
              <Link
                href={"/reset-password"}
                className={`${isActive("/reset-password")
                  ? "dark:text-[#5aa8ba] text-[#01728e] dark:text-[#5aa8ba]  border-l-2 bg-[#01728e]/10 dark:bg-[#01728e]/20 border-[#01728e] dark:border-[#5aa8ba]"
                  : "border-l-2 border-transparent"
                  } w-full flex items-center cursor-pointer gap-3 px-4 py-2.5 rounded-md text-sm hover:bg-cyan-600/10 transition-all capitalize`}
              >
                       <span  className={`${isActive("/reset-password")?'bg-[#01728e]/10 dark:bg-[#01728e]/20 text-[#01728e] dark:text-[#5aa8ba] w-8 border border-[#01728e] dark:border-none items-center h-8 flex justify-center rounded-xl':'' }`}>
                <RiLockPasswordLine className="text-lg" />
                </span>
                {t("reset_password")}
              </Link>
            </li>

          </ul>
        </div>
         
      </div>
    </div>
  );
};

export default SideBar;
