"use client";

import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useId, useState, type ComponentType, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type PillOption<T extends string> = { value: T; label: ReactNode; icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }> };

/**
 * Single-choice pill buttons with a "tap pill guide": a soft ghost pill follows the pointer across
 * the options, and the active pill slides (with a little squeeze on tap) to whichever option is chosen.
 * Each option is a toggle button (`aria-pressed`), like a segmented control.
 */
export function PillGroup<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  itemClassName,
  activePillClassName,
  activeTextClassName = "text-fg",
  inactiveTextClassName = "text-body hover:text-fg",
  guideClassName = "bg-[rgb(127_140_160/0.12)]",
}: {
  options: readonly PillOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** Accessible name of the group. */
  label: string;
  className?: string;
  itemClassName?: string;
  activePillClassName: string;
  activeTextClassName?: string;
  inactiveTextClassName?: string;
  guideClassName?: string;
}) {
  const reduce = useReducedMotion();
  const id = useId();
  const [hovered, setHovered] = useState<T | null>(null);
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 420, damping: 34, mass: 0.8 };

  return (
    <LayoutGroup id={id}>
      <div role="group" aria-label={label} className={className} onPointerLeave={() => setHovered(null)}>
        {options.map((o) => {
          const active = o.value === value;
          const Icon = o.icon;
          return (
            <motion.button
              key={o.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(o.value)}
              onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(o.value)}
              onFocus={() => setHovered(null)}
              whileTap={reduce ? undefined : { scale: 0.94 }}
              className={cn("relative isolate shrink-0 whitespace-nowrap rounded-full transition-colors duration-200", active ? activeTextClassName : inactiveTextClassName, itemClassName)}
            >
              {hovered === o.value && !active && (
                <motion.span layoutId="guide" aria-hidden className={cn("absolute inset-0 -z-10 rounded-full", guideClassName)} transition={spring} initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
              )}
              {active && <motion.span layoutId="active" aria-hidden className={cn("absolute inset-0 -z-10 rounded-full", activePillClassName)} transition={spring} />}
              <span className="relative inline-flex items-center gap-1.5">
                {Icon && <Icon aria-hidden className="size-3.5" />}
                {o.label}
              </span>
            </motion.button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
