"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { addGym } from "@/app/actions/gyms";

export type GymOption = { id: string; name: string; lastUsedAt: Date | string | null };

/** What the client page knows about the personal tools for this client. */
export type PersonalView = {
  /** The signed-in user is the client themselves: they get the gym controls. */
  isOwner: boolean;
  /** Most recently used first. */
  gyms: GymOption[];
};

function lastUsedLabel(d: Date | string | null): string {
  if (!d) return "not used yet";
  return `last used ${new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

/** "📍 Pittsburgh" chip. A button when `onClick` is given. */
export function GymTag({ name, onClick }: { name: string; onClick?: () => void }) {
  const cls =
    "inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#cfdcae] bg-[#eef3df] px-2 py-0.5 text-xs font-semibold text-[#4d601b] dark:border-[#4d601b] dark:bg-[#2b3314] dark:text-[#c5d68f]";
  if (!onClick) {
    return (
      <span className={cls} title="Gym">
        <span aria-hidden="true">📍</span>
        {name}
      </span>
    );
  }
  return (
    <button type="button" onClick={onClick} className={`${cls} hover:opacity-80`} aria-label={`Gym: ${name}. Change gym`}>
      <span aria-hidden="true">📍</span>
      {name} <span aria-hidden="true">▾</span>
    </button>
  );
}

/**
 * Bottom sheet: "Where are you lifting today?" Pre-selects `currentGymId`, else
 * the most recently used gym. A gym can be added right here.
 */
export function GymSheet({
  clientId,
  gyms,
  currentGymId,
  confirmLabel,
  pending = false,
  onConfirm,
  onClose,
}: {
  clientId: string;
  gyms: GymOption[];
  currentGymId?: string | null;
  /** Button text for the chosen gym, e.g. (name) => `Start at ${name}`. */
  confirmLabel: (gymName: string | null) => string;
  pending?: boolean;
  onConfirm: (gymId: string | null, gymName: string | null) => void;
  onClose: () => void;
}) {
  const [list, setList] = useState(gyms);
  const [selected, setSelected] = useState<string | null>(currentGymId ?? gyms[0]?.id ?? null);
  const [adding, setAdding] = useState(gyms.length === 0);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isAdding, startAdd] = useTransition();

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function submitNew(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const name = newName.trim();
    if (!name) return;
    startAdd(async () => {
      const result = await addGym(clientId, name);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setList((prev) => (prev.some((g) => g.id === result.gym.id) ? prev : [...prev, { ...result.gym, lastUsedAt: null }]));
      setSelected(result.gym.id);
      setNewName("");
      setAdding(false);
    });
  }

  const selectedName = list.find((g) => g.id === selected)?.name ?? null;

  return createPortal(
    <div
      className="fixed inset-0 z-[2200] flex items-end justify-center bg-black/50 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gym-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-xl bg-surface p-4 shadow-lg sm:rounded-xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="gym-sheet-title" className="text-base font-semibold text-[var(--text)]">
          Where are you lifting today?
        </h2>
        <p className="mb-3 text-xs text-muted">Machine weights and setup notes are saved per gym.</p>

        <div className="space-y-1.5" role="radiogroup" aria-label="Gym">
          {list.map((g) => {
            const on = g.id === selected;
            return (
              <button
                key={g.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setSelected(g.id)}
                className={`flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left ${
                  on ? "border-primary bg-primary/5" : "border-border bg-surface"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-4 w-4 shrink-0 rounded-full ${on ? "border-[5px] border-primary" : "border-2 border-muted"}`}
                />
                <span className="min-w-0">
                  <span className="block font-semibold text-[var(--text)] break-words">{g.name}</span>
                  <span className="block text-xs text-muted">{lastUsedLabel(g.lastUsedAt)}</span>
                </span>
              </button>
            );
          })}

          {adding ? (
            <form onSubmit={submitNew} className="flex gap-2 pt-1">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Gym name, e.g. Pittsburgh"
                aria-label="New gym name"
                maxLength={40}
                autoFocus
                disabled={isAdding}
                className="input min-w-0 flex-1 px-2 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={isAdding || !newName.trim()}
                className="rounded bg-primary px-3 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
              >
                {isAdding ? "…" : "Add"}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex w-full items-center rounded-md border border-dashed border-border px-3 py-2.5 text-sm text-muted hover:text-[var(--text)]"
            >
              ＋ Add a gym
            </button>
          )}
          {error && <p className="text-xs text-error">{error}</p>}
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onConfirm(selected, selectedName)}
            disabled={pending}
            className="btn-primary w-full justify-center py-2.5 text-sm font-semibold"
          >
            {pending ? "…" : confirmLabel(selectedName)}
          </button>
          <button type="button" onClick={onClose} disabled={pending} className="btn-secondary w-full justify-center py-2 text-sm">
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
