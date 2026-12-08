"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { RootState } from "@/src/store";
import { LeadStatus, LeadStatusService, DealStageSettingsService } from "@/src/services/leadStatus.service";

const statusCache = new Map<string, LeadStatus[]>();

export function useLeadStatuses(entity: "lead" | "deal" = "lead") {
  const eventName = entity === "deal" ? "deal-stages" : "lead-statuses";
  const service = entity === "deal" ? DealStageSettingsService : LeadStatusService;
  const userId = useSelector((s: RootState) => s.auth.user?.id || s.auth.user?._id);
  const cacheKey = userId ? `${entity}:${userId}` : "";
  const requestRef = useRef(0);
  const [statuses, setStatuses] = useState<LeadStatus[]>(() => (cacheKey ? statusCache.get(cacheKey) ?? [] : []));
  const [loading, setLoading] = useState<boolean>(() => (cacheKey ? !statusCache.has(cacheKey) : true));
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const request = ++requestRef.current;
    if (!userId) { setStatuses([]); setLoading(false); return; }
    try {
      const res = await service.list();
      if (request !== requestRef.current) return;
      const next = res.data.data || [];
      statusCache.set(`${entity}:${userId}`, next);
      setStatuses(next);
      setError("");
    } catch { if (request === requestRef.current) setError(`Unable to load ${entity} stages. Please retry.`); }
    finally { if (request === requestRef.current) setLoading(false); }
  }, [userId, service, entity]);
  useEffect(() => {
    const cached = cacheKey ? statusCache.get(cacheKey) : undefined;
    if (cached) {
      setStatuses(cached);
      setError("");
      setLoading(false);
    } else {
      setStatuses([]);
      setError("");
      setLoading(true);
    }
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(`${eventName}-changed`, refresh);
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(eventName) : null;
    if (channel) channel.onmessage = () => { void refresh(); };
    return () => { ++requestRef.current; window.removeEventListener("focus", refresh); window.removeEventListener(`${eventName}-changed`, refresh); channel?.close(); };
  }, [refresh, eventName, cacheKey]);
  const label = useCallback(
    (key: string) => statuses.find(s => s.key === (entity === "deal" && key === "closed_won" ? "won" : key))?.name || key?.replace(/_/g, " "),
    [statuses, entity]
  );
  return { statuses, loading, error, refresh,
    options: statuses.map(s => ({ label: s.name, value: s.key })),
    label,
  };
}
export function useDealStages() { return useLeadStatuses("deal"); }
