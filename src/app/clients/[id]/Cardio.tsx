"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CardioEntry } from "@prisma/client";
import {
  addCardioEntry,
  deleteCardioEntry,
  getLastCardio,
  setCardioEntryDone,
  setCardioRoundsDone,
  updateCardioEntry,
  type LastCardio,
} from "@/app/actions/cardio";
import {
  CARDIO_ACTIVITIES,
  cardioIcon,
  formatCardioResult,
  formatCardioSettings,
  formatCardioTarget,
  formatIntervals,
  isIntervalEntry,
  type CardioInput,
} from "@/lib/cardio";

export type CardioEntryRow = CardioEntry;

type Result = { ok: true } | { ok: false; error: string };

function str(n: number | null | undefined): string {
  return n == null ? "" : String(n);
}

function shortDate(d: string | Date): string {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Which machine settings make sense for an activity. */
function settingFields(activity: string): { incline: boolean; speed: boolean; level: boolean } {
  const a = activity.toLowerCase();
  if (/treadmill|walk|run|jog/.test(a)) return { incline: true, speed: true, level: false };
  if (/bike|cycle|row|stair|step|elliptical|climb|ski/.test(a)) return { incline: false, speed: false, level: true };
  return { incline: true, speed: true, level: true };
}

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  onBlur,
  step = "any",
  inputMode = "decimal",
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  onBlur?: () => void;
  step?: string;
  inputMode?: "decimal" | "numeric";
  disabled?: boolean;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[11px] text-muted">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode={inputMode}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        disabled={disabled}
        className="input w-full px-2 py-1.5 text-sm placeholder:italic placeholder:opacity-50"
      />
    </div>
  );
}

// ─── Plan form (add / edit) ───────────────────────────────────────────────────

type PlanState = {
  activity: string;
  custom: string;
  mode: "steady" | "intervals";
  targetMinutes: string;
  targetDistanceMi: string;
  inclinePct: string;
  speedMph: string;
  level: string;
  rounds: string;
  workSeconds: string;
  restSeconds: string;
  workLevel: string;
  restLevel: string;
  notes: string;
};

function planFrom(e?: CardioEntryRow): PlanState {
  const preset = e ? (CARDIO_ACTIVITIES as readonly string[]).includes(e.activity) : true;
  return {
    activity: e ? (preset ? e.activity : "__other") : CARDIO_ACTIVITIES[0],
    custom: e && !preset ? e.activity : "",
    mode: e && isIntervalEntry(e) ? "intervals" : "steady",
    targetMinutes: str(e?.targetMinutes),
    targetDistanceMi: str(e?.targetDistanceMi),
    inclinePct: str(e?.inclinePct),
    speedMph: str(e?.speedMph),
    level: str(e?.level),
    rounds: str(e?.rounds),
    workSeconds: str(e?.workSeconds),
    restSeconds: str(e?.restSeconds),
    workLevel: str(e?.workLevel),
    restLevel: str(e?.restLevel),
    notes: e?.notes ?? "",
  };
}

function planToInput(p: PlanState): CardioInput {
  const activity = p.activity === "__other" ? p.custom : p.activity;
  const intervals = p.mode === "intervals";
  return {
    activity,
    targetMinutes: intervals ? null : p.targetMinutes,
    targetDistanceMi: intervals ? null : p.targetDistanceMi,
    inclinePct: p.inclinePct,
    speedMph: p.speedMph,
    level: intervals ? null : p.level,
    rounds: intervals ? p.rounds : null,
    workSeconds: intervals ? p.workSeconds : null,
    restSeconds: intervals ? p.restSeconds : null,
    workLevel: intervals ? p.workLevel : null,
    restLevel: intervals ? p.restLevel : null,
    notes: p.notes,
  };
}

export function CardioPlanForm({
  idPrefix,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  idPrefix: string;
  initial?: CardioEntryRow;
  submitLabel: string;
  onSubmit: (input: CardioInput) => Promise<Result>;
  onCancel: () => void;
}) {
  const [p, setP] = useState<PlanState>(() => planFrom(initial));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const set = (k: keyof PlanState) => (v: string) => setP((prev) => ({ ...prev, [k]: v }));
  const activity = p.activity === "__other" ? p.custom : p.activity;
  const show = settingFields(activity);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await onSubmit(planToInput(p));
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-md border border-border bg-background p-3">
      <div>
        <label htmlFor={`${idPrefix}-activity`} className="block text-xs font-medium text-[var(--text)]">
          Activity
        </label>
        <select
          id={`${idPrefix}-activity`}
          value={p.activity}
          onChange={(e) => set("activity")(e.target.value)}
          className="input w-full py-1.5 text-sm"
          disabled={isPending}
        >
          {CARDIO_ACTIVITIES.map((a) => (
            <option key={a} value={a}>
              {cardioIcon(a)} {a}
            </option>
          ))}
          <option value="__other">Other…</option>
        </select>
        {p.activity === "__other" && (
          <input
            value={p.custom}
            onChange={(e) => set("custom")(e.target.value)}
            placeholder="e.g. Assault bike"
            aria-label="Activity name"
            maxLength={60}
            className="input mt-1.5 w-full py-1.5 text-sm"
            disabled={isPending}
          />
        )}
      </div>

      <div className="flex overflow-hidden rounded-md border border-border text-sm font-semibold" role="radiogroup" aria-label="Type">
        {(["steady", "intervals"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={p.mode === m}
            onClick={() => set("mode")(m)}
            className={`flex-1 py-2 ${p.mode === m ? "bg-primary text-white" : "bg-surface text-[var(--text)]"}`}
          >
            {m === "steady" ? "Steady" : "Intervals"}
          </button>
        ))}
      </div>

      {p.mode === "steady" ? (
        <div className="grid grid-cols-2 gap-2">
          <Field id={`${idPrefix}-tmin`} label="Target time (min)" value={p.targetMinutes} onChange={set("targetMinutes")} />
          <Field id={`${idPrefix}-tdist`} label="Target distance (mi)" value={p.targetDistanceMi} onChange={set("targetDistanceMi")} />
          {show.incline && <Field id={`${idPrefix}-inc`} label="Incline (%)" value={p.inclinePct} onChange={set("inclinePct")} />}
          {show.speed && <Field id={`${idPrefix}-spd`} label="Speed (mph)" value={p.speedMph} onChange={set("speedMph")} />}
          {show.level && <Field id={`${idPrefix}-lvl`} label="Level / resistance" value={p.level} onChange={set("level")} />}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Field id={`${idPrefix}-rounds`} label="Rounds" value={p.rounds} onChange={set("rounds")} step="1" inputMode="numeric" />
          <div className="hidden sm:block" />
          <Field id={`${idPrefix}-work`} label="Work (seconds)" value={p.workSeconds} onChange={set("workSeconds")} step="1" inputMode="numeric" />
          <Field id={`${idPrefix}-rest`} label="Rest (seconds)" value={p.restSeconds} onChange={set("restSeconds")} step="1" inputMode="numeric" />
          <Field id={`${idPrefix}-wlvl`} label="Work level / speed" value={p.workLevel} onChange={set("workLevel")} />
          <Field id={`${idPrefix}-rlvl`} label="Rest level / speed" value={p.restLevel} onChange={set("restLevel")} />
          {show.incline && <Field id={`${idPrefix}-inc`} label="Incline (%)" value={p.inclinePct} onChange={set("inclinePct")} />}
        </div>
      )}

      <div>
        <label htmlFor={`${idPrefix}-notes`} className="block text-[11px] text-muted">
          Notes
        </label>
        <input
          id={`${idPrefix}-notes`}
          value={p.notes}
          onChange={(e) => set("notes")(e.target.value)}
          placeholder="e.g. nose breathing, conversational pace"
          maxLength={500}
          className="input w-full py-1.5 text-sm"
          disabled={isPending}
        />
      </div>

      {error && <p className="text-xs text-error">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={isPending} className="btn-primary text-sm py-1.5">
          {isPending ? "…" : submitLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={isPending} className="btn-secondary text-sm py-1.5">
          Cancel
        </button>
      </div>
    </form>
  );
}

// ─── Session editor list ──────────────────────────────────────────────────────

function EntrySummary({ entry }: { entry: CardioEntryRow }) {
  const target = formatCardioTarget(entry);
  const settings = isIntervalEntry(entry) ? null : formatCardioSettings(entry);
  const result = entry.completedAt ? formatCardioResult(entry) : null;
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium text-[var(--text)] break-words">
          <span aria-hidden="true">{cardioIcon(entry.activity)}</span> {entry.activity}
        </span>
        {target && (
          <span className="whitespace-nowrap rounded-full border border-[#cfdcae] bg-[#eef3df] px-2 py-px text-[11px] font-semibold text-[#4d601b] dark:border-[#4d601b] dark:bg-[#2b3314] dark:text-[#c5d68f]">
            {target}
          </span>
        )}
        {entry.completedAt && (
          <span className="whitespace-nowrap rounded-full bg-green-500/10 px-2 py-px text-[11px] font-medium text-green-600 dark:text-green-400">
            ✓ Done
          </span>
        )}
      </div>
      {isIntervalEntry(entry) && (entry.workLevel != null || entry.restLevel != null) && (
        <p className="text-xs text-muted">
          Work level {entry.workLevel ?? "–"} · Rest level {entry.restLevel ?? "–"}
        </p>
      )}
      {settings && !result && <p className="text-xs text-muted">{settings}</p>}
      {result && <p className="text-xs text-[var(--text)]">{result}</p>}
      {entry.notes && <p className="text-xs text-muted break-words">{entry.notes}</p>}
    </div>
  );
}

/** Cardio workout content in the session editor: plan, edit, remove activities. */
export function CardioEditor({ sessionId, entries }: { sessionId: string; entries: CardioEntryRow[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const sorted = [...entries].sort((a, b) => a.orderIndex - b.orderIndex);

  async function afterOk(result: Result, done: () => void): Promise<Result> {
    if (result.ok) {
      done();
      router.refresh();
    }
    return result;
  }

  return (
    <div className="space-y-3">
      {sorted.length === 0 && !adding && (
        <p className="text-sm text-muted">No cardio planned yet.</p>
      )}
      {sorted.map((entry) =>
        editingId === entry.id ? (
          <CardioPlanForm
            key={entry.id}
            idPrefix={`cardio-edit-${entry.id}`}
            initial={entry}
            submitLabel="Save"
            onSubmit={async (input) => afterOk(await updateCardioEntry(entry.id, input), () => setEditingId(null))}
            onCancel={() => setEditingId(null)}
          />
        ) : (
          <div key={entry.id} className="flex items-start justify-between gap-2 rounded border border-border bg-background p-3">
            <EntrySummary entry={entry} />
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                onClick={() => setEditingId(entry.id)}
                className="rounded p-1 text-muted hover:text-[var(--text)]"
                aria-label={`Edit ${entry.activity}`}
              >
                ✎
              </button>
              <button
                type="button"
                onClick={() =>
                  startTransition(async () => {
                    await deleteCardioEntry(entry.id);
                    router.refresh();
                  })
                }
                className="rounded p-1 text-error/50 hover:text-error"
                aria-label={`Remove ${entry.activity}`}
              >
                ✕
              </button>
            </div>
          </div>
        )
      )}
      {adding ? (
        <CardioPlanForm
          idPrefix={`cardio-add-${sessionId}`}
          submitLabel="Add"
          onSubmit={async (input) => afterOk(await addCardioEntry(sessionId, input), () => setAdding(false))}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="btn-secondary text-sm py-1.5 px-3">
          ＋ Add cardio
        </button>
      )}
    </div>
  );
}

/** Read-only lines for calendars and summaries. */
export function CardioReadOnlyList({ entries }: { entries: CardioEntryRow[] }) {
  if (entries.length === 0) return <p className="text-sm text-muted">No cardio planned.</p>;
  return (
    <ul className="space-y-2">
      {[...entries]
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((e) => (
          <li key={e.id}>
            <EntrySummary entry={e} />
          </li>
        ))}
    </ul>
  );
}

// ─── Workout mode card ────────────────────────────────────────────────────────

export function CardioLiveCard({
  entry,
  sessionId,
  onChanged,
}: {
  entry: CardioEntryRow;
  sessionId: string;
  onChanged: () => void;
}) {
  const [last, setLast] = useState<LastCardio | undefined>(undefined);
  const [minutes, setMinutes] = useState("");
  const [distance, setDistance] = useState("");
  const [rpe, setRpe] = useState("");
  const [notes, setNotes] = useState("");
  const [incline, setIncline] = useState(str(entry.inclinePct));
  const [speed, setSpeed] = useState(str(entry.speedMph));
  const [level, setLevel] = useState(str(entry.level));
  const [workLevel, setWorkLevel] = useState(str(entry.workLevel));
  const [restLevel, setRestLevel] = useState(str(entry.restLevel));
  const [roundsDone, setRoundsDone] = useState(entry.roundsDone);
  const [done, setDone] = useState(entry.completedAt != null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    getLastCardio(sessionId, entry.activity).then((r) => {
      if (!cancelled) setLast(r);
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId, entry.activity]);

  useEffect(() => {
    setDone(entry.completedAt != null);
    setRoundsDone(entry.roundsDone);
  }, [entry.completedAt, entry.roundsDone]);

  const intervals = isIntervalEntry(entry);
  const show = settingFields(entry.activity);
  const target = formatCardioTarget(entry);
  const id = `cardio-${entry.id}`;

  function run(action: () => Promise<Result>, rollback?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.error);
        rollback?.();
        return;
      }
      onChanged();
    });
  }

  /** Machine settings save as soon as you leave the box. */
  function saveSetting(field: "inclinePct" | "speedMph" | "level" | "workLevel" | "restLevel", value: string, original: number | null) {
    if (value === str(original)) return;
    run(() => updateCardioEntry(entry.id, { [field]: value }));
  }

  function tapRound(i: number) {
    const next = roundsDone === i + 1 ? i : i + 1;
    const prev = roundsDone;
    setRoundsDone(next);
    run(() => setCardioRoundsDone(entry.id, next), () => setRoundsDone(prev));
  }

  function toggleDone() {
    const next = !done;
    setDone(next);
    run(
      () =>
        setCardioEntryDone(
          entry.id,
          next,
          next
            ? {
                ...(minutes.trim() ? { minutes } : {}),
                ...(distance.trim() ? { distanceMi: distance } : {}),
                ...(rpe.trim() ? { rpe } : {}),
                // The plan's note stays; what was typed is added after it.
                ...(notes.trim() ? { notes: entry.notes ? `${entry.notes} — ${notes.trim()}` : notes } : {}),
              }
            : {}
        ),
      () => setDone(!next)
    );
  }

  const minutesHint =
    entry.targetMinutes != null
      ? String(entry.targetMinutes)
      : intervals && entry.rounds
        ? String(Math.round((entry.rounds * ((entry.workSeconds ?? 0) + (entry.restSeconds ?? 0))) / 6) / 10)
        : "";

  return (
    <div className={`rounded-lg border p-4 ${done ? "border-green-500/40 bg-green-500/5" : "border-border bg-surface"}`}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <h3 className={`font-semibold ${done ? "text-green-600 dark:text-green-400" : "text-[var(--text)]"}`}>
          <span aria-hidden="true">{cardioIcon(entry.activity)}</span> {entry.activity}
          {done && <span className="ml-2 text-sm">✓</span>}
        </h3>
        {target && (
          <span className="shrink-0 whitespace-nowrap rounded-full border border-[#cfdcae] bg-[#eef3df] px-2 py-0.5 text-[11px] font-semibold text-[#4d601b] dark:border-[#4d601b] dark:bg-[#2b3314] dark:text-[#c5d68f]">
            {intervals ? target : `Target ${target}`}
          </span>
        )}
      </div>

      {last !== undefined && (
        <p className="mb-2 rounded border border-border bg-background px-2 py-1.5 text-xs text-muted">
          {last
            ? `Last time: ${formatCardioResult(last.entry) ?? "done"} · ${shortDate(last.performedAt)}`
            : `First time logging ${entry.activity}`}
        </p>
      )}
      {entry.notes && !done && <p className="mb-2 text-xs text-muted">{entry.notes}</p>}

      {done ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex-1 text-sm text-green-700 dark:text-green-400">
            {formatCardioResult({ ...entry, roundsDone }) ?? "Done"}
          </p>
          <button type="button" onClick={toggleDone} disabled={isPending} className="btn-secondary text-xs py-1 px-2">
            Undo
          </button>
        </div>
      ) : (
        <>
          {intervals && entry.rounds && (
            <div className="mb-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rounds">
                {Array.from({ length: entry.rounds }, (_, i) => {
                  const on = i < roundsDone;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => tapRound(i)}
                      aria-pressed={on}
                      aria-label={`Round ${i + 1}${on ? " done" : ""}`}
                      className={`flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold ${
                        on ? "border-green-500 bg-green-500 text-white" : "border-dashed border-muted text-muted"
                      }`}
                    >
                      {on ? "✓" : i + 1}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-muted">
                Tap a round when it&apos;s done. {formatIntervals(entry)}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field id={`${id}-wl`} label="Work level / speed" value={workLevel} onChange={setWorkLevel} onBlur={() => saveSetting("workLevel", workLevel, entry.workLevel)} />
                <Field id={`${id}-rl`} label="Rest level / speed" value={restLevel} onChange={setRestLevel} onBlur={() => saveSetting("restLevel", restLevel, entry.restLevel)} />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field id={`${id}-min`} label="Time (min)" value={minutes} onChange={setMinutes} placeholder={minutesHint} />
            <Field id={`${id}-dist`} label="Distance (mi)" value={distance} onChange={setDistance} placeholder={str(entry.targetDistanceMi)} />
            {!intervals && show.incline && (
              <Field id={`${id}-inc`} label="Incline (%)" value={incline} onChange={setIncline} onBlur={() => saveSetting("inclinePct", incline, entry.inclinePct)} />
            )}
            {!intervals && show.speed && (
              <Field id={`${id}-spd`} label="Speed (mph)" value={speed} onChange={setSpeed} onBlur={() => saveSetting("speedMph", speed, entry.speedMph)} />
            )}
            {!intervals && show.level && (
              <Field id={`${id}-lvl`} label="Level / resistance" value={level} onChange={setLevel} onBlur={() => saveSetting("level", level, entry.level)} />
            )}
            <Field id={`${id}-rpe`} label="Effort (RPE 1–10)" value={rpe} onChange={setRpe} placeholder="1–10" />
            <div className="col-span-2 min-w-0">
              <label htmlFor={`${id}-notes`} className="block text-[11px] text-muted">
                Notes
              </label>
              <input
                id={`${id}-notes`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="optional"
                maxLength={500}
                className="input w-full px-2 py-1.5 text-sm placeholder:italic placeholder:opacity-50"
              />
            </div>
          </div>
          <div className="mt-3">
            <button
              type="button"
              onClick={toggleDone}
              disabled={isPending}
              className="rounded bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
            >
              ✓ Done
            </button>
            <span className="ml-2 text-[11px] text-muted">Blank boxes log the target.</span>
          </div>
        </>
      )}
      {error && <p className="mt-2 text-xs text-error">{error}</p>}
    </div>
  );
}
