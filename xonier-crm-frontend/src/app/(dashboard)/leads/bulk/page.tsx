"use client";
import extractErrorMessages from "@/src/app/utils/error.utils";
import LeadService from "@/src/services/lead.service";
import { UserFormService } from "@/src/services/userForm.service";
import { AuthService } from "@/src/services/auth.service";
import { UserForm } from "@/src/types/userForm/userForm.types";
import { User } from "@/src/types/auth/auth.types";
import { BulkLeadPayload, LeadPayload } from "@/src/types/leads/leads.types";
import {
  EMPLOYEE_SENIORITY,
  INDUSTRIES,
  LANGUAGE_CODE,
  PRIORITY,
  SALES_STATUS,
} from "@/src/constants/enum";
import axios from "axios";
import React, { JSX, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { toast } from "react-toastify";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import { FaUpload, FaFileCsv, FaTrash, FaCheck } from "react-icons/fa";
import { HiDownload } from "react-icons/hi";
import { FiUpload } from "react-icons/fi";
import {
  Tag,
  Info,
  X,
  Pencil,
  Check,
  Filter,
  FileSpreadsheet,
  UploadCloud,
  Download,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  CheckCircle2,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { CiSearch } from "react-icons/ci";
import { MdOutlineKeyboardArrowDown } from "react-icons/md";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import FieldMappingModal, {
  AppFieldDef,
  GenericFieldMapping,
} from "@/src/components/pages/enquiry/FieldMappingModal";

// ─── Interfaces ───────────────────────────────────────────────────────────────

interface ParsedLead {
  [key: string]: string | number;
}

interface ValidationError {
  row: number;
  field: string;
  message: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ITEMS_PER_PAGE = 20;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLEAN_PHONE_REGEX = /^\+?[0-9]{7,20}$/;

const EMPTY_PLACEHOLDERS = new Set([
  "", "-", "--", "—", "na", "n/a", "none", "null", "nil", "undefined",
  "not available", "not_available", "0", "0000000000",
]);

const INDUSTRY_ALIASES: Record<string, string> = {
  tech: "technologies",
  technology: "technologies",
  it: "technologies",
  software: "technologies",
  saas: "technologies",
  information_technology: "technologies",
  health: "healthcare",
  medical: "healthcare",
  pharma: "healthcare",
  banking: "finance",
  fintech: "finance",
  financial: "finance",
  financial_services: "finance",
  edtech: "education",
  ecommerce: "retail",
  e_commerce: "retail",
  property: "real_estate",
  realestate: "real_estate",
};

const STATUS_SYNONYM_GROUPS: { inputs: string[]; targets: string[]; fallbackFirst?: boolean }[] = [
  {
    inputs: [
      "new", "fresh", "open", "created", "lead", "raw", "uncontacted",
      "pending", "active", "untouched", "todo", "prospect", "prospecting",
      "enquiry", "inquiry", "complete", "completed",
    ],
    targets: ["new", "prospecting", "prospect", "open", "fresh"],
    fallbackFirst: true,
  },
  {
    inputs: ["contacted", "called", "attempted", "reached", "connected", "ringing", "inprogress", "working"],
    targets: ["contacted", "followup"],
  },
  {
    inputs: ["qualified", "interested", "warm", "hot", "sql", "mql"],
    targets: ["qualified", "opportunity"],
  },
  {
    inputs: ["meeting", "meetingscheduled", "demo", "demoscheduled", "appointment", "callscheduled"],
    targets: ["meeting", "qualified"],
  },
  {
    inputs: ["opportunity", "discovery"],
    targets: ["opportunity", "qualified"],
  },
  {
    inputs: ["proposal", "proposalsent", "quote", "quoted", "quotation"],
    targets: ["proposal"],
  },
  {
    inputs: ["negotiation", "negotiating", "innegotiation", "review"],
    targets: ["negotiation", "proposal"],
  },
  {
    inputs: ["followup", "followingup", "callback"],
    targets: ["followup", "contacted"],
  },
  {
    inputs: ["won", "closedwon", "close", "closed", "converted", "deal", "customer"],
    targets: ["won", "closedwon", "close", "closed"],
  },
  {
    inputs: ["lost", "closedlost", "dead", "junk", "disqualified", "rejected", "notinterested", "unqualified", "cold"],
    targets: ["lost", "closedlost", "close"],
  },
];

const normalizeToken = (val: string): string =>
  val
    .trim()
    .toLowerCase()
    .replace(/[\s\-/&]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");

const compactAlnum = (val: string): string =>
  val.toLowerCase().replace(/[^a-z0-9]/g, "");

const expandScientific = (s: string): string => {
  const m = s.match(/^([+-]?)(\d+)(?:\.(\d+))?[eE]\+(\d+)$/);
  if (!m) return s;
  const [, sign, intPart, fracPart = "", expStr] = m;
  const exp = parseInt(expStr, 10);
  if (isNaN(exp) || exp > 30) return s;
  const combined = intPart + fracPart;
  const zerosNeeded = exp - fracPart.length;
  const digits = zerosNeeded >= 0
    ? combined + "0".repeat(zerosNeeded)
    : combined.slice(0, combined.length + zerosNeeded);
  return sign === "+" ? `+${digits}` : digits;
};

const cleanSinglePhone = (candidate: string): string => {
  let c = candidate
    .replace(/[\u00a0\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
    .trim();
  // Strip Excel formula wrapper like ="9876543210" or leading apostrophe '+91...
  c = c.replace(/^=\s*"(.*)"$/, "$1").replace(/^['"]+|['"]+$/g, "").trim();
  // Strip Meta Lead Ads / CRM prefixes like p:+91..., tel:+91..., ph:, mob:, wa:
  c = c.replace(/^(?:p|tel|phone|ph|mob|mobile|whatsapp|wa)\s*:\s*/i, "").trim();
  // Strip trailing extension like "ext 123", "ext. 12", "x99"
  c = c.replace(/\s*(?:ext\.?|extension|x)\s*\d+$/i, "").trim();
  if (!c || EMPTY_PLACEHOLDERS.has(c.toLowerCase())) return "";

  // Expand Excel scientific notation e.g. 9.1987654321E+11
  c = expandScientific(c);

  const hasLeadingPlus = c.startsWith("+");
  const digitsOnly = c.replace(/\D/g, "");
  if (!digitsOnly || /^0+$/.test(digitsOnly)) return "";
  return hasLeadingPlus ? `+${digitsOnly}` : digitsOnly;
};

const normalizePhone = (raw: string): string => {
  const base = raw
    .replace(/[\u00a0\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
    .trim();
  if (!base || EMPTY_PLACEHOLDERS.has(base.toLowerCase())) return "";

  // Split if cell contains multiple phone numbers separated by /, comma, ;, |, newline, or "or"
  const parts = base.split(/\s*(?:\/|,|;|\||\n|\bor\b)\s*/i).filter(Boolean);
  const cleanedParts = parts.map(cleanSinglePhone).filter(Boolean);
  if (cleanedParts.length === 0) return "";

  const firstValid = cleanedParts.find((p) => CLEAN_PHONE_REGEX.test(p));
  return firstValid ?? cleanedParts[0];
};

const normalizeSelectValue = (
  fieldKey: string,
  rawVal: string,
  options?: { label: string; value: string }[]
): string => {
  const trimmed = rawVal
    .replace(/[\u00a0\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
    .replace(/^['"]+|['"]+$/g, "")
    .trim();

  if (!options?.length) return trimmed;

  if (!trimmed || EMPTY_PLACEHOLDERS.has(trimmed.toLowerCase())) {
    return fieldKey === "status" ? options[0].value : "";
  }

  const lower = trimmed.toLowerCase();
  const token = normalizeToken(trimmed);
  const compact = compactAlnum(trimmed);

  // 1. Exact value match
  const exact = options.find((o) => o.value === trimmed);
  if (exact) return exact.value;

  // 2. Case-insensitive value or label match
  const byLower = options.find(
    (o) => o.value.toLowerCase() === lower || o.label?.toLowerCase() === lower
  );
  if (byLower) return byLower.value;

  // 3. Normalized token or compact alphanumeric match (e.g. "Follow Up" -> "Followup", "Real Estate" -> "real_estate")
  const byToken = options.find(
    (o) =>
      normalizeToken(o.value) === token ||
      (o.label ? normalizeToken(o.label) === token : false) ||
      compactAlnum(o.value) === compact ||
      (o.label ? compactAlnum(o.label) === compact : false)
  );
  if (byToken) return byToken.value;

  // 4. Status synonym groups (e.g. "New" / "Created" / "Open" -> "Prospecting" or initial stage)
  if (fieldKey === "status") {
    for (const group of STATUS_SYNONYM_GROUPS) {
      if (group.inputs.includes(compact)) {
        const matched = options.find(
          (o) =>
            group.targets.includes(compactAlnum(o.value)) ||
            (o.label ? group.targets.includes(compactAlnum(o.label)) : false)
        );
        if (matched) return matched.value;
        if (group.fallbackFirst) return options[0].value;
      }
    }
  }

  // 5. Industry aliases & fallback to "other"
  if (fieldKey === "industry") {
    const aliasTarget = INDUSTRY_ALIASES[token] || INDUSTRY_ALIASES[compact];
    if (aliasTarget) {
      const aliasOpt = options.find((o) => o.value === aliasTarget);
      if (aliasOpt) return aliasOpt.value;
    }
    const otherOpt = options.find((o) => o.value.toLowerCase() === "other");
    if (otherOpt) return otherOpt.value;
  }

  return trimmed;
};

// ─── Helper: convert UserForm fields → AppFieldDef[] ─────────────────────────

/**
 * Converts the dynamic `userFormData.selectedFormFields` from the API
 * into the generic `AppFieldDef[]` format that FieldMappingModal understands.
 *
 * Each field uses its `key` as both the field key and the primary alias,
 * so an exact-match CSV header will be auto-detected.
 */
const buildLeadAppFields = (userForm: UserForm | null): AppFieldDef[] => {
  if (!userForm?.selectedFormFields) return [];
  return userForm.selectedFormFields.map((field) => ({
    key: field.key,
    label: field.name || field.key,
    // email and fullName are always required; rest follow their form definition
    required: field.required ?? (field.key === "email" || field.key === "fullName"),
    // The field key itself and common lowercase variants are tried for auto-detection
    aliases: [
      field.key.toLowerCase(),
      field.name?.toLowerCase() ?? "",
      // handy aliases for common fields
      ...(field.key === "fullName" ? ["name", "full name", "fullname", "client name"] : []),
      ...(field.key === "email" ? ["email address", "mail", "e-mail"] : []),
      ...(field.key === "phone" ? ["mobile", "phone number", "mobile number", "contact no"] : []),
      ...(field.key === "companyName" ? ["company", "company name", "organization", "firm"] : []),
      ...(field.key === "projectType" ? ["project", "project type", "service type"] : []),
      ...(field.key === "priority" ? ["urgency", "importance"] : []),
      ...(field.key === "source" ? ["lead source", "channel"] : []),
    ].filter(Boolean),
  }));
};

// ─── Page ────────────────────────────────────────────────────────────────────

const BulkLeadUpload = (): JSX.Element => {
  const { t } = useTranslation();
  const router = useRouter();

  // ── Form / field config ──
  const [userFormData, setUserFormData] = useState<UserForm | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // ── File & raw rows ──
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [fileInputKey, setFileInputKey] = useState<number>(0);

  // ── Mapping modal ──
  const [showMappingModal, setShowMappingModal] = useState(false);

  // ── Processed / validated data ──
  const [parsedData, setParsedData] = useState<ParsedLead[]>([]);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);

  // ── Batch assign-to ──
  const [batchAssignTo, setBatchAssignTo] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<User | null>(null);
  const [usersData, setUsersData] = useState<User[]>([]);
  const [agentSearch, setAgentSearch] = useState("");
  const [openAgentDropdown, setOpenAgentDropdown] = useState(false);
  const agentDropdownRef = useRef<HTMLDivElement>(null);

  // ── UI & Inline Editing ──
  const [dataTag, setDataTag] = useState<string>("");
  const [hoveredRow, setHoveredRow] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [showOnlyInvalid, setShowOnlyInvalid] = useState<boolean>(false);
  const [editingRowIdx, setEditingRowIdx] = useState<number | null>(null);
  const [rowDraft, setRowDraft] = useState<ParsedLead>({});
  const [editingCell, setEditingCell] = useState<{ row: number; field: string } | null>(null);
  const [cellDraft, setCellDraft] = useState<string>("");
  const [bulkFixValues, setBulkFixValues] = useState<Record<string, string>>({});

  // ── Derived ──
  const invalidRowNumbers = useMemo(
    () => new Set(validationErrors.map((e) => e.row)),
    [validationErrors]
  );
  const invalidCount = invalidRowNumbers.size;

  const fieldMap = useMemo(
    () => new Map((userFormData?.selectedFormFields ?? []).map((f) => [f.key, f])),
    [userFormData]
  );

  // Auto-exit "show only invalid" once all errors are fixed
  useEffect(() => {
    if (invalidCount === 0 && showOnlyInvalid) {
      setShowOnlyInvalid(false);
      setCurrentPage(1);
    }
  }, [invalidCount, showOnlyInvalid]);

  const filteredIndexedRows = useMemo(() => {
    const all = parsedData.map((lead, globalIdx) => ({ lead, globalIdx }));
    if (!showOnlyInvalid) return all;
    return all.filter(({ globalIdx }) => invalidRowNumbers.has(globalIdx + 2));
  }, [parsedData, showOnlyInvalid, invalidRowNumbers]);

  const totalPages = Math.max(1, Math.ceil(filteredIndexedRows.length / ITEMS_PER_PAGE));

  /** AppFieldDef[] derived from fetched form config */
  const leadAppFields = useMemo(() => buildLeadAppFields(userFormData), [userFormData]);

  // ── Fetch form fields ──
  const getFormFields = async (): Promise<void> => {
    setIsLoading(true);
    try {
      const result = await UserFormService.getAllLead();
      if (result.status === 200) setUserFormData(result.data.data);
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const m = extractErrorMessages(error);
        toast.error(Array.isArray(m) ? m[0] : m);
      } else toast.error("Something went wrong");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { getFormFields(); }, []);

  // ── Close agent dropdown on outside click ──
  useEffect(() => {
    const handleOutClick = (e: MouseEvent) => {
      if (agentDropdownRef.current && !agentDropdownRef.current.contains(e.target as Node)) {
        setOpenAgentDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleOutClick);
    return () => document.removeEventListener("mousedown", handleOutClick);
  }, []);

  // ── Fetch agents with debounced search ──
  const fetchAgents = async (search?: string) => {
    try {
      const res = await AuthService.getAllTeamUsers({ search });
      if (res.status === 200) setUsersData(res.data.data);
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => fetchAgents(agentSearch), 300);
    return () => clearTimeout(timer);
  }, [agentSearch]);

  const filteredAgents = usersData.filter((user) => {
    const q = agentSearch.trim().toLowerCase();
    return (
      user.firstName?.toLowerCase().includes(q) ||
      user.lastName?.toLowerCase().includes(q) ||
      `${user.firstName} ${user.lastName}`.toLowerCase().includes(q)
    );
  });

  // ── Sample CSV download ──
  const downloadCSVTemplate = () => {
    if (!userFormData?.selectedFormFields) { toast.error("Form fields not loaded"); return; }
    const headers = userFormData.selectedFormFields.map((f) => f.key);
    const exampleRow = userFormData.selectedFormFields.map((field) => {
      switch (field.type) {
        case "email": return "example@email.com";
        case "text": return field.key === "phone" ? "+919876543210" : `example_${field.key}`;
        case "number": return "12345";
        case "select": return field.options?.[0]?.label || field.options?.[0]?.value || "";
        default: return "";
      }
    }).join(",");
    const blob = new Blob([headers.join(",") + "\n" + exampleRow], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "lead_template.csv";
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); window.URL.revokeObjectURL(url);
    toast.success("Template downloaded");
  };

  // ── Validation (aligned with backend LeadBaseSchema) ──
  const validateLeadData = (data: ParsedLead[], startIndex = 0): ValidationError[] => {
    const errors: ValidationError[] = [];
    const optionalFields = new Set(["phone", "priority", "projectType", "country"]);
    const freeformSelectFields = new Set(["source", "country"]);
    const validPriorities = new Set(["low", "medium", "high"]);

    const isValidDateString = (val: string): boolean => {
      const s = val.trim();
      if (!s) return true;
      // Reject impossible numeric dates like 31/99/2026 or 2026-13-45
      const d = new Date(s);
      if (isNaN(d.getTime())) return false;
      // Verify YYYY-MM-DD calendar validity when ISO-like
      const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (iso) {
        const [, y, m, day] = iso.map(Number);
        if (m < 1 || m > 12 || day < 1 || day > 31) return false;
        const check = new Date(Date.UTC(y, m - 1, day));
        if (check.getUTCFullYear() !== y || check.getUTCMonth() + 1 !== m || check.getUTCDate() !== day) {
          return false;
        }
      }
      return true;
    };

    const isValidUrl = (val: string): boolean => {
      try {
        const u = new URL(val.trim());
        return u.protocol === "http:" || u.protocol === "https:";
      } catch {
        return false;
      }
    };

    data.forEach((lead, index) => {
      const rowNumber = startIndex + index + 2;
      const pushedFields = new Set<string>();
      const pushErr = (field: string, message: string) => {
        if (pushedFields.has(field)) return;
        pushedFields.add(field);
        errors.push({ row: rowNumber, field, message });
      };

      const emailValue = String(lead["email"] ?? "").trim();
      if (emailValue === "") {
        pushErr("email", "Email is required");
      } else if (!EMAIL_REGEX.test(emailValue)) {
        pushErr("email", "Invalid email format");
      }

      const phoneValue = normalizePhone(String(lead["phone"] ?? ""));
      if (phoneValue !== "") {
        if (!CLEAN_PHONE_REGEX.test(phoneValue))
          pushErr("phone", "Phone must contain 7–20 digits (optionally starting with +)");
      }

      // Explicit backend enum check for priority & meetingPriority
      const priorityVal = String(lead["priority"] ?? "").trim();
      if (priorityVal !== "" && !validPriorities.has(priorityVal.toLowerCase())) {
        pushErr("priority", "Priority must be one of: low, medium, high");
      }

      const meetingPriorityVal = String(lead["meetingPriority"] ?? "").trim();
      if (meetingPriorityVal !== "" && !validPriorities.has(meetingPriorityVal.toLowerCase())) {
        pushErr("meetingPriority", "Meeting priority must be one of: low, medium, high");
      }

      // Postal code check (backend requires integer 1000..999999)
      const postalVal = String(lead["postalCode"] ?? "").trim();
      if (postalVal !== "") {
        const num = Number(postalVal);
        if (!Number.isInteger(num) || num < 1000 || num > 999999) {
          pushErr("postalCode", "Postal code must be between 4 and 6 digits (1000–999999)");
        }
      }

      // Meeting link URL check
      const meetingLinkVal = String(lead["meetingLink"] ?? "").trim();
      if (meetingLinkVal !== "" && !isValidUrl(meetingLinkVal)) {
        pushErr("meetingLink", "Must be a valid URL (starting with http:// or https://)");
      }

      // Meeting start/end datetime validity & ordering
      const meetingStartVal = String(lead["meetingStart"] ?? "").trim();
      const meetingEndVal = String(lead["meetingEnd"] ?? "").trim();
      const startValid = meetingStartVal === "" || isValidDateString(meetingStartVal);
      const endValid = meetingEndVal === "" || isValidDateString(meetingEndVal);
      if (!startValid) {
        pushErr("meetingStart", "Invalid date/time format");
      }
      if (!endValid) {
        pushErr("meetingEnd", "Invalid date/time format");
      }
      if (meetingStartVal && meetingEndVal && startValid && endValid) {
        if (new Date(meetingEndVal).getTime() <= new Date(meetingStartVal).getTime()) {
          pushErr("meetingEnd", "Meeting end must be after meeting start");
        }
      }

      // Meeting scheduled cross-field requirements (mirrors backend validate_meeting)
      const meetingScheduledVal = String(lead["meetingScheduled"] ?? "").trim().toLowerCase();
      if (meetingScheduledVal !== "" && meetingScheduledVal !== "yes" && meetingScheduledVal !== "no") {
        pushErr("meetingScheduled", "Must be one of: Yes, No");
      }
      if (meetingScheduledVal === "yes") {
        if (!String(lead["meetingTitle"] ?? "").trim()) pushErr("meetingTitle", "Meeting Title is required when meeting is scheduled");
        if (!meetingStartVal) pushErr("meetingStart", "Meeting Start is required when meeting is scheduled");
        if (!meetingEndVal) pushErr("meetingEnd", "Meeting End is required when meeting is scheduled");
        if (!meetingLinkVal) pushErr("meetingLink", "Meeting Link is required when meeting is scheduled");
        if (!meetingPriorityVal) pushErr("meetingPriority", "Meeting Priority is required when meeting is scheduled");
      }

      if (!userFormData?.selectedFormFields) return;

      userFormData.selectedFormFields.forEach((field) => {
        const value = lead[field.key];
        const strVal = value !== undefined && value !== null ? String(value).trim() : "";
        const isOptional = optionalFields.has(field.key);

        if (field.required && !isOptional && strVal === "")
          pushErr(field.key, `${field.name} is required`);

        if (strVal !== "") {
          switch (field.type) {
            case "email":
              if (field.key !== "email" && !EMAIL_REGEX.test(strVal))
                pushErr(field.key, "Invalid email format");
              break;
            case "number":
              if (isNaN(Number(strVal)))
                pushErr(field.key, "Must be a number");
              break;
            case "date":
            case "datetime-local":
              if (!isValidDateString(strVal))
                pushErr(field.key, "Invalid date/time format");
              break;
            case "select":
              if (field.options && field.options.length > 0 && !freeformSelectFields.has(field.key)) {
                const valid = field.options.map((o) => o.value);
                if (!valid.includes(strVal)) {
                  const readable = field.options.map((o) => o.label || o.value);
                  const preview = readable.length > 6
                    ? `${readable.slice(0, 6).join(", ")} (+${readable.length - 6} more)`
                    : readable.join(", ");
                  pushErr(field.key, `Must be one of: ${preview}`);
                }
              }
              break;
            case "text":
              if (field.key === "fullName" && strVal.length < 1)
                pushErr(field.key, "Full name is required");
              break;
          }
        }
      });
    });

    return errors;
  };

  // ── Raw file parsers (no schema transform; just get headers + raw rows) ──
  const parseRawCSV = (f: File): Promise<{ headers: string[]; rows: Record<string, string>[] }> =>
    new Promise((resolve, reject) => {
      Papa.parse(f, {
        header: true,
        skipEmptyLines: true,
        complete: (r) => resolve({
          headers: r.meta.fields || [],
          rows: r.data as Record<string, string>[],
        }),
        error: (e) => reject(e),
      });
    });

  const parseRawXLSX = async (f: File): Promise<{ headers: string[]; rows: Record<string, string>[] }> => {
    const buf = await f.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    // Preserve full digits on numeric cells that Excel formatted in scientific notation (e.g. 9.19E+11)
    if (sheet) {
      Object.keys(sheet).forEach((addr) => {
        if (addr.startsWith("!")) return;
        const cell = sheet[addr];
        if (cell?.t === "n" && typeof cell.w === "string" && /[eE][+-]?\d+/.test(cell.w) && Number.isFinite(cell.v)) {
          cell.w = Math.round(cell.v).toString();
        }
      });
    }
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, { defval: "", raw: false });
    return { headers: rows.length > 0 ? Object.keys(rows[0]) : [], rows };
  };

  // ── Handle file pick → open mapping modal ──
  const handleFile = async (f: File) => {
    const isCSV = f.name.endsWith(".csv") || f.type === "text/csv";
    const isXLSX = f.name.endsWith(".xlsx") || f.name.endsWith(".xls") ||
      f.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
      f.type === "application/vnd.ms-excel";

    if (!isCSV && !isXLSX) { toast.error("Only CSV or XLSX files are allowed"); return; }

    try {
      const { headers, rows } = isXLSX
        ? await parseRawXLSX(f)
        : await parseRawCSV(f);

      if (!rows.length) { toast.error("File is empty"); return; }

      setFile(f);
      setCsvHeaders(headers);
      setRawRows(rows);
      setParsedData([]); // clear old preview
      setCurrentPage(1);
      setShowMappingModal(true);
    } catch {
      toast.error("Could not parse file. Check file format.");
    }
  };

  // ── Apply mapping → produce ParsedLead[] ──
  const applyMappingToRows = (
    rows: Record<string, string>[],
    mapping: GenericFieldMapping
  ): ParsedLead[] => {
    const fieldMap = new Map(
      (userFormData?.selectedFormFields ?? []).map((f) => [f.key, f])
    );

    return rows.map((rawRow) => {
      const lead: ParsedLead = {};
      for (const [appKey, csvCol] of Object.entries(mapping)) {
        if (!csvCol) continue;
        const rawVal = String(rawRow[csvCol] ?? "").trim();
        if (appKey === "phone") {
          lead[appKey] = normalizePhone(rawVal);
        } else if (appKey === "priority" || appKey === "meetingPriority") {
          const lower = rawVal.toLowerCase();
          lead[appKey] = ["low", "medium", "high"].includes(lower) ? lower : rawVal;
        } else if (appKey === "meetingScheduled") {
          const lower = rawVal.toLowerCase();
          lead[appKey] = lower === "yes" || lower === "no" ? lower : rawVal;
        } else {
          const fieldDef = fieldMap.get(appKey);
          if (fieldDef?.type === "select" && fieldDef.options?.length && appKey !== "source") {
            lead[appKey] = normalizeSelectValue(appKey, rawVal, fieldDef.options);
          } else {
            lead[appKey] = rawVal;
          }
        }
      }
      return lead;
    });
  };

  // ── Mapping confirmed ──
  const handleMappingConfirm = (mapping: GenericFieldMapping) => {
    setShowMappingModal(false);
    const data = applyMappingToRows(rawRows, mapping);
    setParsedData(data);
    setCurrentPage(1);
    const errors = validateLeadData(data);
    setValidationErrors(errors);
    if (errors.length > 0)
      toast.info(`${errors.length} validation issue${errors.length > 1 ? "s" : ""} found in your file — kindly resolve ${errors.length > 1 ? "them" : "it"} below`);
    else
      toast.success(`Parsed ${data.length} lead${data.length > 1 ? "s" : ""} successfully`);
  };

  // ── Mapping cancelled ──
  const handleMappingCancel = () => {
    setShowMappingModal(false);
    if (parsedData.length === 0) {
      setFile(null);
      setCsvHeaders([]);
      setRawRows([]);
    }
  };

  // ── Re-open mapping for current file ──
  const reopenMapping = () => {
    if (csvHeaders.length > 0) setShowMappingModal(true);
  };

  // ── Drag & drop handlers ──
  const handleDragEnter = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault(); e.stopPropagation();
    if (e.dataTransfer.items?.length) setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault(); e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX <= r.left || e.clientX >= r.right || e.clientY <= r.top || e.clientY >= r.bottom)
      setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy";
  }, []);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault(); e.stopPropagation(); setIsDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userFormData]);

  // ── Reset ──
  const resetUpload = () => {
    setFile(null); setParsedData([]); setValidationErrors([]);
    setCurrentPage(1); setDataTag(""); setCsvHeaders([]); setRawRows([]);
    setShowOnlyInvalid(false); setEditingRowIdx(null); setEditingCell(null);
    setRowDraft({}); setBulkFixValues({});
    setFileInputKey((k) => k + 1);
  };

  // ── Field normalization & display helpers for inline editing ──
  const normalizeFieldValue = (fieldKey: string, rawVal: string): string => {
    const trimmed = String(rawVal ?? "").trim();
    if (fieldKey === "phone") return normalizePhone(trimmed);
    if (fieldKey === "priority" || fieldKey === "meetingPriority") {
      const lower = trimmed.toLowerCase();
      if (["low", "medium", "high"].includes(lower)) return lower;
      return trimmed;
    }
    if (fieldKey === "meetingScheduled") {
      const lower = trimmed.toLowerCase();
      if (lower === "yes" || lower === "no") return lower;
      return trimmed;
    }
    const fieldDef = fieldMap.get(fieldKey);
    if (fieldDef?.type === "select" && fieldDef.options?.length && fieldKey !== "source") {
      return normalizeSelectValue(fieldKey, trimmed, fieldDef.options);
    }
    return trimmed;
  };

  const formatCellDisplay = (fieldKey: string, value: string | number | undefined): string => {
    if (value === undefined || value === null) return "";
    const str = String(value).trim();
    if (!str) return "";
    const fieldDef = fieldMap.get(fieldKey);
    if (fieldDef?.type === "select" && fieldDef.options?.length) {
      const opt = fieldDef.options.find((o) => o.value === str);
      if (opt) return opt.label || opt.value;
    }
    return str;
  };

  // ── Row-level edit handlers ──
  const startRowEdit = (globalIdx: number) => {
    setEditingCell(null);
    setEditingRowIdx(globalIdx);
    setRowDraft({ ...parsedData[globalIdx] });
  };

  const cancelRowEdit = () => {
    setEditingRowIdx(null);
    setRowDraft({});
  };

  const saveRowEdit = (globalIdx: number) => {
    const normalizedRow: ParsedLead = {};
    for (const [key, val] of Object.entries(rowDraft)) {
      normalizedRow[key] = normalizeFieldValue(key, String(val ?? ""));
    }
    const updated = parsedData.map((r, i) => (i === globalIdx ? normalizedRow : r));
    setParsedData(updated);
    const errors = validateLeadData(updated);
    setValidationErrors(errors);
    setEditingRowIdx(null);
    setRowDraft({});
    const remainingRowErrors = errors.filter((e) => e.row === globalIdx + 2);
    if (remainingRowErrors.length === 0) {
      toast.success(`Row ${globalIdx + 1} updated`);
    }
  };

  // ── Single-cell click-to-edit handlers ──
  const startCellEdit = (globalIdx: number, fieldKey: string) => {
    if (editingRowIdx !== null) return;
    setEditingCell({ row: globalIdx, field: fieldKey });
    setCellDraft(String(parsedData[globalIdx]?.[fieldKey] ?? ""));
  };

  const cancelCellEdit = () => {
    setEditingCell(null);
    setCellDraft("");
  };

  const commitCellEdit = (globalIdx: number, fieldKey: string, nextVal?: string) => {
    const raw = nextVal !== undefined ? nextVal : cellDraft;
    const normalized = normalizeFieldValue(fieldKey, raw);
    const updated = parsedData.map((r, i) =>
      i === globalIdx ? { ...r, [fieldKey]: normalized } : r
    );
    setParsedData(updated);
    setValidationErrors(validateLeadData(updated));
    setEditingCell(null);
    setCellDraft("");
  };

  // ── Bulk fix all invalid rows for a specific field ──
  const invalidSelectFields = useMemo(() => {
    const counts = new Map<string, number>();
    validationErrors.forEach((e) => {
      const fDef = fieldMap.get(e.field);
      if (fDef?.type === "select" && fDef.options?.length && e.field !== "source") {
        counts.set(e.field, (counts.get(e.field) ?? 0) + 1);
      }
    });
    return Array.from(counts.entries()).map(([fieldKey, count]) => ({
      fieldKey,
      fieldLabel: fieldMap.get(fieldKey)?.name || fieldKey,
      options: fieldMap.get(fieldKey)?.options || [],
      count,
    }));
  }, [validationErrors, fieldMap]);

  const applyBulkFixForField = (fieldKey: string) => {
    const chosen = bulkFixValues[fieldKey];
    if (!chosen) {
      toast.info("Select a valid option first");
      return;
    }
    const errRowsForField = new Set(
      validationErrors.filter((e) => e.field === fieldKey).map((e) => e.row)
    );
    const updated = parsedData.map((r, i) =>
      errRowsForField.has(i + 2) ? { ...r, [fieldKey]: chosen } : r
    );
    setParsedData(updated);
    setValidationErrors(validateLeadData(updated));
    toast.success(`Updated ${errRowsForField.size} row${errRowsForField.size > 1 ? "s" : ""}`);
  };

  const deleteRow = (globalIdx: number) => {
    if (editingRowIdx === globalIdx) cancelRowEdit();
    if (editingCell?.row === globalIdx) cancelCellEdit();
    const updated = parsedData.filter((_, i) => i !== globalIdx);
    setParsedData(updated);
    const errors = validateLeadData(updated);
    setValidationErrors(errors);
    const newTotal = Math.ceil(updated.length / ITEMS_PER_PAGE);
    if (currentPage > newTotal && newTotal > 0) setCurrentPage(newTotal);
    if (updated.length === 0) resetUpload();
  };

  const deleteInvalidRows = () => {
    cancelRowEdit();
    cancelCellEdit();
    const bad = new Set(validationErrors.map((e) => e.row));
    const updated = parsedData.filter((_, i) => !bad.has(i + 2));
    setParsedData(updated);
    setValidationErrors(validateLeadData(updated));
    setShowOnlyInvalid(false);
    const newTotal = Math.ceil(updated.length / ITEMS_PER_PAGE);
    setCurrentPage(Math.min(currentPage, newTotal || 1));
    if (updated.length === 0) resetUpload();
  };

  const getErrorsForRow = (gi: number) => validationErrors.filter((e) => e.row === gi + 2);

  // ── Submit ──
  const handleBulkUpload = async () => {
    if (!parsedData.length) { toast.error("No data to upload"); return; }
    if (validationErrors.length > 0) { toast.error("Fix validation errors before uploading"); return; }
    setIsUploading(true);
    try {
      const coreFields = new Set([
        "fullName", "email", "phone", "linkedin", "priority", "source", "projectType",
        "status", "companyName", "city", "country", "postalCode", "language",
        "industry", "employeeRole", "employeeSeniority", "message", "membershipNotes",
        "meetingScheduled", "meetingTitle", "meetingDescription",
        "meetingStart", "meetingEnd", "meetingLink", "meetingPriority",
      ]);
      const leadsPayload: LeadPayload[] = parsedData.map((row) => {
        const lead: LeadPayload = { fullName: String(row.fullName || ""), email: String(row.email || "") };
        const extraFields: Record<string, string | number | boolean | null> = {};
        Object.entries(row).forEach(([key, value]) => {
          if (value === undefined || value === "") return;
          if (coreFields.has(key)) {
            switch (key) {
              case "phone": lead.phone = String(value); break;
              case "priority": lead.priority = String(value).toLowerCase() as PRIORITY; break;
              case "source": lead.source = String(value); break;
              case "projectType": lead.projectType = String(value); break;
              case "status": lead.status = value as SALES_STATUS; break;
              case "companyName": case "city": case "employeeRole":
              case "message": case "membershipNotes": case "linkedin":
              case "meetingTitle": case "meetingDescription":
              case "meetingStart": case "meetingEnd": case "meetingLink":
                (lead as any)[key] = String(value); break;
              case "meetingScheduled":
              case "meetingPriority":
                (lead as any)[key] = String(value).toLowerCase(); break;
              case "postalCode": lead.postalCode = Number(value); break;
              case "country": lead.country = String(value); break;
              case "language": lead.language = value as LANGUAGE_CODE; break;
              case "industry": lead.industry = value as INDUSTRIES; break;
              case "employeeSeniority": lead.employeeSeniority = value as EMPLOYEE_SENIORITY; break;
            }
          } else {
            const v = String(value).trim();
            if (!v) return;
            if (!isNaN(Number(v))) extraFields[key] = Number(v);
            else if (v.toLowerCase() === "true" || v.toLowerCase() === "false")
              extraFields[key] = v.toLowerCase() === "true";
            else extraFields[key] = v;
          }
        });
        if (Object.keys(extraFields).length > 0) lead.extraFields = extraFields;
        return lead;
      });
      // Inject batch-level assignTo if set
      if (batchAssignTo) {
        leadsPayload.forEach((lead) => { (lead as any).assignTo = batchAssignTo; });
      }

      const payload: BulkLeadPayload = {
        leads: leadsPayload,
        ...(dataTag.trim() ? { dataTag: dataTag.trim() } : {}),
      };
      const result = await LeadService.bulkCreate(payload);
      if (result.status === 201) {
        toast.success(result.data.message);
        resetUpload();
        router.push("/leads");
      }
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const m = extractErrorMessages(error);
        toast.error(Array.isArray(m) ? m[0] : m);
      } else toast.error("Something went wrong");
    } finally { setIsUploading(false); }
  };

  const paginatedIndexedRows = filteredIndexedRows.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );

  // ── Render ─────────────────────────────────────────────────────────────────

  const assignBatchNode = (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-100 dark:border-blue-900 flex items-center justify-center text-blue-600 dark:text-blue-400">
          <UserPlus size={16} />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Assign Batch To <span className="text-xs font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            All leads in this import will be assigned to the selected agent
          </p>
        </div>
      </div>
      <div ref={agentDropdownRef} className="relative w-full sm:w-72">
        <button
          type="button"
          onClick={() => setOpenAgentDropdown(!openAgentDropdown)}
          className="w-full px-3 py-2.5 capitalize rounded-lg border transition-all duration-200
            bg-white dark:bg-gray-800 text-black dark:text-white
            border-gray-200 dark:border-gray-700
            focus:outline-none focus:border-cyan-400 dark:focus:border-cyan-500 focus:ring-2 focus:ring-cyan-400/20
            flex items-center justify-between text-sm"
        >
          <div className="flex items-center gap-2">
            {selectedAgent ? (
              <>
                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-cyan-400 to-teal-500 flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0">
                  {selectedAgent.firstName?.[0]?.toUpperCase()}
                </div>
                <span className="text-gray-800 dark:text-white">
                  {selectedAgent.firstName} {selectedAgent.lastName}
                </span>
              </>
            ) : (
              <span className="text-gray-400 dark:text-gray-500">Unassigned — select an agent</span>
            )}
          </div>
          <MdOutlineKeyboardArrowDown className="text-gray-400 dark:text-gray-500 text-xl flex-shrink-0" />
        </button>

        {openAgentDropdown && (
          <div className="absolute bottom-full mb-1 left-0 w-full bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-xl shadow-xl max-h-60 overflow-y-auto z-[200]">
            <div className="p-2 border-b border-slate-100 dark:border-gray-700 sticky top-0 bg-white dark:bg-gray-800 z-10">
              <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-700 rounded-lg px-3 py-1.5">
                <CiSearch className="text-slate-400 text-lg flex-shrink-0" />
                <input
                  placeholder="Search agent..."
                  value={agentSearch}
                  onChange={(e) => setAgentSearch(e.target.value)}
                  className="outline-none bg-transparent text-sm text-slate-600 dark:text-white/80 w-full"
                />
              </div>
            </div>
            <div
              className="px-4 py-2.5 cursor-pointer text-sm text-slate-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              onClick={() => { setBatchAssignTo(null); setSelectedAgent(null); setOpenAgentDropdown(false); }}
            >
              — Unassigned
            </div>
            {filteredAgents.length ? (
              filteredAgents.map((user) => (
                <div
                  key={user.id}
                  className="px-4 py-2.5 cursor-pointer flex items-center justify-between hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                  onClick={() => { setBatchAssignTo(user.id); setSelectedAgent(user); setOpenAgentDropdown(false); }}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-gradient-to-br from-cyan-400 to-teal-500 flex items-center justify-center text-white text-[11px] font-bold flex-shrink-0">
                      {user.firstName?.[0]?.toUpperCase()}
                    </div>
                    <span className="text-sm text-slate-700 dark:text-white/80 capitalize">
                      {user.firstName} {user.lastName}
                    </span>
                  </div>
                  {selectedAgent?.id === user.id && <FaCheck className="text-emerald-500 text-xs" />}
                </div>
              ))
            ) : (
              <div className="px-4 py-3 text-sm text-gray-400">{t("no_users_found")}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">

      {/* ── Field Mapping Modal (reused generically) ── */}
      <FieldMappingModal
        isOpen={showMappingModal}
        csvHeaders={csvHeaders}
        previewRows={rawRows.slice(0, 3)}
        fileName={file?.name ?? ""}
        appFields={leadAppFields}
        assignBatchNode={assignBatchNode}
        onConfirm={handleMappingConfirm}
        onCancel={handleMappingCancel}
      />

      {/* ── Header & Stepper Card ── */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-6 sm:px-8 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-[#01728e]/10 dark:bg-cyan-500/15 text-[#01728e] dark:text-cyan-400 border border-[#01728e]/20 dark:border-cyan-500/25 flex items-center justify-center shrink-0">
              <FileSpreadsheet size={20} strokeWidth={1.8} />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-lg font-semibold text-slate-900 dark:text-white tracking-tight">
                  {t("bulk_leads")}
                </h1>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#01728e]/8 dark:bg-cyan-500/10 text-[#01728e] dark:text-cyan-300 border border-[#01728e]/15 dark:border-cyan-500/20">
                  CSV · XLSX · XLS
                </span>
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {t("upload_a_csv_or_xlsx_to")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={downloadCSVTemplate}
            disabled={isLoading || !userFormData}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium
              bg-[#01728e]/8 dark:bg-cyan-500/10 text-[#01728e] dark:text-cyan-300
              border border-[#01728e]/20 dark:border-cyan-500/25
              hover:bg-[#01728e]/15 dark:hover:bg-cyan-500/20
              disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-[0_1px_2px_rgba(15,23,42,0.04)] whitespace-nowrap shrink-0"
          >
            <Download size={15} />
            {t("download_sample")}
          </button>
        </div>

        {/* 3-Step Import Progress */}
        <div className="px-6 sm:px-8 py-3 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-2 sm:gap-6 flex-wrap text-xs">
          {[
            { num: 1, label: "Upload File", done: parsedData.length > 0 || showMappingModal, active: !file && !showMappingModal },
            { num: 2, label: "Map Columns", done: parsedData.length > 0, active: showMappingModal },
            { num: 3, label: "Review & Import", done: false, active: parsedData.length > 0 && !showMappingModal },
          ].map((step, idx) => (
            <React.Fragment key={step.num}>
              <div className="flex items-center gap-2">
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold transition-colors
                    ${step.done
                      ? "bg-emerald-600 text-white"
                      : step.active
                        ? "bg-[#01728e] text-white"
                        : "bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400"}`}
                >
                  {step.done ? <Check size={11} strokeWidth={2.5} /> : step.num}
                </span>
                <span
                  className={`font-medium ${step.active || step.done
                    ? "text-slate-900 dark:text-slate-100"
                    : "text-slate-400 dark:text-slate-500"}`}
                >
                  {step.label}
                </span>
              </div>
              {idx < 2 && <div className="hidden sm:block h-px w-8 bg-slate-200 dark:bg-slate-800" />}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Hidden file input (shared by drop zone and compact file bar) */}
      <input
        key={fileInputKey}
        type="file"
        accept=".csv,.xlsx,.xls"
        className="hidden"
        id="leadFileUpload"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
      />

      {/* ── Drop Zone (expands when empty, collapses to sleek file bar once parsed) ── */}
      {parsedData.length === 0 ? (
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`relative rounded-2xl border transition-all duration-200 px-6 py-8 sm:py-10
            ${isDragging
              ? "border-[#01728e] bg-cyan-50/50 dark:bg-cyan-950/20 ring-4 ring-[#01728e]/10"
              : "border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#01728e]/50 dark:hover:border-cyan-700"}`}
        >
          <div className="flex flex-col items-center text-center max-w-xl mx-auto">
            <div
              className={`mb-3 transition-transform duration-200 ${isDragging ? "scale-105" : ""}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/uploading.svg"
                alt="Upload spreadsheet"
                className="w-64 h-64 sm:w-72 sm:h-72 object-contain select-none pointer-events-none"
              />
            </div>

            <h2 className="text-lg font-semibold text-slate-800 dark:text-white tracking-tight">
              {isDragging ? "Release to upload your spreadsheet" : "Drop your spreadsheet here, or browse"}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
              Supports <span className="font-medium text-slate-700 dark:text-slate-300">.csv</span>,{" "}
              <span className="font-medium text-slate-700 dark:text-slate-300">.xlsx</span>, and{" "}
              <span className="font-medium text-slate-700 dark:text-slate-300">.xls</span> files with automatic column detection.
            </p>

            <div className="mt-5 flex items-center gap-3">
              <label
                htmlFor="leadFileUpload"
                className="cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold
                  bg-[#01728e] hover:bg-[#015d73] text-white shadow-sm transition-all"
              >
                <UploadCloud size={17} />
                {t("choose_file")}
              </label>
            </div>

            <div className="mt-7 pt-5 border-t border-slate-100 dark:border-slate-800/80 w-full flex items-center justify-center gap-6 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-[#01728e] dark:text-cyan-400" /> Auto column mapping
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-[#01728e] dark:text-cyan-400" /> Smart phone &amp; status cleanup
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-[#01728e] dark:text-cyan-400" /> Inline cell editing
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`bg-white dark:bg-slate-900 rounded-2xl border px-5 py-3.5 flex items-center justify-between gap-4 flex-wrap shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all
            ${isDragging ? "border-blue-500 ring-4 ring-blue-500/10" : "border-slate-200/80 dark:border-slate-800"}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-100 dark:border-blue-900/70 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <FileSpreadsheet size={17} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{file?.name}</p>
                <span className="text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md">
                  {parsedData.length} {t("rows")}
                </span>
              </div>
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Drop another file anytime to replace this batch
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {csvHeaders.length > 0 && (
              <button
                type="button"
                onClick={reopenMapping}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
                  bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200
                  border border-slate-200 dark:border-slate-700
                  hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                <SlidersHorizontal size={13} />
                Re-map Columns
              </button>
            )}
            <label
              htmlFor="leadFileUpload"
              className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
                bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200
                border border-slate-200 dark:border-slate-700
                hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            >
              <UploadCloud size={13} />
              Replace File
            </label>
            <button
              type="button"
              onClick={resetUpload}
              title="Clear file"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}

      {/* ── Data Tag (shown only after mapping confirmed) ── */}
      {parsedData.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 px-5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
            <div className="flex items-center gap-3 shrink-0">
              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                <Tag size={15} />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{t("data_tag")}</p>
                <p className="text-xs text-slate-400 dark:text-slate-500">
                  {t("optional_group_this_batch_for_easy")}
                </p>
              </div>
            </div>
            <div className="flex-1 sm:ml-2 relative">
              <input
                type="text"
                value={dataTag}
                onChange={(e) => setDataTag(e.target.value)}
                placeholder={t("e_g_q2_campaign_mumbai_expo")}
                maxLength={60}
                className="w-full px-3.5 py-2 pr-8 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
              {dataTag && (
                <button
                  type="button"
                  onClick={() => setDataTag("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Validation Issues ── */}
      {validationErrors.length > 0 && (
        <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/70 rounded-2xl p-5 space-y-3.5">
          <div className="flex items-start gap-3.5">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
              <Info size={16} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                  {validationErrors.length} Validation issue{validationErrors.length > 1 ? "s" : ""} in your file, kindly resolve {validationErrors.length > 1 ? "them" : "it"}
                </h3>
                <span className="inline-flex items-center gap-1.5 text-xs text-blue-700 dark:text-blue-300 bg-white dark:bg-slate-900/70 border border-blue-200/80 dark:border-blue-800/70 px-2.5 py-1 rounded-lg font-medium">
                  <Pencil size={11} />
                  Click any highlighted cell or Edit button below to fix inline
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {validationErrors.slice(0, 10).map((error, i) => (
                  <p key={i} className="text-xs text-slate-600 dark:text-slate-300 flex items-baseline gap-1.5 flex-wrap">
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-blue-100/80 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200 font-medium text-[11px]">
                      {t("row")} {error.row}
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{error.field}:</span>
                    <span>{error.message}</span>
                  </p>
                ))}
                {validationErrors.length > 10 && (
                  <p className="text-xs text-blue-700 dark:text-blue-300 font-medium pt-1">
                    {t("and")} {validationErrors.length - 10} more issue{validationErrors.length - 10 > 1 ? "s" : ""}
                  </p>
                )}
              </div>

              {/* Quick bulk-fix bar for select fields (e.g. status, industry, priority) */}
              {invalidSelectFields.length > 0 && (
                <div className="mt-3.5 pt-3.5 border-t border-blue-200/70 dark:border-blue-800/60 flex flex-wrap items-center gap-2.5">
                  {invalidSelectFields.map(({ fieldKey, fieldLabel, options, count }) => (
                    <div
                      key={fieldKey}
                      className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 rounded-xl px-3 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                    >
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        Update <span className="font-semibold text-slate-900 dark:text-white">{fieldLabel}</span>{" "}
                        <span className="text-blue-600 dark:text-blue-400">({count})</span>
                      </span>
                      <select
                        value={bulkFixValues[fieldKey] ?? ""}
                        onChange={(e) =>
                          setBulkFixValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                        }
                        className="text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-2 py-1 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                      >
                        <option value="">Choose {fieldLabel}...</option>
                        {options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label || opt.value}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => applyBulkFixForField(fieldKey)}
                        disabled={!bulkFixValues[fieldKey]}
                        className="text-xs font-medium bg-[#01728e] hover:bg-[#015d73] disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-white px-2.5 py-1 rounded-lg transition-colors"
                      >
                        Apply
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Preview Table ── */}
      {parsedData.length > 0 && (
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 overflow-hidden shadow-sm">

          <div className="px-6 py-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              <h3 className="font-semibold text-gray-800 dark:text-gray-100 text-sm">{t("preview_2")}</h3>

              <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-800 px-2.5 py-1 rounded-full">
                {parsedData.length} {t("records")}
              </span>

              {invalidCount > 0 ? (
                <span className="text-xs bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2.5 py-1 rounded-full font-medium">
                  {invalidCount} row{invalidCount > 1 ? "s" : ""} to review
                </span>
              ) : (
                <span className="text-xs bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 border border-green-200 dark:border-green-800 px-2.5 py-1 rounded-full font-medium">
                  {t("all_rows_valid")}
                </span>
              )}

              {dataTag.trim() && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-cyan-50 dark:bg-cyan-900/20 text-cyan-600 dark:text-cyan-300 border border-cyan-100 dark:border-cyan-800">
                  <Tag size={10} /> {dataTag.trim()}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {invalidCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowOnlyInvalid((v) => !v);
                    setCurrentPage(1);
                  }}
                  className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border transition-all
                    ${showOnlyInvalid
                      ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                      : "bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/40"}`}
                >
                  <Filter size={12} />
                  {showOnlyInvalid ? `Showing ${invalidCount} Row${invalidCount > 1 ? "s" : ""} to Fix (Show All)` : `Show Only Issues (${invalidCount})`}
                </button>
              )}

              {invalidCount > 0 && (
                <button
                  type="button"
                  onClick={deleteInvalidRows}
                  className="flex items-center gap-2 text-xs font-semibold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 px-3 py-1.5 rounded-lg transition-all"
                >
                  <FaTrash className="text-xs" />
                  Remove {invalidCount} row{invalidCount > 1 ? "s" : ""} with issues
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800/60">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider sticky left-0 bg-gray-50 dark:bg-gray-800/60">
                    #
                  </th>
                  {Object.keys(parsedData[0] || {}).map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap">
                      {fieldMap.get(h)?.name || h}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {paginatedIndexedRows.map(({ lead, globalIdx }) => {
                  const rowErrs = getErrorsForRow(globalIdx);
                  const isInvalid = rowErrs.length > 0;
                  const isRowEditing = editingRowIdx === globalIdx;
                  const fieldHasError = (f: string) => rowErrs.some((e) => e.field === f);

                  return (
                    <tr
                      key={globalIdx}
                      onMouseEnter={() => setHoveredRow(globalIdx)}
                      onMouseLeave={() => setHoveredRow(null)}
                      className={`transition-colors relative
                        ${isRowEditing
                          ? "bg-blue-50/70 dark:bg-blue-900/20"
                          : isInvalid
                            ? "bg-blue-50/50 dark:bg-blue-950/25 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                            : "hover:bg-gray-50 dark:hover:bg-gray-800/40"}`}
                    >
                      <td className="px-4 py-3 relative">
                        <div className="flex items-center gap-1.5">
                          {isInvalid && (
                            <div className="relative group">
                              <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-bold flex items-center justify-center cursor-help flex-shrink-0">
                                i
                              </span>
                              <div className="absolute z-50 left-6 top-full mt-2 w-72
                                bg-gray-900 dark:bg-gray-950 text-white text-xs rounded-xl shadow-2xl p-3
                                space-y-1.5 pointer-events-none opacity-0 group-hover:opacity-100
                                transition-opacity border border-blue-700">
                                <p className="font-bold text-blue-300 mb-1.5">
                                  {rowErrs.length} item{rowErrs.length > 1 ? "s" : ""} to resolve
                                </p>
                                {rowErrs.map((e, i) => (
                                  <div key={i} className="flex items-start gap-1.5">
                                    <span className="text-blue-400 mt-0.5">•</span>
                                    <span>
                                      <span className="font-semibold text-blue-200">{e.field}:</span>{" "}
                                      <span className="text-gray-300">{e.message}</span>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          <span className={`text-xs ${isInvalid ? "text-blue-600 dark:text-blue-400 font-medium" : "text-gray-400"}`}>
                            {globalIdx + 1}
                          </span>
                        </div>
                      </td>

                      {Object.entries(lead).map(([header, value]) => {
                        const hasErr = fieldHasError(header);
                        const errMsg = rowErrs.find((e) => e.field === header)?.message;
                        const fieldDef = fieldMap.get(header);
                        const isSelectField =
                          fieldDef?.type === "select" &&
                          Boolean(fieldDef.options?.length) &&
                          header !== "source";
                        const isCellEditing =
                          !isRowEditing &&
                          editingCell?.row === globalIdx &&
                          editingCell?.field === header;

                        // ── 1. Full-Row Edit Mode ──
                        if (isRowEditing) {
                          const draftVal = String(rowDraft[header] ?? "");
                          const validVals = fieldDef?.options?.map((o) => o.value) ?? [];
                          return (
                            <td key={header} className="px-3 py-2 whitespace-nowrap min-w-[150px]">
                              {isSelectField ? (
                                <select
                                  value={draftVal}
                                  onChange={(e) =>
                                    setRowDraft((prev) => ({ ...prev, [header]: e.target.value }))
                                  }
                                  className={`w-full px-2.5 py-1.5 text-xs rounded-lg border bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500
                                    ${hasErr ? "border-blue-400 dark:border-blue-500 ring-1 ring-blue-200 dark:ring-blue-800" : "border-gray-300 dark:border-gray-700"}`}
                                >
                                  <option value="">— Select —</option>
                                  {draftVal && !validVals.includes(draftVal) && (
                                    <option value={draftVal} disabled>
                                      Invalid: {draftVal}
                                    </option>
                                  )}
                                  {fieldDef?.options?.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label || opt.value}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type={fieldDef?.type === "number" ? "number" : "text"}
                                  value={draftVal}
                                  placeholder={fieldDef?.name || header}
                                  onChange={(e) =>
                                    setRowDraft((prev) => ({ ...prev, [header]: e.target.value }))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") saveRowEdit(globalIdx);
                                    if (e.key === "Escape") cancelRowEdit();
                                  }}
                                  className={`w-full px-2.5 py-1.5 text-xs rounded-lg border bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500
                                    ${hasErr ? "border-blue-400 dark:border-blue-500 ring-1 ring-blue-200 dark:ring-blue-800" : "border-gray-300 dark:border-gray-700"}`}
                                />
                              )}
                            </td>
                          );
                        }

                        // ── 2. Single-Cell Inline Edit Mode ──
                        if (isCellEditing) {
                          const validVals = fieldDef?.options?.map((o) => o.value) ?? [];
                          return (
                            <td key={header} className="px-3 py-2 whitespace-nowrap min-w-[160px]">
                              {isSelectField ? (
                                <select
                                  autoFocus
                                  value={cellDraft}
                                  onChange={(e) => commitCellEdit(globalIdx, header, e.target.value)}
                                  onBlur={() => cancelCellEdit()}
                                  onKeyDown={(e) => {
                                    if (e.key === "Escape") cancelCellEdit();
                                  }}
                                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-cyan-500 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                                >
                                  <option value="">— Select —</option>
                                  {cellDraft && !validVals.includes(cellDraft) && (
                                    <option value={cellDraft} disabled>
                                      Invalid: {cellDraft}
                                    </option>
                                  )}
                                  {fieldDef?.options?.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label || opt.value}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  autoFocus
                                  type={fieldDef?.type === "number" ? "number" : "text"}
                                  value={cellDraft}
                                  placeholder={fieldDef?.name || header}
                                  onChange={(e) => setCellDraft(e.target.value)}
                                  onBlur={() => commitCellEdit(globalIdx, header)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitCellEdit(globalIdx, header);
                                    if (e.key === "Escape") cancelCellEdit();
                                  }}
                                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-cyan-500 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                                />
                              )}
                            </td>
                          );
                        }

                        // ── 3. Display Mode (Click any cell to edit inline) ──
                        const displayStr = formatCellDisplay(header, value);

                        return (
                          <td
                            key={header}
                            title={errMsg ? `${errMsg} — Click to edit` : "Click to edit"}
                            onClick={() => startCellEdit(globalIdx, header)}
                            className={`px-4 py-3 whitespace-nowrap text-sm max-w-[200px] truncate cursor-pointer group/cell transition-colors
                              ${hasErr
                                ? "text-blue-700 dark:text-blue-300 font-medium hover:bg-blue-100/70 dark:hover:bg-blue-900/35"
                                : "text-gray-700 dark:text-gray-200 hover:bg-blue-50/40 dark:hover:bg-gray-800"}`}
                          >
                            {displayStr !== "" ? (
                              <span className="inline-flex items-center gap-1.5 max-w-full">
                                <span className={`truncate ${hasErr ? "underline decoration-dotted decoration-blue-400" : ""}`}>
                                  {displayStr}
                                </span>
                                {hasErr ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-200 text-[10px] font-semibold flex-shrink-0"
                                    title={errMsg}
                                  >
                                    <Pencil size={9} /> Fix
                                  </span>
                                ) : (
                                  <Pencil
                                    size={11}
                                    className="text-gray-400 opacity-0 group-hover/cell:opacity-100 transition-opacity flex-shrink-0"
                                  />
                                )}
                              </span>
                            ) : hasErr ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-200 italic text-xs">
                                <Pencil size={10} /> {t("missing")} — edit
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-gray-300 dark:text-gray-600">
                                —
                                <Pencil
                                  size={11}
                                  className="text-gray-400 opacity-0 group-hover/cell:opacity-100 transition-opacity"
                                />
                              </span>
                            )}
                          </td>
                        );
                      })}

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {isRowEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => saveRowEdit(globalIdx)}
                                title="Save row"
                                className="w-7 h-7 flex items-center justify-center rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white transition-all shadow-xs"
                              >
                                <Check size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={cancelRowEdit}
                                title="Cancel"
                                className="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 transition-all"
                              >
                                <X size={13} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => startRowEdit(globalIdx)}
                                title="Edit row"
                                className={`w-7 h-7 flex items-center justify-center rounded-lg transition-all
                                  ${isInvalid
                                    ? "bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 hover:bg-blue-200 dark:hover:bg-blue-900/60"
                                    : "bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400"}`}
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteRow(globalIdx)}
                                title={t("delete_row")}
                                className="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-400 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-500 transition-all"
                              >
                                <FaTrash className="text-[10px]" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 dark:border-gray-800">
            <span className="text-sm text-gray-500 dark:text-gray-400">
              {t("showing")}{" "}
              <span className="font-medium text-gray-700 dark:text-gray-200">
                {filteredIndexedRows.length === 0 ? 0 : (currentPage - 1) * ITEMS_PER_PAGE + 1}
              </span>
              –
              <span className="font-medium text-gray-700 dark:text-gray-200">
                {Math.min(currentPage * ITEMS_PER_PAGE, filteredIndexedRows.length)}
              </span>{" "}
              {t("of")}{" "}
              <span className="font-medium text-gray-700 dark:text-gray-200">{filteredIndexedRows.length}</span>
            </span>

            <div className="flex gap-1">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-sm bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft size={15} />
              </button>

              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                let p: number;
                if (totalPages <= 5) p = i + 1;
                else if (currentPage <= 3) p = i + 1;
                else if (currentPage >= totalPages - 2) p = totalPages - 4 + i;
                else p = currentPage - 2 + i;
                return (
                  <button
                    key={i}
                    onClick={() => setCurrentPage(p)}
                    className={`min-w-8 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors
                      ${currentPage === p
                        ? "bg-[#01728e] text-white shadow-xs"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"}`}
                  >
                    {p}
                  </button>
                );
              })}

              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-sm bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Submit ── */}
      {parsedData.length > 0 && (
        <div className="flex justify-end items-center gap-4 pt-1">
          {invalidCount > 0 && (
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
              {invalidCount} row{invalidCount > 1 ? "s" : ""} in your file need{invalidCount > 1 ? "" : "s"} to be resolved or removed before importing
            </p>
          )}
          <button
            onClick={handleBulkUpload}
            disabled={isUploading || invalidCount > 0}
            className="inline-flex items-center gap-2 bg-[#01728e] hover:bg-[#015d73] text-white text-sm font-medium px-5 py-2.5 rounded-xl transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ArrowUpRight size={16} />
            {isUploading
              ? "Importing..."
              : `Import ${parsedData.length} Lead${parsedData.length > 1 ? "s" : ""}`}
          </button>
        </div>
      )}
    </div>
  );
};

export default BulkLeadUpload;
