"use client";

import { motion, useReducedMotion } from "motion/react";
import { useState, type ReactNode } from "react";
import { switchThumb } from "@/lib/ui-effects";
import { cn } from "@/lib/utils";

const GEO = { track: 36, thumb: 16, pad: 2, stretch: 5 } as const;

/**
 * Toggle switch with a squash: the thumb widens while pressed, then springs across and settles.
 * Renders a `role="switch"` button; wrap it in a <label> (or pass `label`) so its text toggles it too.
 */
export function Switch({
  id,
  checked,
  onChange,
  disabled,
  label,
  className,
  "aria-describedby": describedBy,
}: {
  id?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  /** Visible label rendered after the switch (clicking it toggles too). */
  label?: ReactNode;
  className?: string;
  "aria-describedby"?: string;
}) {
  const reduce = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const thumb = switchThumb({ checked, pressed: pressed && !reduce, ...GEO });

  const button = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => {
        setPressed(false);
        onChange(!checked);
      }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onKeyDown={(e) => (e.key === " " || e.key === "Enter") && !e.repeat && setPressed(true)}
      onKeyUp={() => setPressed(false)}
      onBlur={() => setPressed(false)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-electric" : "bg-[rgb(8_20_39/0.18)]",
        !label && className,
      )}
    >
      <motion.span
        aria-hidden
        className="block h-4 rounded-full bg-white shadow-[0_1px_3px_rgb(8_20_39/0.35)]"
        initial={false}
        animate={{ width: thumb.width, x: thumb.x, scaleY: pressed && !reduce ? 0.86 : 1 }}
        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 30, mass: 0.7 }}
      />
    </button>
  );

  if (!label) return button;
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2.5", disabled && "cursor-not-allowed opacity-60", className)}>
      {button}
      <span>{label}</span>
    </label>
  );
}
