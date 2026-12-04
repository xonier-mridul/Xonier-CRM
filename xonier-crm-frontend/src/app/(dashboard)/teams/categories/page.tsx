"use client";
import { SIDEBAR_WIDTH } from "@/src/constants/constants";
import React, { JSX, useState, useEffect, ChangeEvent, ChangeEventHandler, FormEvent, useRef } from "react";
import { IoIosSearch } from "react-icons/io";
import { FiUserPlus } from "react-icons/fi";
import axios from "axios";
import extractErrorMessages from "@/src/app/utils/error.utils";
import { toast } from "react-toastify";
import { TeamCategoryService } from "@/src/services/teamCategory.service";
import {
  DEPARTMENT_ARCHETYPES,
  DepartmentType,
  getDepartmentArchetypeMeta,
  TeamCategory,
  TeamCategoryCreatePayload,
} from "@/src/types/team/team.types";
import { MdOutlineEdit, MdDeleteOutline } from "react-icons/md";
import { FaRegEye } from "react-icons/fa";
import Link from "next/link";
import { GoDotFill } from "react-icons/go";
import Pagination from "@/src/components/common/pagination";
import { usePermissions } from "@/src/hooks/usePermissions";
import { PERMISSIONS } from "@/src/constants/enum";
import BlurryBackground from "@/src/components/common/BlurryBackground";
import { FaPlus, FaXmark } from "react-icons/fa6";
import Input from "@/src/components/ui/Input";
import FormButton from "@/src/components/ui/FormButton";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import ErrorComponent from "@/src/components/ui/ErrorComponent";
import SuccessComponent from "@/src/components/ui/SuccessComponent";
import Skeleton from "react-loading-skeleton";
import { useTranslation } from "react-i18next";
import { FormatDate } from "@/src/components/common/FormateDate";
import PageLimit from "@/src/components/common/PageLimit";

const page = (): JSX.Element => {
  const { t } = useTranslation();
  const [isPopupShow, setIsPopupShow] = useState<boolean>(false);

 
  const [isViewPopupShow, setIsViewPopupShow] = useState<boolean>(false);
  const [viewData, setViewData] = useState<TeamCategory | null>(null);


  const [err, setErr] = useState<string | string[]>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageLimit, setPageLimit] = useState<number>(10);
  const [teamCatData, setTeamCateData] = useState<TeamCategory[]>([]);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [search, setSearch] = useState<string>("");
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const [formData, setFormData] = useState<TeamCategoryCreatePayload>({
    name: "",
    description: "",
    departmentType: "sales",
  });
  const [showSuccess, setShowSuccess] = useState<string>("")

  const { hasPermission } = usePermissions();

  const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
  };

  const getTeamCategoryData = async () => {
    setIsLoading(true);
    setErr("");
    try {
      const result = await TeamCategoryService.getAll({
        page: currentPage,
        limit: pageLimit,
        search: search
      });
      if (result.status === 200) {
        const data = result.data.data;
        setTeamCateData(data.data);
        setCurrentPage(Number(data.page));
        setPageLimit(Number(data.limit));
        setTotalPages(Number(data.totalPages));
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const messages = extractErrorMessages(error);
        setErr(messages);
        toast.error(`${messages}`);
      } else {
        setErr(["Something went wrong"]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    getTeamCategoryData();
  }, [currentPage, pageLimit]);
  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => {
      getTeamCategoryData();
    }, 500);
    
  }, [search]);
  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setLoading(true)
    try {
      const result = await TeamCategoryService.create(formData)
      if (result.status === 201) {
        setFormData({ name: "", description: "", departmentType: "sales" })
        toast.success("Department created successfully")
        setIsPopupShow(false)
        setShowSuccess("Department created successfully")
        await getTeamCategoryData()
        setTimeout(() => { setShowSuccess("") }, 3000);
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const messages = extractErrorMessages(error);
        setErr(messages);
        toast.error(`${messages}`);
      } else {
        setErr(["Something went wrong"]);
      }
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async (id: string) => {
    setErr("")
    try {
      if (!id) {
        toast.info("category Id not found")
        return
      }
      const {isConfirmed} = await ConfirmPopup({ title: "Are you sure", text: "are you sure", btnTxt: "Yes, delete" })
      if (isConfirmed) {
        const response = await TeamCategoryService.delete(id)
        if (response.status === 200) {
          await getTeamCategoryData()
          toast.success("Department deleted successfully")
          setShowSuccess("Department deleted successfully")
          setTimeout(() => { setShowSuccess("") }, 3000);
        }
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const messages = extractErrorMessages(error);
        setErr(messages);
        toast.error(`${messages}`);
      } else {
        setErr(["Something went wrong"]);
      }
    }
  };


  const handleView = (item: TeamCategory) => {
    setViewData(item);
    setIsViewPopupShow(true);
  };
      const [limitOpen, setLimitOpen] = useState(false);
  const limits = [10, 20, 30, 40];
   const handleLimit = (n: number) => {
      setPageLimit(Number(n));
      setCurrentPage(1);
    };


  return (
    <>

      {isPopupShow && (
        <>
          <BlurryBackground onClick={() => setIsPopupShow(false)}/>
          <div
            className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 
            bg-white dark:bg-gray-700 p-6 rounded-xl w-162 z-200
            flex flex-col gap-5 shadow-xl"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold dark:text-white">Create Department</h2>
              <button onClick={() => setIsPopupShow(false)}>
                <FaXmark className="text-xl text-gray-500 hover:text-red-500 cursor-pointer hover:rotate-90 transition-all duration-300" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4">
              <Input
                label="Department Name"
                name="name"
                placeholder="e.g. Sales, Development, Marketing, HR"
                value={formData.name}
                onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                required
              />
              <div className="flex flex-col gap-1.5 w-full">
                <label htmlFor="departmentType" className="text-sm font-medium text-gray-700 dark:text-gray-200 flex gap-1.5 items-center">
                  Department Function (Report Profile)
                  <span className="text-red-500 text-base">*</span>
                </label>
                <select
                  id="departmentType"
                  name="departmentType"
                  value={formData.departmentType ?? "sales"}
                  onChange={(e) => setFormData((prev) => ({ ...prev, departmentType: e.target.value as DepartmentType }))}
                  className="w-full px-3 py-2.5 rounded-md border bg-white dark:bg-gray-700 text-black dark:text-white border-gray-300 dark:border-gray-300/30 focus:outline-none focus:ring-2 focus:ring-cyan-500 text-sm"
                >
                  {DEPARTMENT_ARCHETYPES.map((arch) => (
                    <option key={arch.value} value={arch.value}>
                      {arch.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 dark:text-slate-300">
                  {getDepartmentArchetypeMeta(formData.departmentType).reportHint}
                </p>
              </div>
              <div className="flex flex-col gap-1 w-full">
                 <label className="text-sm font-medium text-gray-700 dark:text-gray-200 capitalize flex gap-2">
 {t("description_2")}
    <span className="text-red-500 text-xl">*</span>
              </label>
                <textarea
                  name="description"
                  id="description"
                  className="w-full px-3 py-2 rounded-md border
                    bg-white dark:bg-gray-700 text-black dark:text-white
                    border-gray-300 dark:border-gray-300/30
                    disabled:opacity-60 disabled:cursor-not-allowed
                    focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  rows={5}
                  value={formData.description}
                  onChange={(e) => handleChange(e)}
                  placeholder={t("write_your_description")}
                />
              </div>
              {err && <div className="flex items-center justify-end w-full"><p className="text-red-500">{err}</p></div>}
              <FormButton isLoading={loading} disabled={formData.name === "" || formData.description === ""}>{t("submit")}</FormButton>
            </form>
          </div>
        </>
      )}

     
      {isViewPopupShow && viewData && (
        <>
          <BlurryBackground onClick={() => { setIsViewPopupShow(false); setViewData(null); }}/>
          <div
            className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-200
            w-[580px] rounded-2xl overflow-hidden shadow-2xl
            bg-white dark:bg-gray-800
            border border-slate-200/60 dark:border-slate-700/60"
            style={{ boxShadow: "0 25px 60px -12px rgba(0,0,0,0.25), 0 0 0 1px rgba(0,0,0,0.05)" }}
          >

            <div className="relative bg-gradient-to-br from-cyan-600 via-cyan-500 to-indigo-600 px-6 pt-6 pb-10 overflow-hidden">

              <div className="absolute -top-6 -right-6 w-32 h-32 rounded-full bg-white/10" />
              <div className="absolute -bottom-8 -left-4 w-24 h-24 rounded-full bg-white/10" />
              <div className="absolute top-4 right-20 w-10 h-10 rounded-full bg-white/10" />

              {/* Close button */}
              <button
                onClick={() => { setIsViewPopupShow(false); setViewData(null); }}
                className="absolute z-150 cursor-pointer  top-4 right-4 w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-all duration-200 hover:rotate-90"
              >
                <FaXmark className="text-white text-sm" />
              </button>


              <div className="relative flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center border border-white/30 shadow-lg">
                  <span className="text-white text-2xl font-bold capitalize">
                    {viewData.name.charAt(0)}
                  </span>
                </div>
                <div>
                  <h2 className="text-white text-xl font-bold capitalize leading-tight">
                    {viewData.name}
                  </h2>
                  <p className="text-cyan-100 text-sm font-mono mt-0.5">
                    /{viewData.slug}
                  </p>
                </div>
              </div>


              <div className="relative flex items-center gap-2 mt-4">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold
                    ${viewData.isActive
                      ? "bg-green-400/20 text-green-100 border border-green-300/30"
                      : "bg-orange-400/20 text-orange-100 border border-orange-300/30"
                    }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${viewData.isActive ? "bg-green-300" : "bg-orange-300"}`} />
                  {viewData.isActive ? "Active" : "Inactive"}
                </span>
                {viewData.isDefault && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-yellow-400/20 text-yellow-100 border border-yellow-300/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-yellow-300" />
                    {t("default")}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/20 text-white border border-white/30">
                  {getDepartmentArchetypeMeta(viewData.departmentType).label}
                </span>
              </div>
            </div>

            <div className="relative -mt-5 mx-4 bg-white dark:bg-gray-700 rounded-xl shadow-md border border-slate-100 dark:border-slate-600 p-5 grid grid-cols-2 gap-4">

              <div className="flex flex-col gap-1 p-3 rounded-lg bg-slate-50 dark:bg-gray-600/50">
                <span className="text-[10px] uppercase tracking-widest text-slate-400 dark:text-slate-300 font-semibold">{t("created_at")}</span>
                <span className="text-slate-700 dark:text-white text-sm font-medium">
                  {FormatDate(viewData.createdAt)}
                </span>
              </div>


              <div className="flex flex-col gap-1 p-3 rounded-lg bg-slate-50 dark:bg-gray-600/50">
                <span className="text-[10px] uppercase tracking-widest text-slate-400 dark:text-slate-300 font-semibold">{t("updated_at")}</span>
                <span className="text-slate-700 dark:text-white text-sm font-medium">
                  {viewData.updatedAt
                    ? FormatDate(viewData.updatedAt)
                    : "—"}
                </span>
              </div>
            </div>


            {viewData.description && (
              <div className="mx-4 mt-3 p-4 rounded-xl bg-cyan-50 dark:bg-cyan-900/20 border border-cyan-100 dark:border-cyan-800/30">
                <span className="text-[10px] uppercase tracking-widest text-cyan-400 dark:text-cyan-300 font-semibold block mb-2">{t("description_2")}</span>
                <p className="text-slate-600 dark:text-slate-200 text-sm leading-relaxed first-letter:uppercase">
                  {viewData.description}
                </p>
              </div>
            )}


            <div className="flex items-center cursor-pointer justify-between gap-3 px-6 py-4 mt-3 border-t border-slate-100 dark:border-slate-700">
              <button
                onClick={() => { setIsViewPopupShow(false); setViewData(null); }}
                className="px-5 py-2.5 rounded-lg text-sm font-medium text-slate-500 dark:text-slate-300
                  hover:bg-slate-100 dark:hover:bg-slate-600 transition-all duration-150 border border-slate-200 dark:border-slate-600"
              >
                {t("close")}
              </button>
              <Link
                href={`/teams/categories/update/${viewData.id}`}
                className="px-5 py-2.5 rounded-lg text-sm font-semibold
                  bg-cyan-600 hover:bg-cyan-700 active:bg-cyan-800
                  text-white flex items-center gap-2 transition-all duration-150 shadow-sm shadow-cyan-200 dark:shadow-cyan-900/30"
              >
                <MdOutlineEdit className="text-base" />
                {t("edit_category")}
              </Link>
            </div>
          </div>
        </>
      )}
      {/* ══════════════════════════════════════════════════════════ */}

      <div>
        <div className="bg-white dark:bg-gray-900/50 dark:backdrop-blur-sm flex flex-col gap-5 p-6 rounded-xl border-[1px] border-slate-900/10 w-full">
          <div className="flex items-center gap-12 justify-between">
            <div className="flex flex-col gap-2">
              <h2 className="text-xl font-bold dark:text-white text-slate-900 capitalize">
                All Departments
              </h2>
              <p className="text-gray-500 dark:text-gray-400">
                Create, edit, or remove departments and configure how each department appears in Reports.
              </p>
            </div>
            <div className="flex items-center gap-6">
               <PageLimit
                                     setLimitOpen={setLimitOpen}
                              pageLimit={pageLimit}
                              limitOpen={limitOpen}
                              limits={limits}
                              handleLimit={handleLimit}
                          
                                   />

              {/* <select
                name="limit"
                id="limit"
                className="bg-slate-50 dark:bg-gray-700 px-3 py-2.5 rounded-lg border-[1px] border-slate-900/10"
              >
                <option value="10">10</option>
                <option value="20">20</option>
                <option value="30">30</option>
                <option value="40">50</option>
              </select> */}
              <div className="bg-slate-50 dark:bg-gray-700 px-3 py-2.5 gap-1.5 rounded-lg border-[1px] border-slate-900/10 flex items-center">
                <IoIosSearch className="text-xl" />
                <input type="text" placeholder={t("search_by_name_2")}  onChange={(e)=>{setSearch(e.target.value)}} className="border-none bg-transparent outline-none text-sm font-medium text-slate-900 dark:text-white w-full"/>
              </div>
              {hasPermission(PERMISSIONS.createTeamCategory) ? (
                <button
                  onClick={() => setIsPopupShow(true)}
                  className="bg-cyan-600 hover:bg-cyan-700 text-white px-5 py-2 rounded-md flex items-center gap-2 cursor-pointer"
                >
                  <FiUserPlus /> Create Department
                </button>
              ) : (
                <span className="bg-cyan-400 opacity-89 cursor-not-allowed text-white px-5 py-2 rounded-md flex items-center gap-2">
                  <FiUserPlus /> Create Department
                </span>
              )}
            </div>
          </div>
          {err && <ErrorComponent error={err} />}
          {showSuccess && <SuccessComponent message={showSuccess} />}
          <table className="w-full rounded-xl overflow-hidden">
            <thead>
              <tr className="w-full border-b-2 border-zinc-300 dark:border-zinc-400  bg-slate-200 dark:bg-gray-800">
                <th className="p-4 uppercase text-xs text-start text-slate-500 dark:text-slate-300 font-semibold text-nowrap tracking-wide">{t("s_no")}</th>
                <th className="p-4 uppercase text-xs text-start text-slate-500 dark:text-slate-300 font-semibold text-nowrap tracking-wide">{t("name")}</th>
                <th className="p-4 uppercase text-xs text-start text-slate-500 dark:text-slate-300 font-semibold text-nowrap tracking-wide">Function</th>
                <th className="p-4 uppercase text-xs text-start text-slate-500 dark:text-slate-300 font-semibold text-nowrap tracking-wide">{t("description")}</th>
                <th className="p-4 uppercase text-xs text-start text-slate-500 dark:text-slate-300 font-semibold text-nowrap tracking-wide">{t("created_at")}</th>
                <th className="p-4 uppercase text-xs text-start text-slate-500 dark:text-slate-300 font-semibold text-nowrap tracking-wide">{t("status")}</th>
                <th className="p-4 uppercase text-xs text-start text-slate-500 dark:text-slate-300 font-semibold text-nowrap tracking-wide">{t("actions")}</th>
              </tr>
            </thead>
            <tbody>
              {!isLoading ? (
                teamCatData && teamCatData?.length > 0 ? (
                  teamCatData?.map((item, index) => {
                    const rr = index % 2 == 0;
                    const date = FormatDate(item.createdAt)

                    return (
                      <tr
                        key={item.id}
                        className={`${rr ? "bg-white  dark:bg-slate-800/50" : "bg-slate-100/50 dark:bg-slate-800"} w-full group`}
                      >
                        <td className="p-4">{index + 1}</td>
                        <td className="p-4">
                          <div
                            
                            className=" group-hover:text-cyan-500 capitalize"
                          >
                            {item.name}
                          </div>
                        </td>
                        <td className="p-4 whitespace-nowrap">
                          <span
                            title={getDepartmentArchetypeMeta(item.departmentType).reportHint}
                            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${getDepartmentArchetypeMeta(item.departmentType).badgeClass}`}
                          >
                            {getDepartmentArchetypeMeta(item.departmentType).shortLabel}
                          </span>
                        </td>
                        <td className="p-4 first-letter:uppercase max-w-80 truncate">{item.description}</td>
                        <td className="p-4 whitespace-nowrap">{date}</td>
                        <td className="p-4">
                          <span
                            className={`${item.isActive ? "bg-green-100 text-green-600" : "bg-orange-100 text-orange-500"} rounded-full text-sm font-medium py-1 px-3 flex items-center gap-1 w-fit capitalize`}
                          >
                            <GoDotFill />
                            {item.isActive ? t("active") : t("inactive")}
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            {/* ── View button — now opens popup ── */}
                            <button
                              onClick={() => handleView(item)}
                              className="h-9 w-9 flex items-center justify-center rounded-md cursor-pointer bg-green-100/80 dark:bg-green-50 hover:bg-green-200/70 dark:hover:bg-green-100 text-green-500 hover:scale-104"
                            >
                              <FaRegEye className="text-xl" />
                            </button>
                            <Link
                              href={`/teams/categories/update/${item.id}`}
                              className="h-9 w-9 flex items-center justify-center rounded-md cursor-pointer bg-yellow-200/80 dark:bg-yellow-100 hover:bg-yellow-300/70 dark:hover:bg-yellow-200 text-yellow-500 hover:scale-104"
                            >
                              <MdOutlineEdit className="text-xl" />
                            </Link>
                            <button
                              onClick={() => handleDelete(item.id)}
                              disabled={!hasPermission(PERMISSIONS.deleteTeamCategory)}
                              className="h-9 w-9 flex items-center justify-center rounded-md cursor-pointer bg-red-100 text-red-500 hover:bg-red-200 hover:scale-104 disabled:hover:scale-100 disabled:cursor-not-allowed disabled:text-red-400"
                            >
                              <MdDeleteOutline className="text-xl" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr className="text-center">
                    <td colSpan={7} className="p-4">{t("user_data_not_found")}</td>
                  </tr>
                )
              ) : (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="text-center animate-pulse">
                    <td className="p-4"><Skeleton width={30} height={30} borderRadius={12} /></td>
                    <td className="p-4"><Skeleton width={140} height={30} borderRadius={12} /></td>
                    <td className="p-4"><Skeleton width={100} height={26} borderRadius={999} /></td>
                    <td className="p-4"><Skeleton width={140} height={30} borderRadius={12} /></td>
                    <td className="p-4"><Skeleton width={130} height={30} borderRadius={12} /></td>
                    <td className="p-4"><Skeleton width={120} height={30} borderRadius={999} /></td>
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <Skeleton width={35} height={35} borderRadius={12} />
                        <Skeleton width={35} height={35} borderRadius={12} />
                        <Skeleton width={35} height={35} borderRadius={12} />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={(page) => setCurrentPage(page)}
          />
        </div>
      </div>
    </>
  );
};

export default page;