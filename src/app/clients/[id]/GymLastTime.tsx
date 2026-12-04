"use client";

import { useState, useTransition } from "react";
import { clearPreviousSessionBestCache, usePreviousSessionBest } from "@/hooks/usePreviousSessionBest";
import { setExercisePerGym, setGymSetupNote } from "@/app/actions/gyms";
import { formatWeight } from "@/lib/units";

function shortDate(d: string): string {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * Workout-mode "last time" for personal-tools clients. Per-gym exercises show
 * the numbers from this gym (and the other gyms underneath) plus the saved
 * machine setup; everything else shows the last time at any gym.
 * Only the client themselves (`isOwner`) can flip the per-gym switch or edit setup.
 */
export function GymLastTime({
  clientId,
  sessionDate,
  exerciseName,
  gymId,
  isOwner,
}: {
  clientId: string;
  sessionDate: Date | string;
  exerciseName: string;
  gymId: string | null;
  isOwner: boolean;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const { data, loading } = usePreviousSessionBest({
    clientId,
    sessionDate,
    exerciseName,
    gymId,
    refreshKey,
    enabled: true,
  });
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const personal = data?.personal;
  const perGym = personal?.perGym ?? false;

  function togglePerGym() {
    setError(null);
    startTransition(async () => {
      const result = await setExercisePerGym(clientId, exerciseName, !perGym);
      if (!result.ok) setError(result.error);
      else {
        clearPreviousSessionBestCache();
        setRefreshKey((k) => k + 1);
      }
    });
  }

  function saveNote() {
    if (!gymId) return;
    setError(null);
    startTransition(async () => {
      const result = await setGymSetupNote(gymId, exerciseName, noteDraft);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEditingNote(false);
      clearPreviousSessionBestCache();
      setRefreshKey((k) => k + 1);
    });
  }

  if (loading && !data) {
    return <p className="mb-2 text-xs text-muted">Loading last time…</p>;
  }
  if (!data) return null;

  const chipCls = perGym
    ? "border-[#b9d0f5] bg-[#e0ecff] text-[#1e4b8f] dark:border-[#1e4b8f] dark:bg-[#132544] dark:text-[#b9d0f5]"
    : "border-border bg-background text-muted";
  const chipText = perGym ? "per gym" : "any gym";

  const head = personal?.gymName
    ? data.found
      ? <>Last time <b className="font-semibold">at {personal.gymName}</b>: {formatWeight(data.weight)} × {data.reps} · {shortDate(data.performedAt)}</>
      : <>First time at {personal.gymName}</>
    : data.found
      ? <>Last time: {formatWeight(data.weight)} × {data.reps} · {shortDate(data.performedAt)}</>
      : <>No previous history</>;

  return (
    <div className="mb-3 space-y-1.5">
      <div className="flex items-start gap-2 rounded border border-border bg-background px-2 py-1.5 text-xs text-[var(--text)]">
        <div className="min-w-0 flex-1">
          <p>{head}</p>
          {personal?.others.map((o) => (
            <p key={o.gymName ?? "none"} className="text-[11px] text-muted">
              {o.gymName ? `At ${o.gymName}` : "Before gyms were tracked"}: {formatWeight(o.weight)} × {o.reps} · {shortDate(o.performedAt)}
            </p>
          ))}
        </div>
        {isOwner ? (
          <button
            type="button"
            onClick={togglePerGym}
            disabled={isPending}
            aria-pressed={perGym}
            title={perGym ? "Weights tracked separately at each gym. Tap to share across gyms." : "Same weights at every gym. Tap to track per gym."}
            className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${chipCls}`}
          >
            {chipText}
          </button>
        ) : (
          <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${chipCls}`}>
            {chipText}
          </span>
        )}
      </div>

      {perGym && gymId && (editingNote ? (
        <div className="flex items-center gap-2">
          <input
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); saveNote(); }
              if (e.key === "Escape") setEditingNote(false);
            }}
            placeholder="Seat 4, pad 2, rope at top notch…"
            aria-label="Machine setup at this gym"
            maxLength={200}
            autoFocus
            disabled={isPending}
            className="input min-w-0 flex-1 px-2 py-1.5 text-xs"
          />
          <button type="button" onClick={saveNote} disabled={isPending}
            className="rounded bg-primary px-2.5 py-1.5 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-50">
            Save
          </button>
          <button type="button" onClick={() => setEditingNote(false)} disabled={isPending} className="btn-secondary text-xs py-1.5 px-2">
            Cancel
          </button>
        </div>
      ) : personal?.setupNote ? (
        <p className="flex items-center gap-1.5 text-xs text-[var(--text)]">
          <span aria-hidden="true">🔧</span>
          <span className="min-w-0 flex-1 break-words"><b className="font-semibold">Setup:</b> {personal.setupNote}</span>
          {isOwner && (
            <button type="button" onClick={() => { setNoteDraft(personal.setupNote ?? ""); setEditingNote(true); }}
              className="shrink-0 rounded p-1 text-muted hover:text-[var(--text)]" aria-label="Edit setup note">
              ✎
            </button>
          )}
        </p>
      ) : isOwner ? (
        <button type="button" onClick={() => { setNoteDraft(""); setEditingNote(true); }}
          className="flex items-center gap-1.5 text-xs text-muted hover:text-[var(--text)]">
          <span aria-hidden="true">🔧</span> Add setup note (seat, pad…)
        </button>
      ) : null)}
      {error && <p className="text-xs text-error">{error}</p>}
    </div>
  );
}
