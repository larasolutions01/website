"use client";

import { animate, motion, useMotionValue, type AnimationPlaybackControls } from "motion/react";
import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Destructive-action button: press and hold (pointer, Enter or Space) until the fill completes.
 * Letting go early drains the fill and nothing happens. A click that arrives without a press —
 * e.g. from a screen reader's activate command, which can't hold — asks with a confirm dialog instead.
 */
export function HoldToConfirm({
  onConfirm,
  children,
  confirmMessage,
  duration = 1100,
  disabled,
  className,
  fillClassName = "bg-danger/20",
  doneLabel = "Done",
}: {
  onConfirm: () => void;
  children: ReactNode;
  /** Asked when the button is activated without a hold (assistive tech). */
  confirmMessage: string;
  duration?: number;
  disabled?: boolean;
  className?: string;
  fillClassName?: string;
  doneLabel?: ReactNode;
}) {
  const hintId = useId();
  const progress = useMotionValue(0);
  const anim = useRef<AnimationPlaybackControls | null>(null);
  // Clicks that belong to a press (pointer or key) are ignored; only a click with no press asks to confirm.
  const pressing = useRef(false);
  const releasedAt = useRef(0);
  const [holding, setHolding] = useState(false);
  const [done, setDone] = useState(false);
  const confirmRef = useRef(onConfirm);
  useEffect(() => {
    confirmRef.current = onConfirm;
  }, [onConfirm]);

  useEffect(() => () => anim.current?.stop(), []);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => {
      setDone(false);
      progress.set(0);
    }, 1200);
    return () => window.clearTimeout(t);
  }, [done, progress]);

  const start = () => {
    pressing.current = true;
    if (disabled || done) return;
    setHolding(true);
    anim.current?.stop();
    anim.current = animate(progress, 1, {
      duration: (duration / 1000) * (1 - progress.get()),
      ease: "linear",
      onComplete: () => {
        setHolding(false);
        setDone(true);
        confirmRef.current();
      },
    });
  };

  const release = () => {
    if (pressing.current) releasedAt.current = Date.now();
    pressing.current = false;
    if (!holding) return;
    setHolding(false);
    anim.current?.stop();
    anim.current = animate(progress, 0, { duration: 0.25, ease: [0.16, 1, 0.3, 1] });
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-describedby={hintId}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          if (!e.repeat) start();
        }
      }}
      onKeyUp={(e) => (e.key === " " || e.key === "Enter") && release()}
      onBlur={release}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (pressing.current || Date.now() - releasedAt.current < 600 || done) return;
        if (window.confirm(confirmMessage)) confirmRef.current();
      }}
      className={cn("relative isolate select-none overflow-hidden [-webkit-touch-callout:none] [touch-action:manipulation]", className)}
    >
      <motion.span aria-hidden className={cn("absolute inset-0 -z-10 origin-left", fillClassName)} style={{ scaleX: progress }} />
      {done ? (
        <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} className="inline-flex items-center gap-1.5">
          <Check aria-hidden className="size-4" /> {doneLabel}
        </motion.span>
      ) : (
        children
      )}
      <span id={hintId} className="sr-only">
        Press and hold to confirm.
      </span>
      <span aria-live="polite" className="sr-only">
        {holding ? "Keep holding…" : ""}
      </span>
    </button>
  );
}
