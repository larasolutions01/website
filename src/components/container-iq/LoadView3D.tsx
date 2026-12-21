"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Minus, Play, Plus } from "lucide-react";
import type { PlanResult } from "@/lib/container-iq/plan";
import type { Placement, Stack } from "@/lib/container-iq/packing";
import { addLights, buildContainerScene, buildWeightOverlay, cameraFor, stackOutline, type CameraView, type ContainerScene } from "@/lib/container-iq/scene3d";
import { cn } from "@/lib/utils";
import type { LayerView } from "./LoadDiagram";
import { cargoStyle, fmt } from "./viz";

interface Props {
  result: PlanResult;
  /** "all", or show units up to this layer (cut-away). */
  layer: LayerView;
  hidden: Set<number>;
  selected: number | null;
  onSelect: (stackId: number | null) => void;
  showWeight: boolean;
  /** Bump to reset the camera. */
  resetKey: number;
  /** Called once if this browser can't draw WebGL. */
  onUnavailable: () => void;
}

const FOV = 35;
const VIEWS: { id: CameraView; label: string }[] = [
  { id: "iso", label: "3D" },
  { id: "top", label: "Top" },
  { id: "side", label: "Side" },
  { id: "doors", label: "Doors" },
];

interface Engine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  built: ContainerScene | null;
  size: { w: number; h: number };
  raf: number;
  framed: string;
  /** Last named view, and whether the user has moved the camera since. */
  view: CameraView;
  userMoved: boolean;
  flight: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; start: number; dur: number } | null;
  anim: { start: number; dur: number; total: number } | null;
  hoverInstance: number;
  hoverColor: THREE.Color;
  request: () => void;
  fly: (view: CameraView, instant?: boolean) => void;
  dolly: (factor: number) => void;
  orbit: (dAz: number, dPol: number) => void;
  replay: () => void;
  clearHover: () => void;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Interactive 3D view of the loading plan. Every box is a placement record
 * from the planner (exact position and size); nothing is decorative.
 */
export function LoadView3D({ result, layer, hidden, selected, onSelect, showWeight, resetKey, onUnavailable }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLParagraphElement>(null);
  const eng = useRef<Engine | null>(null);
  const [hover, setHover] = useState<{ p: Placement; x: number; y: number } | null>(null);
  const [view, setView] = useState<CameraView>("iso");
  const [hint, setHint] = useState(false);
  const hintTimer = useRef(0);
  // Latest props for the imperative event handlers.
  const live = useRef({ result, selected, onSelect });
  live.current = { result, selected, onSelect };
  const animated = useRef("");

  const stackById = useMemo(() => new Map<number, Stack>(result.pack.stacks.map((s) => [s.id, s])), [result]);

  // ── Engine: renderer, camera, controls, events (once) ─────────────────────
  useEffect(() => {
    const el = host.current;
    const box = wrap.current;
    if (!el || !box) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      onUnavailable();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.className = "block size-full outline-none";
    el.appendChild(canvas);

    const scene = new THREE.Scene();
    addLights(scene);
    const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.05, 300);

    // Wheel: zoom only with Ctrl/⌘ (or trackpad pinch) or once the view is focused, so the page still scrolls past it.
    // Registered before OrbitControls so it runs first and can switch zoom on or off for this event.
    let controls: OrbitControls | null = null;
    const onWheel = (ev: WheelEvent) => {
      if (!controls) return;
      const ok = ev.ctrlKey || ev.metaKey || document.activeElement === box;
      controls.enableZoom = ok;
      if (ok) ev.stopPropagation(); // keep the smooth-scroller from also scrolling the page
      else {
        setHint(true);
        window.clearTimeout(hintTimer.current);
        hintTimer.current = window.setTimeout(() => setHint(false), 1600);
      }
    };
    const onDownZoom = () => controls && (controls.enableZoom = true); // pinch on touch screens
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("pointerdown", onDownZoom);

    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 1;
    controls.maxDistance = 60;
    canvas.style.touchAction = "pan-y"; // one-finger vertical swipes still scroll the page
    const ctl = controls;

    const e: Engine = {
      renderer,
      scene,
      camera,
      controls: ctl,
      built: null,
      size: { w: 0, h: 0 },
      raf: 0,
      framed: "",
      view: "iso",
      userMoved: false,
      flight: null,
      anim: null,
      hoverInstance: -1,
      hoverColor: new THREE.Color(),
      clearHover: () => {},
      request: () => {
        if (!e.raf) e.raf = requestAnimationFrame(frame);
      },
      fly: (v, instant = reducedMotion()) => {
        if (!e.built) return;
        const { pos, target, dist } = cameraFor(v, e.built.size, e.size.w / Math.max(1, e.size.h), FOV);
        ctl.maxDistance = Math.max(30, dist * 3);
        e.view = v;
        e.userMoved = false;
        e.clearHover();
        // Flush any leftover damping so it doesn't fight the move.
        ctl.enableDamping = false;
        ctl.update();
        ctl.enableDamping = true;
        if (instant) {
          camera.position.copy(pos);
          ctl.target.copy(target);
          e.flight = null;
          ctl.update();
        } else {
          e.flight = { p0: camera.position.clone(), p1: pos, t0: ctl.target.clone(), t1: target, start: performance.now(), dur: 650 };
        }
        e.request();
      },
      dolly: (f) => {
        e.userMoved = true;
        const off = camera.position.clone().sub(ctl.target);
        off.setLength(THREE.MathUtils.clamp(off.length() * f, ctl.minDistance, ctl.maxDistance));
        camera.position.copy(ctl.target).add(off);
        ctl.update();
        e.request();
      },
      orbit: (dAz, dPol) => {
        e.userMoved = true;
        const off = camera.position.clone().sub(ctl.target);
        const sph = new THREE.Spherical().setFromVector3(off);
        sph.theta += dAz;
        sph.phi = THREE.MathUtils.clamp(sph.phi + dPol, 0.05, ctl.maxPolarAngle);
        off.setFromSpherical(sph);
        camera.position.copy(ctl.target).add(off);
        ctl.update();
        e.request();
      },
      replay: () => {
        const cargo = e.built?.cargo;
        if (!cargo) return;
        const total = e.built!.instanceToPlacement.length;
        if (reducedMotion()) {
          cargo.count = total;
          e.anim = null;
        } else {
          e.anim = { start: performance.now(), dur: THREE.MathUtils.clamp(total * 32, 900, 3400), total };
          cargo.count = 0;
        }
        e.request();
      },
    };

    const frame = () => {
      e.raf = 0;
      const now = performance.now();
      let more = false;
      if (e.flight) {
        const t = Math.min(1, (now - e.flight.start) / e.flight.dur);
        const k = 1 - Math.pow(1 - t, 3);
        camera.position.lerpVectors(e.flight.p0, e.flight.p1, k);
        ctl.target.lerpVectors(e.flight.t0, e.flight.t1, k);
        if (t >= 1) e.flight = null;
        else more = true;
      }
      const cargo = e.built?.cargo;
      if (e.anim && cargo) {
        const t = Math.min(1, (now - e.anim.start) / e.anim.dur);
        const n = Math.max(1, Math.ceil(e.anim.total * t));
        cargo.count = n;
        if (progress.current) {
          progress.current.textContent = `Loading order: ${fmt.int(n)} of ${fmt.int(e.anim.total)}`;
          progress.current.style.opacity = t >= 1 ? "0" : "1";
        }
        if (t >= 1) e.anim = null;
        else more = true;
      }
      if (ctl.update()) more = true;
      renderer.render(scene, camera);
      if (more) e.request();
    };
    ctl.addEventListener("change", e.request);
    const onStart = () => (e.userMoved = true);
    ctl.addEventListener("start", onStart);

    // Size
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      e.size = { w, h };
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      // Keep the whole container in frame until the user takes over the camera.
      if (!e.userMoved && !e.flight && e.built) e.fly(e.view, true);
      e.request();
    });
    ro.observe(el);

    // Hover + click picking
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const pick = (cx: number, cy: number) => {
      const cargo = e.built?.cargo;
      if (!cargo) return null;
      const r = canvas.getBoundingClientRect();
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(cargo, false)[0];
      if (!hit || hit.instanceId === undefined) return null;
      const idx = e.built!.instanceToPlacement[hit.instanceId];
      const p = idx === undefined ? undefined : live.current.result.pack.placements[idx];
      return p ? { p, instance: hit.instanceId } : null;
    };
    const highlight = (instance: number) => {
      const cargo = e.built?.cargo;
      if (!cargo || instance === e.hoverInstance) return;
      if (e.hoverInstance >= 0) cargo.setColorAt(e.hoverInstance, e.hoverColor); // restore the previous one
      e.hoverInstance = instance;
      if (instance >= 0) {
        cargo.getColorAt(instance, e.hoverColor);
        cargo.setColorAt(instance, e.hoverColor.clone().lerp(new THREE.Color("#ffffff"), 0.38));
      }
      if (cargo.instanceColor) cargo.instanceColor.needsUpdate = true;
      e.request();
    };
    const tipAt = (cx: number, cy: number, p: Placement | null) => {
      if (!p) return setHover(null);
      const r = box.getBoundingClientRect();
      setHover({ p, x: cx - r.left, y: cy - r.top });
    };
    e.clearHover = () => {
      highlight(-1);
      setHover(null);
    };
    let pending = false;
    let last: PointerEvent | null = null;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerType !== "mouse" || ev.buttons) return;
      last = ev;
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        if (!last) return;
        const hit = pick(last.clientX, last.clientY);
        highlight(hit ? hit.instance : -1);
        canvas.style.cursor = hit ? "pointer" : "grab";
        tipAt(last.clientX, last.clientY, hit?.p ?? null);
      });
    };
    const onLeave = () => {
      last = null;
      highlight(-1);
      setHover(null);
    };
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (ev: PointerEvent) => {
      down = { x: ev.clientX, y: ev.clientY, t: performance.now() };
      if (ev.pointerType === "mouse") canvas.style.cursor = "grabbing";
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerType === "mouse") canvas.style.cursor = "grab";
      if (!down) return;
      const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
      const quick = performance.now() - down.t < 700;
      down = null;
      if (moved > 6 || !quick || ev.button > 0) return;
      const hit = pick(ev.clientX, ev.clientY);
      const { selected: sel, onSelect: select } = live.current;
      if (!hit) {
        select(null);
        if (ev.pointerType !== "mouse") setHover(null);
        return;
      }
      select(sel === hit.p.stackId ? null : hit.p.stackId);
      if (ev.pointerType !== "mouse") tipAt(ev.clientX, ev.clientY, hit.p);
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.style.cursor = "grab";

    eng.current = e;
    return () => {
      eng.current = null;
      cancelAnimationFrame(e.raf);
      ro.disconnect();
      window.clearTimeout(hintTimer.current);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("pointerdown", onDownZoom);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      ctl.removeEventListener("change", e.request);
      ctl.removeEventListener("start", onStart);
      ctl.dispose();
      e.built?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Cargo: rebuild when the plan or the filters change ────────────────────
  useEffect(() => {
    const e = eng.current;
    if (!e) return;
    const built = buildContainerScene(result, { hidden, maxLayer: layer === "all" ? undefined : layer });
    e.scene.add(built.root);
    e.built = built;
    e.hoverInstance = -1;
    setHover(null);
    // Frame the camera on first draw and whenever the container size changes.
    const dims = `${built.size.L}x${built.size.W}x${built.size.H}`;
    if (e.framed !== dims) {
      const first = !e.framed;
      e.framed = dims;
      if (e.size.w === 0) {
        // Not measured yet: wait for the first resize, then frame instantly.
        const wait = () => eng.current === e && (e.size.w ? e.fly("iso", true) : requestAnimationFrame(wait));
        requestAnimationFrame(wait);
      } else e.fly("iso", first);
      setView("iso");
    }
    // Play the loading order once per new plan (not when filters change).
    if (animated.current !== result.generatedAt) {
      animated.current = result.generatedAt;
      e.replay();
    } else {
      e.anim = null;
      if (progress.current) progress.current.style.opacity = "0";
    }
    e.request();
    return () => {
      e.scene.remove(built.root);
      built.dispose();
      if (e.built === built) e.built = null;
    };
  }, [result, hidden, layer]);

  // ── Weight overlay ─────────────────────────────────────────────────────────
  useEffect(() => {
    const e = eng.current;
    if (!e?.built || !showWeight) return;
    const o = buildWeightOverlay(result, e.built);
    e.scene.add(o.group);
    e.request();
    return () => {
      e.scene.remove(o.group);
      o.dispose();
      e.request();
    };
  }, [result, hidden, layer, showWeight]);

  // ── Selected stack outline ─────────────────────────────────────────────────
  useEffect(() => {
    const e = eng.current;
    if (!e?.built || selected === null) return;
    const o = stackOutline(
      result.pack.placements.filter((p) => p.stackId === selected),
      e.built,
    );
    if (!o) return;
    e.scene.add(o.object);
    e.request();
    return () => {
      e.scene.remove(o.object);
      o.dispose();
      e.request();
    };
  }, [result, hidden, layer, selected]);

  // ── Reset camera ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!resetKey) return;
    eng.current?.fly("iso");
    setView("iso");
  }, [resetKey]);

  const go = (v: CameraView) => {
    setView(v);
    eng.current?.fly(v);
  };

  const onKey = (ev: KeyboardEvent) => {
    const e = eng.current;
    if (!e) return;
    const step = ev.shiftKey ? 0.35 : 0.12;
    const map: Record<string, () => void> = {
      ArrowLeft: () => e.orbit(step, 0),
      ArrowRight: () => e.orbit(-step, 0),
      ArrowUp: () => e.orbit(0, -step),
      ArrowDown: () => e.orbit(0, step),
      "+": () => e.dolly(0.85),
      "=": () => e.dolly(0.85),
      "-": () => e.dolly(1.18),
    };
    const fn = map[ev.key];
    if (fn) {
      ev.preventDefault();
      fn();
    }
  };

  const st = hover ? stackById.get(hover.p.stackId) : undefined;
  const shownUnits = result.pack.placements.filter((p) => !hidden.has(p.cargoIndex) && (layer === "all" || p.layer <= layer)).length;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Camera angle" className="inline-flex rounded-lg border border-line-strong bg-white p-0.5">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => go(v.id)}
              className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition-colors", view === v.id ? "bg-ink text-white" : "text-body hover:text-fg")}
            >
              {v.id === "doors" && result.container.kind === "flat_rack" ? "End" : v.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => eng.current?.replay()} className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-white px-2.5 py-1 text-xs font-medium text-body hover:text-fg">
          <Play aria-hidden className="size-3.5" /> Replay loading
        </button>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Zoom">
          <button type="button" onClick={() => eng.current?.dolly(1.2)} className="flex size-8 items-center justify-center rounded-lg border border-line-strong bg-white" aria-label="Zoom out">
            <Minus aria-hidden className="size-4" />
          </button>
          <button type="button" onClick={() => eng.current?.dolly(0.82)} className="flex size-8 items-center justify-center rounded-lg border border-line-strong bg-white" aria-label="Zoom in">
            <Plus aria-hidden className="size-4" />
          </button>
        </div>
      </div>

      <div
        ref={wrap}
        tabIndex={0}
        role="img"
        aria-roledescription="interactive 3D view"
        aria-label={`3D view of the ${fmt.m(result.container.length * 10)} long container showing ${fmt.int(shownUnits)} of ${fmt.int(result.placedUnits)} placed units. Arrow keys rotate, plus and minus zoom. The top view and the stack table give exact positions.`}
        onKeyDown={onKey}
        onMouseLeave={() => setHover(null)}
        className="relative h-[17rem] overflow-hidden rounded-xl border border-line bg-gradient-to-b from-[#f8faff] to-[#e8eef8] outline-none focus-visible:ring-2 focus-visible:ring-electric sm:h-[24rem] lg:h-[28rem]"
      >
        <div ref={host} className="absolute inset-0" />
        <p ref={progress} aria-hidden className="pointer-events-none absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1 text-[11px] font-medium text-body opacity-0 shadow-sm transition-opacity" />
        <p aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-full bg-ink/85 px-4 py-2 text-xs font-medium text-white transition-opacity", hint ? "opacity-100" : "opacity-0")}>
          Hold Ctrl (⌘ on Mac) and scroll to zoom — or click the view first
        </p>
        <p aria-hidden className="pointer-events-none absolute bottom-2 left-3 text-[10px] text-muted">
          Grid squares = 1 m
        </p>
        {result.oog && (
          <p className="pointer-events-none absolute right-3 top-3 max-w-[70%] rounded-lg border border-[#f0a500]/60 bg-white/90 px-2.5 py-1 text-right text-[11px] font-medium text-[#8a5a00] shadow-sm">
            Out of gauge:{" "}
            {[result.oog.overHeight > 0 ? `+${fmt.cm(result.oog.overHeight)} high` : "", result.oog.overhang > 0 ? `${fmt.cm(result.oog.overhang)} overhang each side` : ""].filter(Boolean).join(" · ")}
            <span className="block font-normal text-muted">Dashed amber = standard envelope</span>
          </p>
        )}
        {hover && st && (
          <div role="status" className="pointer-events-none absolute z-10 w-64 rounded-xl border border-line bg-white p-3 text-xs shadow-lg" style={{ left: Math.max(8, Math.min(hover.x + 14, (wrap.current?.clientWidth ?? 600) - 264)), top: Math.max(8, Math.min(hover.y + 14, (wrap.current?.clientHeight ?? 400) - 190)) }}>
            <p className="font-semibold text-fg">
              {cargoStyle(hover.p.cargoIndex).number}. {hover.p.name}
            </p>
            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-body">
              <dt className="text-muted">Stack</dt>
              <dd>
                #{st.id} · layer {hover.p.layer} of {st.units}
              </dd>
              <dt className="text-muted">Position</dt>
              <dd>
                {fmt.cm(hover.p.x)} from front, {fmt.cm(hover.p.y)} from right, {fmt.cm(hover.p.z)} up
              </dd>
              <dt className="text-muted">Size</dt>
              <dd>
                {fmt.cm(hover.p.lx)} × {fmt.cm(hover.p.ly)} × {fmt.cm(hover.p.lz)}
                {hover.p.rotated ? " (turned 90°)" : ""}
              </dd>
              <dt className="text-muted">Weight</dt>
              <dd>{fmt.kg(hover.p.weight)}</dd>
              <dt className="text-muted">Loading order</dt>
              <dd>#{hover.p.sequence}</dd>
            </dl>
          </div>
        )}
      </div>
    </div>
  );
}
