"use client";

import { useCallback, useEffect, useState } from "react";
import type { PreviousSessionBestResponse } from "@/app/api/clients/[id]/exercises/previous-session-best/route";

export type PreviousSessionBest = PreviousSessionBestResponse;

const cache = new Map<string, PreviousSessionBest>();

/** Forget cached results, e.g. after a gym or per-gym setting changed. */
export function clearPreviousSessionBestCache(): void {
  cache.clear();
}

function cacheKey(
  clientId: string,
  sessionDate: string,
  catalogExerciseId: string,
  exerciseName: string,
  gymId: string,
  refreshKey: number
): string {
  return `${clientId}:${sessionDate}:${catalogExerciseId}:${exerciseName}:${gymId}:${refreshKey}`;
}

type Options = {
  clientId: string;
  sessionDate: Date | string;
  catalogExerciseId?: string | null;
  exerciseName?: string | null;
  /** The session's gym, for per-gym "last time" (personal-tools clients). */
  gymId?: string | null;
  /** Bump to refetch after a setting changed. */
  refreshKey?: number;
  enabled: boolean;
};

export function usePreviousSessionBest({
  clientId,
  sessionDate,
  catalogExerciseId,
  exerciseName,
  gymId,
  refreshKey = 0,
  enabled,
}: Options): { data: PreviousSessionBest | null; loading: boolean } {
  const sessionDateStr = typeof sessionDate === "string" ? sessionDate : sessionDate.toISOString();
  const catId = catalogExerciseId ?? "";
  const name = exerciseName ?? "";
  const gym = gymId ?? "";
  const key = cacheKey(clientId, sessionDateStr, catId, name, gym, refreshKey);

  const [data, setData] = useState<PreviousSessionBest | null>(() => (enabled ? cache.get(key) ?? null : null));
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    if (!enabled || (!catId && !name.trim())) {
      setData(null);
      return;
    }
    const cached = cache.get(key);
    if (cached !== undefined) {
      setData(cached);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ sessionDate: sessionDateStr });
      if (catId) params.set("catalogExerciseId", catId);
      if (name.trim()) params.set("exerciseName", name.trim());
      if (gym) params.set("gymId", gym);
      const res = await fetch(`/api/clients/${clientId}/exercises/previous-session-best?${params}`);
      if (!res.ok) {
        setData({ found: false });
        return;
      }
      const json = (await res.json()) as PreviousSessionBest;
      setData(json);
      cache.set(key, json);
    } catch {
      setData({ found: false });
    } finally {
      setLoading(false);
    }
  }, [enabled, clientId, sessionDateStr, catId, name, gym, key]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { data, loading };
}
