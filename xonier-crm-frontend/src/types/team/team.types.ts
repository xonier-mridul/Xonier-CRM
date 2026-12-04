import { User } from "../auth/auth.types";

export type DepartmentType = "sales" | "marketing" | "hr" | "support" | "development" | "other";

export const DEPARTMENT_ARCHETYPES: {
  value: DepartmentType;
  label: string;
  shortLabel: string;
  reportHint: string;
  badgeClass: string;
}[] = [
  {
    value: "sales",
    label: "Sales & Revenue",
    shortLabel: "Sales",
    reportHint: "Full CRM Reports: calls, leads, engagement, demos, proposals, deals & revenue.",
    badgeClass: "bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300",
  },
  {
    value: "marketing",
    label: "Marketing & Pre-Sales",
    shortLabel: "Marketing",
    reportHint: "Outreach & Lead Gen: campaigns, leads assigned, calls, engagement & demos (no deal/invoice clutter).",
    badgeClass: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  },
  {
    value: "hr",
    label: "HR & Recruitment",
    shortLabel: "HR",
    reportHint: "Scoped separately from Sales pipeline; ready for Recnex ATS & HRJEE People Ops analytics.",
    badgeClass: "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
  },
  {
    value: "support",
    label: "Support & Account Management",
    shortLabel: "Support",
    reportHint: "Customer follow-ups, meetings, enquiries, quotations & logged challenges.",
    badgeClass: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  },
  {
    value: "development",
    label: "Development & Delivery",
    shortLabel: "Dev / Delivery",
    reportHint: "Excluded from CRM Sales Reports. Tracked via Task Management & Morning/Evening EOD Reports.",
    badgeClass: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
  },
  {
    value: "other",
    label: "General / Other",
    shortLabel: "General",
    reportHint: "Included in standard commercial activity reports.",
    badgeClass: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
  },
];

export function getDepartmentArchetypeMeta(type?: string | null) {
  return DEPARTMENT_ARCHETYPES.find((item) => item.value === type) ?? DEPARTMENT_ARCHETYPES[0];
}

export interface TeamCreatePayload {
    name: string;
    category: string;
    description?: string;
    manager: string[];
    members: string[];
}

export interface TeamUpdatePayload {
    name: string;
    category: string;
    description?: string;
    isActive: boolean,
    manager: string[];
    members: string[];
}


export interface TeamCategoryCreatePayload {
    name: string;
    description?: string;
    departmentType?: DepartmentType;
}

export interface TeamCategoryUpdatePayload {
    name: string;
    description?: string;
    departmentType?: DepartmentType;
}

export interface GetTeamCategoryParams {
    page: number,
    limit: number,
    search: string
}

export interface TeamCategory {
  id: string;
  name: string;
  slug: string;
  description?: string;
  departmentType?: DepartmentType;
  isActive: boolean;
  isDefault: boolean;
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface Team {
    id: string
    name: string
    slug: string
    category: TeamCategory | string
    description?: string
    manager: User[]
    members: User[]
    isActive: boolean
    isDefault: boolean
    createdBy: User
    createdAt: string
    updatedAt?: string
    updatedBy?: User | null
}


