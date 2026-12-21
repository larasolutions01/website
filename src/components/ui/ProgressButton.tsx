"use client";

import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, type AnimationPlaybackControls } from "motion/react";
import { Check } from "lucide-react";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { pendingProgress } from "@/lib/ui-effects";
import { cn } from "@/lib/utils";

export type ProgressState = "idle" | "loading" | "success" | "error";

/**
 * Button that turns into its own progress bar: while `state` is "loading" a fill sweeps across it
 * (easing toward 90%, since requests report no real progress), on "success" it completes and shows a
 * tick, then calls `onSuccessShown`; on "error" the fill drains and the button gives a short shake.
 */
export function ProgressButton({
  state,
  children,
  loadingLabel,
  successLabel = "Done",
  onSuccessShown,
  className,
  fillClassName = "bg-white/25",
  ...rest
}: {
  state: ProgressState;
  children: ReactNode;
  loadingLabel: ReactNode;
  successLabel?: ReactNode;
  /** Called once the success animation has played (immediately under reduced motion). */
  onSuccessShown?: () => void;
  fillClassName?: string;
} & Omit<ComponentProps<"button">, "children">) {
  const reduce = useReducedMotion();
  const progress = useMotionValue(0);
  const shake = useMotionValue(0);
  const anim = useRef<AnimationPlaybackControls | null>(null);
  const shownRef = useRef(onSuccessShown);
  useEffect(() => {
    shownRef.current = onSuccessShown;
  }, [onSuccessShown]);

  useEffect(() => {
    anim.current?.stop();
    if (state === "loading") {
      progress.set(0);
      const started = performance.now();
      let frame = 0;
      const tick = () => {
        progress.set(pendingProgress(performance.now() - started));
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frame);
    }
    if (state === "success") {
      if (reduce) {
        progress.set(1);
        shownRef.current?.();
        return;
      }
      let timer = 0;
      anim.current = animate(progress, 1, {
        duration: 0.35,
        ease: [0.16, 1, 0.3, 1],
        onComplete: () => {
          timer = window.setTimeout(() => shownRef.current?.(), 650);
        },
      });
      return () => window.clearTimeout(timer);
    }
    if (state === "error") {
      anim.current = animate(progress, 0, { duration: reduce ? 0 : 0.3 });
      if (!reduce) animate(shake, [0, -6, 6, -4, 4, 0], { duration: 0.4 });
      return;
    }
    anim.current = animate(progress, 0, { duration: reduce ? 0 : 0.3 });
  }, [state, reduce, progress, shake]);

  const busy = state === "loading" || state === "success";

  return (
    <motion.button
      {...(rest as ComponentProps<typeof motion.button>)}
      aria-busy={state === "loading" || undefined}
      aria-disabled={busy || undefined}
      disabled={rest.disabled}
      onClick={busy ? (e) => e.preventDefault() : rest.onClick}
      style={{ x: shake }}
      className={cn("relative isolate overflow-hidden", busy && "cursor-progress", className)}
    >
      <motion.span aria-hidden className={cn("absolute inset-0 -z-10 origin-left", fillClassName)} style={{ scaleX: progress }} />
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={state === "loading" ? "loading" : state === "success" ? "success" : "idle"}
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? undefined : { opacity: 0, y: -10 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="inline-flex items-center justify-center gap-2"
        >
          {state === "loading" ? (
            loadingLabel
          ) : state === "success" ? (
            <>
              <Check aria-hidden className="size-4" /> {successLabel}
            </>
          ) : (
            children
          )}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}
