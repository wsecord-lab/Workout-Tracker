"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setExerciseRest } from "@/app/actions/exercises";
import { REST_PRESETS, formatRest } from "@/lib/rest";

/**
 * Planned rest for one exercise, set while planning. In a superset it's the rest
 * after each round and is saved on every exercise in the group. "Auto" means no
 * plan: workout mode uses the rest from last time, else 90s.
 */
export function RestPicker({
  exerciseId,
  restSeconds,
  inGroup,
  disabled = false,
}: {
  exerciseId: string;
  restSeconds: number | null;
  inGroup: boolean;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState<number | null>(restSeconds);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useEffect(() => { setValue(restSeconds); }, [restSeconds]);

  // Keep an odd value (e.g. 100s set by the AI) selectable.
  const options = value != null && !REST_PRESETS.includes(value as (typeof REST_PRESETS)[number])
    ? [...REST_PRESETS, value].sort((a, b) => a - b)
    : [...REST_PRESETS];

  function onChange(raw: string) {
    const next = raw === "" ? null : Number(raw);
    const prev = value;
    setValue(next);
    setError(null);
    startTransition(async () => {
      const result = await setExerciseRest(exerciseId, next);
      if (!result.ok) {
        setValue(prev);
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <label className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <span aria-hidden="true">⏱</span>
      <span>{inGroup ? "Rest after each round" : "Rest between sets"}</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || pending}
        className="input w-auto px-1.5 py-0.5 text-xs"
        aria-label={inGroup ? "Rest after each round of the superset" : "Rest between sets"}
      >
        <option value="">Auto (last time)</option>
        {options.map((s) => (
          <option key={s} value={s}>{formatRest(s)}</option>
        ))}
      </select>
      {error && <span className="text-error">{error}</span>}
    </label>
  );
}
