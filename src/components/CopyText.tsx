"use client";

import { useEffect, useRef, useState } from "react";
import { BUTTON_OUTLINE, BUTTON_PRIMARY } from "./ui";

/** A button that copies some text, and says whether it worked. If the browser
 *  refuses, the text is on the page to select by hand. Given a colour, it is
 *  the thing to press. */
export function CopyText({ text, label, colour }: { text: string; label: string; colour?: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    let result = "Copied";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      result = "Couldn't copy: select it instead";
    }
    setSaid(result);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(null), 3000);
  }

  return (
    <button
      type="button"
      onClick={copy}
      style={colour ? { backgroundColor: colour, color: "#14110f" } : undefined}
      className={colour ? `${BUTTON_PRIMARY} hover:brightness-110` : BUTTON_OUTLINE}
    >
      <span aria-live="polite">{said ?? label}</span>
    </button>
  );
}
