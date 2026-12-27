"use client";

import { useEffect, useRef } from "react";
import { BUTTON_DANGER, BUTTON_PLAIN, DIALOG_PANEL, DIALOG_TITLE } from "./ui";

/**
 * Asks before something that cannot be undone.
 *
 * Focus starts on Cancel, so a stray Enter -- or a second tap landing where
 * the button that opened this used to be -- backs out rather than goes ahead.
 *
 * Escape is caught on the way down and stopped there, so it closes only this
 * dialog and not the drawer or page underneath, which listen for it too.
 */
export function ConfirmDialog({
  title,
  subtitle,
  children,
  confirmLabel,
  busyLabel,
  busy = false,
  error,
  onCancel,
  onConfirm,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  confirmLabel: string;
  busyLabel: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      if (!busy) onCancel();
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onCancel, busy]);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-heading"
      aria-describedby="confirm-body"
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
    >
      {/* A click outside cancels too. Hidden from assistive tech: Escape and
          the Cancel button already do this, and one Cancel is enough. */}
      <div
        aria-hidden
        onClick={busy ? undefined : onCancel}
        className="absolute inset-0 bg-black/55"
      />
      <div className={`max-w-md space-y-4 p-5 ${DIALOG_PANEL}`}>
        <div className="space-y-1">
          <h2 id="confirm-heading" className={DIALOG_TITLE}>
            {title}
          </h2>
          {subtitle ? <p className="truncate text-sm text-ink-2">{subtitle}</p> : null}
        </div>

        <div id="confirm-body" className="space-y-2 text-sm text-ink-2 text-pretty">
          {children}
        </div>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={BUTTON_PLAIN}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={BUTTON_DANGER}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
