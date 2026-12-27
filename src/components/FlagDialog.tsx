"use client";

import { useEffect, useRef, useState } from "react";
import { BUTTON_DANGER, BUTTON_PLAIN, DIALOG_PANEL, DIALOG_TITLE, FIELD, LABEL } from "./ui";

/**
 * Asks what is wrong before raising a flag.
 *
 * A bare flag only says "look at this", which leaves whoever looks to work out
 * why from the card alone -- and the person who raised it is often the only
 * one who knows. One sentence captured here is what makes the flag worth
 * having on the sub-teams page, where the leads actually read them.
 *
 * The reason is optional: refusing to raise a flag until someone writes prose
 * would just mean fewer flags, which is worse than a flag without a note.
 */
export function FlagDialog({
  taskKey,
  taskTitle,
  onCancel,
  onConfirm,
}: {
  taskKey: string;
  taskTitle: string;
  onCancel: () => void;
  onConfirm: (reason: string | null) => void;
}) {
  const [reason, setReason] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="flag-heading"
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
    >
      <button
        type="button"
        aria-label="Cancel"
        onClick={onCancel}
        className="absolute inset-0 bg-black/55"
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm(reason.trim() || null);
        }}
        className={`max-w-md space-y-5 p-5 ${DIALOG_PANEL}`}
      >
        <div className="space-y-1">
          <h2 id="flag-heading" className={DIALOG_TITLE}>
            Flag this task
          </h2>
          <p className="truncate text-sm text-ink-2">
            <span className="tabular-nums" translate="no">
              {taskKey}
            </span>{" "}
            {taskTitle}
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="flag-reason"
            className={LABEL}
          >
            What needs attention?
          </label>
          <textarea
            ref={inputRef}
            id="flag-reason"
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            placeholder="e.g. Waiting on the supplier to confirm the lead time"
            className={`${FIELD} resize-y`}
          />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className={BUTTON_PLAIN}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={BUTTON_DANGER}
          >
            Flag task
          </button>
        </div>
      </form>
    </div>
  );
}
