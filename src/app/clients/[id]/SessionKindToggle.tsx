"use client";

export type NewSessionKind = "WEIGHTS" | "CARDIO";

/** Weights | Cardio choice when creating a workout. A workout is one or the other. */
export function SessionKindToggle({
  value,
  onChange,
  disabled,
}: {
  value: NewSessionKind;
  onChange: (kind: NewSessionKind) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex overflow-hidden rounded-md border border-border text-sm font-semibold" role="radiogroup" aria-label="Workout type">
      {(
        [
          ["WEIGHTS", "🏋️ Weights"],
          ["CARDIO", "🏃 Cardio"],
        ] as const
      ).map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          role="radio"
          aria-checked={value === kind}
          disabled={disabled}
          onClick={() => onChange(kind)}
          className={`flex-1 py-2 ${value === kind ? "bg-primary text-white" : "bg-surface text-[var(--text)]"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
