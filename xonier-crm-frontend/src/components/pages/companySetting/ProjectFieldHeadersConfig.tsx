"use client";

import React, { useEffect, useState } from "react";
import { FiSave, FiRotateCcw, FiLayers, FiPlus, FiTrash2, FiEye, FiEyeOff } from "react-icons/fi";
import { toast } from "react-toastify";
import CompanyService from "@/src/services/company.service";
import { UserFormService } from "@/src/services/userForm.service";
import { CustomField } from "@/src/types/userForm/userForm.types";

export interface ProjectFieldConfigItem {
  labels: Record<string, string>;
  hiddenFields: string[];
  extraFields: Array<{ key: string; label: string; type: string }>;
}

const DEFAULT_PROJECT_TYPES = ["mobile_app", "website", "web_app", "crm"];
const EMPTY_PROJECT_CFG: ProjectFieldConfigItem = { labels: {}, hiddenFields: [], extraFields: [] };

export default function ProjectFieldHeadersConfig() {
  const [fields, setFields] = useState<CustomField[]>([]);
  const [projectTypes, setProjectTypes] = useState<string[]>(DEFAULT_PROJECT_TYPES);
  const [customProjectTypes, setCustomProjectTypes] = useState<string[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>(DEFAULT_PROJECT_TYPES[0]);
  const [customProjectInput, setCustomProjectInput] = useState("");
  const [configsMap, setConfigsMap] = useState<Record<string, ProjectFieldConfigItem>>({});
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldType, setNewFieldType] = useState("text");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      UserFormService.getAllLead().catch(() => null),
      CompanyService.getProjectFieldSettings().catch(() => ({ projectFieldConfigs: {}, customProjectTypes: [] })),
    ])
      .then(([formRes, savedSettings]) => {
        if (!active) return;
        const selectedFields: CustomField[] = formRes?.data?.data?.selectedFormFields ?? [];
        const editableFields = selectedFields.filter((f) => f.key !== "projectType");
        setFields(editableFields);

        const ptField = selectedFields.find((f) => f.key === "projectType");
        const fromForm = (ptField?.options ?? []).map((o) => o.value).filter(Boolean);
        const savedMap = savedSettings.projectFieldConfigs || {};
        const savedTypes = savedSettings.customProjectTypes || [];
        const merged = Array.from(new Set([...fromForm, ...DEFAULT_PROJECT_TYPES, ...savedTypes, ...Object.keys(savedMap)]));
        setProjectTypes(merged);
        setCustomProjectTypes(savedTypes);
        if (merged.length > 0) setSelectedProject(merged[0]);
        setConfigsMap(savedMap);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentCfg: ProjectFieldConfigItem = configsMap[selectedProject] || EMPTY_PROJECT_CFG;

  const updateCurrentCfg = (updater: (prev: ProjectFieldConfigItem) => ProjectFieldConfigItem) => {
    setConfigsMap((prev) => ({
      ...prev,
      [selectedProject]: updater(prev[selectedProject] || { labels: {}, hiddenFields: [], extraFields: [] }),
    }));
  };

  const handleLabelChange = (fieldKey: string, value: string) => {
    updateCurrentCfg((cfg) => {
      const labels = { ...cfg.labels };
      if (!value.trim()) delete labels[fieldKey];
      else labels[fieldKey] = value;
      return { ...cfg, labels };
    });
  };

  const handleToggleHidden = (fieldKey: string) => {
    updateCurrentCfg((cfg) => {
      const exists = cfg.hiddenFields.includes(fieldKey);
      const hiddenFields = exists
        ? cfg.hiddenFields.filter((k) => k !== fieldKey)
        : [...cfg.hiddenFields, fieldKey];
      return { ...cfg, hiddenFields };
    });
  };

  const handleAddExtraField = () => {
    const label = newFieldLabel.trim();
    if (!label) return;
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!key) return;
    if (fields.some((f) => f.key === key) || currentCfg.extraFields.some((f) => f.key === key)) {
      toast.info("A field with this key already exists");
      return;
    }
    updateCurrentCfg((cfg) => ({
      ...cfg,
      extraFields: [...cfg.extraFields, { key, label, type: newFieldType }],
    }));
    setNewFieldLabel("");
    setNewFieldType("text");
  };

  const handleRemoveExtraField = (key: string) => {
    updateCurrentCfg((cfg) => ({
      ...cfg,
      extraFields: cfg.extraFields.filter((f) => f.key !== key),
    }));
  };

  const handleResetProject = () => {
    setConfigsMap((prev) => {
      const copy = { ...prev };
      delete copy[selectedProject];
      return copy;
    });
  };

  const handleAddProjectType = async () => {
    const clean = customProjectInput.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!clean) return;
    const nextProjectTypes = projectTypes.includes(clean) ? projectTypes : [...projectTypes, clean];
    const nextCustomTypes = customProjectTypes.includes(clean) ? customProjectTypes : [...customProjectTypes, clean];
    setProjectTypes(nextProjectTypes);
    setCustomProjectTypes(nextCustomTypes);
    setSelectedProject(clean);
    setCustomProjectInput("");
    try {
      const updated = await CompanyService.updateProjectFieldConfigs(configsMap, nextCustomTypes);
      setConfigsMap(updated.projectFieldConfigs);
      setCustomProjectTypes(updated.customProjectTypes);
      toast.success(`Project type "${clean.replace(/_/g, " ").toUpperCase()}" saved!`);
    } catch {
      toast.error("Failed to save new project type");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await CompanyService.updateProjectFieldConfigs(configsMap, customProjectTypes);
      setConfigsMap(updated.projectFieldConfigs);
      setCustomProjectTypes(updated.customProjectTypes);
      toast.success("Project-wise lead fields saved!");
    } catch {
      toast.error("Failed to save project field configuration");
    } finally {
      setSaving(false);
    }
  };

  const countChanges = (cfg?: ProjectFieldConfigItem) =>
    (cfg ? Object.keys(cfg.labels || {}).length + (cfg.hiddenFields || []).length + (cfg.extraFields || []).length : 0);

  return (
    <div className="mt-8 bg-white dark:bg-gray-800 rounded-xl border border-slate-200 dark:border-gray-700 p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-gray-700 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-50 dark:bg-cyan-900/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
            <FiLayers size={18} />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Dynamic Lead Fields by Project Type
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              For each Project Type, rename existing headers, hide/remove fields you don&apos;t need, or add brand-new custom fields (e.g. &quot;Machinery Count&quot;).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          <FiSave size={14} />
          {saving ? "Saving..." : "Save Configuration"}
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500 py-6 text-center">Loading lead fields...</p>
      ) : (
        <>
          {/* Project Type Tabs + Add Project */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {projectTypes.map((pt) => {
                const count = countChanges(configsMap[pt]);
                const active = selectedProject === pt;
                return (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setSelectedProject(pt)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                      active
                        ? "bg-cyan-600 text-white border-cyan-600"
                        : "bg-slate-50 dark:bg-gray-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-gray-700 hover:border-cyan-400"
                    }`}
                  >
                    <span>{pt.replace(/_/g, " ").toUpperCase()}</span>
                    {count > 0 && (
                      <span className={`px-1.5 rounded-full text-[10px] ${active ? "bg-white/20 text-white" : "bg-cyan-100 text-cyan-700"}`}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customProjectInput}
                onChange={(e) => setCustomProjectInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddProjectType())}
                placeholder="Add project type..."
                className="h-8 w-44 rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 text-xs outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={handleAddProjectType}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-gray-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                <FiPlus size={12} /> Add
              </button>
              {countChanges(currentCfg) > 0 && (
                <button
                  type="button"
                  onClick={handleResetProject}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-rose-200 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <FiRotateCcw size={12} /> Reset
                </button>
              )}
            </div>
          </div>

          {/* Add New Custom Field Header for this Project */}
          <div className="rounded-xl border border-cyan-200/80 dark:border-cyan-800/50 bg-cyan-50/40 dark:bg-cyan-950/20 p-4 space-y-3">
            <p className="text-xs font-bold text-slate-800 dark:text-white">
              Add Custom Fields for {selectedProject.replace(/_/g, " ").toUpperCase()}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddExtraField())}
                placeholder="New field header (e.g. Machinery Count, Plant Size)"
                className="h-9 flex-1 min-w-[220px] rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 text-xs outline-none focus:border-cyan-500"
              />
              <select
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 text-xs outline-none"
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="email">Email</option>
                <option value="phone">Phone</option>
                <option value="date">Date</option>
                <option value="textarea">Long Text</option>
              </select>
              <button
                type="button"
                onClick={handleAddExtraField}
                className="inline-flex items-center gap-1 h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                <FiPlus size={13} /> Add Field
              </button>
            </div>

            {currentCfg.extraFields.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {currentCfg.extraFields.map((ef) => (
                  <span
                    key={ef.key}
                    className="inline-flex items-center gap-2 rounded-lg border border-cyan-300 dark:border-cyan-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-white"
                  >
                    <span>{ef.label}</span>
                    <span className="text-[10px] font-mono uppercase text-slate-400">{ef.type}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveExtraField(ef.key)}
                      title="Remove custom field"
                      className="text-rose-500 hover:text-rose-700 cursor-pointer"
                    >
                      <FiTrash2 size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Existing Default Fields: Rename OR Hide/Remove */}
          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
              Existing Default Fields (Rename or Remove/Hide for this Project)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto pr-1">
              {fields.map((field) => {
                const isHidden = currentCfg.hiddenFields.includes(field.key);
                const customVal = currentCfg.labels[field.key] ?? "";
                return (
                  <div
                    key={field.key}
                    className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 transition ${
                      isHidden
                        ? "border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 opacity-70"
                        : "border-slate-200/80 dark:border-gray-700 bg-slate-50/50 dark:bg-gray-900/40"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleHidden(field.key)}
                      title={isHidden ? "Restore this field" : "Remove/hide this field for this project"}
                      className={`p-1.5 rounded-md border text-xs cursor-pointer shrink-0 ${
                        isHidden
                          ? "border-rose-300 bg-rose-100 text-rose-600"
                          : "border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-emerald-600"
                      }`}
                    >
                      {isHidden ? <FiEyeOff size={13} /> : <FiEye size={13} />}
                    </button>
                    <div className="w-1/3 min-w-0">
                      <p className={`text-xs font-semibold truncate ${isHidden ? "line-through text-slate-400" : "text-slate-800 dark:text-slate-100"}`}>
                        {field.name || field.key}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 truncate">{field.key}</p>
                    </div>
                    <input
                      type="text"
                      disabled={isHidden}
                      value={customVal}
                      onChange={(e) => handleLabelChange(field.key, e.target.value)}
                      placeholder={isHidden ? "Hidden for this project" : `Default: ${field.name || field.key}`}
                      className="flex-1 h-8 rounded-md border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-2.5 text-xs text-slate-800 dark:text-white outline-none focus:border-cyan-500 disabled:opacity-50"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
