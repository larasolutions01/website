"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Search field that rests as a round icon button and expands into a full input when focused
 * (click, Tab, or the "/" shortcut). It stays open while it holds text; Escape clears and closes it.
 */
export function ExpandingSearch({
  id,
  value,
  onChange,
  label,
  placeholder,
  className,
  collapsedSize = 44,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  collapsedSize?: number;
}) {
  const reduce = useReducedMotion();
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const open = focused || value !== "";

  // "/" focuses the search unless the visitor is already typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={cn("flex justify-end", className)}>
      <motion.div
        initial={false}
        animate={{ width: open ? "100%" : collapsedSize }}
        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 34 }}
        className={cn("relative overflow-hidden rounded-full border bg-card transition-colors", open ? "border-accent" : "border-line-strong hover:border-accent")}
        style={{ height: collapsedSize }}
      >
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <Search aria-hidden className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 text-muted" style={{ left: collapsedSize / 2 }} />
        <input
          ref={input}
          id={id}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onChange("");
              input.current?.blur();
            }
          }}
          placeholder={open ? placeholder : ""}
          aria-keyshortcuts="/"
          className={cn(
            "h-full w-full bg-transparent pr-10 text-sm text-fg placeholder:text-muted/70 focus:outline-none [&::-webkit-search-cancel-button]:hidden",
            open ? "cursor-text" : "cursor-pointer",
          )}
          style={{ paddingLeft: collapsedSize - 4 }}
        />
        <AnimatePresence>
          {value && (
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              onClick={() => {
                onChange("");
                input.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -mt-3 rounded-full p-1 text-muted hover:text-fg"
            >
              <X aria-hidden className="size-4" />
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
