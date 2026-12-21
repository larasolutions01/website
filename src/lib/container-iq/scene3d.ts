/**
 * ContainerIQ — 3D scene built from the plan's placement records (browser).
 *
 * Axes: three.js X = container length (front wall → doors), Y = height,
 * Z = width (right wall → left wall, seen from the doors). Units: metres.
 * The scene is centred on the container's floor centre.
 *
 * Every box is drawn at its exact computed position and size (with a small
 * visual gap so neighbours read separately) — never a decorative arrangement.
 */
import * as THREE from "three";
import type { PlanResult } from "./plan";
import { containerMm, type Placement } from "./packing";

const SLOTS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];

/** Cargo colour by type: the 8 validated slots, then lighter, then darker variants (paired with legend + hover). */
export function cargoColor3d(index: number) {
  const c = new THREE.Color(SLOTS[index % SLOTS.length]!);
  const round = Math.floor(index / SLOTS.length);
  if (round === 1) c.lerp(new THREE.Color("#ffffff"), 0.45);
  if (round >= 2) c.lerp(new THREE.Color("#000000"), 0.3);
  return c;
}

export interface SceneOptions {
  /** Cargo types (by index) to leave out. */
  hidden?: Set<number>;
  /** Show only units up to this layer (1 = floor). */
  maxLayer?: number;
  /** Text labels need a DOM canvas; tests turn them off. */
  labels?: boolean;
  /** 1 m floor grid around the container (default on). */
  grid?: boolean;
}

export interface ContainerScene {
  root: THREE.Group;
  cargo: THREE.InstancedMesh | null;
  /** instance index → index in result.pack.placements (instances are in loading order). */
  instanceToPlacement: number[];
  /** Container size in metres, plus the cargo's highest point and half-width (out-of-gauge cargo may pass the walls). */
  size: { L: number; W: number; H: number; top: number; halfW: number; frameTop: number; bottom: number };
  /** Convert container mm coordinates to scene coordinates. */
  toScene: (x: number, y: number, z: number) => THREE.Vector3;
  dispose: () => void;
}

function textSprite(text: string, color = "#081427", scale = 0.42) {
  const font = "600 64px system-ui, -apple-system, Segoe UI, sans-serif";
  const canvas = document.createElement("canvas");
  const measure = canvas.getContext("2d")!;
  measure.font = font;
  // Size the canvas to the text so long labels are never clipped.
  canvas.width = Math.ceil(measure.measureText(text).width + 72);
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath();
  ctx.roundRect(4, 22, canvas.width - 8, 84, 42);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set((scale * canvas.width) / 128, scale, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export function buildContainerScene(result: PlanResult, opts: SceneOptions = {}): ContainerScene {
  const d = containerMm(result.container);
  const L = d.L / 1000;
  const W = d.W / 1000;
  const H = d.H / 1000;
  const toScene = (x: number, y: number, z: number) => new THREE.Vector3(x / 1000 - L / 2, z / 1000, y / 1000 - W / 2);
  const root = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(o: T) => (disposables.push(o), o);

  const kind = d.kind;
  const fr = kind === "flat_rack";
  // Highest point and widest extent of the cargo (out-of-gauge cargo can pass the walls / deck edges).
  const top = Math.max(H, ...result.pack.placements.map((p) => (p.z + p.lz) / 1000));
  const halfW = Math.max(W / 2, ...result.pack.placements.map((p) => Math.max(W / 2 - p.y / 1000, (p.y + p.ly) / 1000 - W / 2)));
  const DECK = 0.25; // flat rack deck thickness drawn below the cargo floor (visual only)
  const wallMat = keep(new THREE.MeshBasicMaterial({ color: "#0b1f45", transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }));
  const edgeMat = keep(new THREE.LineBasicMaterial({ color: "#0b1f45", transparent: true, opacity: 0.55 }));
  const steel = keep(new THREE.MeshStandardMaterial({ color: "#46566f", roughness: 0.7, metalness: 0.2 }));

  if (!fr) {
    // Floor
    const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(L, W)), keep(new THREE.MeshStandardMaterial({ color: "#dfe6f1", roughness: 0.95 })));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.002;
    root.add(floor);

    // Side walls (and the roof on a dry box): faint, with crisp edges
    const sideGeo = keep(new THREE.PlaneGeometry(L, H));
    for (const z of [-W / 2, W / 2]) {
      const wall = new THREE.Mesh(sideGeo, wallMat);
      wall.position.set(0, H / 2, z);
      root.add(wall);
    }
    if (kind === "dry") {
      const roof = new THREE.Mesh(keep(new THREE.PlaneGeometry(L, W)), wallMat);
      roof.rotation.x = -Math.PI / 2;
      roof.position.y = H;
      root.add(roof);
    }
    const boxEdges = new THREE.LineSegments(keep(new THREE.EdgesGeometry(keep(new THREE.BoxGeometry(L, H, W)))), edgeMat);
    boxEdges.position.y = H / 2;
    root.add(boxEdges);

    // Open top: the roof opening between the top rails (bows and tarpaulin off)
    if (kind === "open_top") {
      const rl = d.roofL / 1000;
      const rw = d.roofW / 1000;
      const pts = [new THREE.Vector3(-rl / 2, H, -rw / 2), new THREE.Vector3(rl / 2, H, -rw / 2), new THREE.Vector3(rl / 2, H, rw / 2), new THREE.Vector3(-rl / 2, H, rw / 2), new THREE.Vector3(-rl / 2, H, -rw / 2)];
      const opening = new THREE.Line(keep(new THREE.BufferGeometry().setFromPoints(pts)), keep(new THREE.LineDashedMaterial({ color: "#0b1f45", dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: 0.6 })));
      opening.computeLineDistances();
      root.add(opening);
      // Top rails a little heavier, so the open roof reads clearly
      const railGeo = keep(new THREE.BoxGeometry(L, 0.05, 0.06));
      for (const z of [-W / 2, W / 2]) {
        const rail = new THREE.Mesh(railGeo, steel);
        rail.position.set(0, H, z);
        root.add(rail);
      }
    }

    // Front wall slightly more solid so the closed end reads clearly
    const front = new THREE.Mesh(keep(new THREE.PlaneGeometry(W, H)), keep(new THREE.MeshBasicMaterial({ color: "#0b1f45", transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })));
    front.rotation.y = Math.PI / 2;
    front.position.set(-L / 2, H / 2, 0);
    root.add(front);

    // Door end: blue frame + two open door leaves
    const doorMat = keep(new THREE.MeshBasicMaterial({ color: "#2864ff", transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
    const doorEdgeMat = keep(new THREE.LineBasicMaterial({ color: "#2864ff", transparent: true, opacity: 0.7 }));
    const leafGeo = keep(new THREE.PlaneGeometry(W / 2, H * 0.98));
    const leafEdges = keep(new THREE.EdgesGeometry(leafGeo));
    for (const side of [-1, 1] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(L / 2, 0, (side * W) / 2);
      const leaf = new THREE.Group();
      leaf.add(new THREE.Mesh(leafGeo, doorMat), new THREE.LineSegments(leafEdges, doorEdgeMat));
      leaf.rotation.y = Math.PI / 2;
      leaf.position.set(0, (H * 0.98) / 2, (-side * W) / 4);
      pivot.add(leaf);
      pivot.rotation.y = side * -1.95; // swung open ~110°
      root.add(pivot);
    }
    const frame = new THREE.LineSegments(keep(new THREE.EdgesGeometry(keep(new THREE.PlaneGeometry(W, H)))), keep(new THREE.LineBasicMaterial({ color: "#2864ff" })));
    frame.rotation.y = Math.PI / 2;
    frame.position.set(L / 2, H / 2, 0);
    root.add(frame);
  } else {
    // Flat rack: steel deck, two end walls with corner posts — no side walls, no roof.
    const T = 0.14; // end-wall thickness (visual)
    const deck = new THREE.Mesh(keep(new THREE.BoxGeometry(L + 2 * T, DECK, W)), steel);
    deck.position.y = -DECK / 2;
    root.add(deck);
    const deckTop = new THREE.Mesh(keep(new THREE.PlaneGeometry(L, W)), keep(new THREE.MeshStandardMaterial({ color: "#c9b48f", roughness: 0.95 })));
    deckTop.rotation.x = -Math.PI / 2;
    deckTop.position.y = 0.002;
    root.add(deckTop); // timber floor
    const endMat = keep(new THREE.MeshStandardMaterial({ color: "#5d6e88", transparent: true, opacity: 0.35, roughness: 0.6, depthWrite: false }));
    const endGeo = keep(new THREE.BoxGeometry(T, H, W));
    const endEdges = keep(new THREE.EdgesGeometry(endGeo));
    const postGeo = keep(new THREE.BoxGeometry(T + 0.02, H, 0.16));
    for (const sx of [-1, 1]) {
      const x = sx * (L / 2 + T / 2);
      const wall = new THREE.Mesh(endGeo, endMat);
      wall.position.set(x, H / 2, 0);
      const e = new THREE.LineSegments(endEdges, edgeMat);
      e.position.copy(wall.position);
      root.add(wall, e);
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, steel);
        post.position.set(x, H / 2, sz * (W / 2 - 0.08));
        root.add(post);
      }
    }
    // Deck edges (side rails) outlined, so overhang beyond them is easy to see
    const rails = new THREE.LineSegments(keep(new THREE.EdgesGeometry(keep(new THREE.BoxGeometry(L, 0.001, W)))), edgeMat);
    rails.position.y = 0.004;
    root.add(rails);
  }

  // Out-of-gauge guide: the standard envelope as a dashed amber outline, so anything sticking out is obvious
  if (result.oog) {
    const envGeo = keep(new THREE.EdgesGeometry(keep(new THREE.BoxGeometry(L, H, W))));
    const env = new THREE.LineSegments(envGeo, keep(new THREE.LineDashedMaterial({ color: "#d48a00", dashSize: 0.16, gapSize: 0.1 })));
    env.position.y = H / 2;
    env.computeLineDistances();
    root.add(env);
    const faint = keep(new THREE.MeshBasicMaterial({ color: "#f0a500", transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
    if (result.oog.overHeight > 0) {
      const lid = new THREE.Mesh(keep(new THREE.PlaneGeometry(L, W)), faint);
      lid.rotation.x = -Math.PI / 2;
      lid.position.y = H;
      root.add(lid);
    }
    if (result.oog.overhang > 0) {
      const g = keep(new THREE.PlaneGeometry(L, H));
      for (const z of [-W / 2, W / 2]) {
        const side = new THREE.Mesh(g, faint);
        side.position.set(0, H / 2, z);
        root.add(side);
      }
    }
  }

  if (opts.labels !== false && typeof document !== "undefined") {
    const ls = Math.max(0.42, L / 20); // label size grows with the container
    const y = top + 0.35;
    const labels: [THREE.Sprite, number][] = fr
      ? [
          [textSprite("FRONT END", "#52514e", ls), -L / 2 - 0.3],
          [textSprite("REAR END", "#52514e", ls), L / 2 + 0.3],
        ]
      : [
          [textSprite("FRONT WALL", "#52514e", ls), -L / 2 - 0.3],
          [textSprite("DOORS", "#2864ff", ls), L / 2 + 0.5],
        ];
    for (const [sp, x] of labels) {
      sp.position.set(x, y, 0);
      root.add(sp);
      disposables.push(sp.material.map!, sp.material);
    }
  }

  // 1 m floor grid around the container, for scale
  if (opts.grid !== false) {
    const n = Math.ceil(Math.max(L, W) + 3);
    const grid = new THREE.GridHelper(n, n, "#c5cfdf", "#dbe2ee");
    grid.position.y = fr ? -DECK - 0.01 : -0.01;
    root.add(grid);
    disposables.push(grid.geometry, grid.material as THREE.Material);
  }

  // Cargo: one instanced mesh, instances in loading order
  const placements = result.pack.placements;
  const all = placements.map((p, i) => ({ p, i })).sort((a, b) => a.p.sequence - b.p.sequence);
  const shown = (p: Placement) => !opts.hidden?.has(p.cargoIndex) && (!opts.maxLayer || p.layer <= opts.maxLayer);
  const order = all.filter(({ p }) => shown(p));
  const ghosts = all.filter(({ p }) => !shown(p));
  const unitBox = keep(new THREE.BoxGeometry(1, 1, 1));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const place = (mesh: THREE.InstancedMesh, k: number, p: Placement) => {
    const gap = Math.min(16, 0.05 * Math.min(p.lx, p.ly, p.lz)); // visual gap between neighbours, mm
    s.set(Math.max(1, p.lx - gap) / 1000, Math.max(1, p.lz - gap) / 1000, Math.max(1, p.ly - gap) / 1000);
    m.compose(toScene(p.x + p.lx / 2, p.y + p.ly / 2, p.z + p.lz / 2), q, s);
    mesh.setMatrixAt(k, m);
  };

  let cargo: THREE.InstancedMesh | null = null;
  if (order.length) {
    cargo = new THREE.InstancedMesh(unitBox, keep(new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.02 })), order.length);
    order.forEach(({ p }, k) => {
      place(cargo!, k, p);
      cargo!.setColorAt(k, cargoColor3d(p.cargoIndex));
    });
    cargo.instanceMatrix.needsUpdate = true;
    if (cargo.instanceColor) cargo.instanceColor.needsUpdate = true;
    // Cache bounds over ALL instances now, so picking and culling stay right while the load animation lowers `count`.
    cargo.computeBoundingBox();
    cargo.computeBoundingSphere();
    root.add(cargo);
  }

  // Filtered-out units stay as faint ghosts, so the cut-away keeps its context.
  let ghost: THREE.InstancedMesh | null = null;
  if (ghosts.length) {
    ghost = new THREE.InstancedMesh(unitBox, keep(new THREE.MeshBasicMaterial({ color: "#7d8aa3", transparent: true, opacity: 0.13, depthWrite: false })), ghosts.length);
    ghosts.forEach(({ p }, k) => place(ghost!, k, p));
    ghost.instanceMatrix.needsUpdate = true;
    ghost.raycast = () => {};
    root.add(ghost);
  }

  return {
    root,
    cargo,
    instanceToPlacement: order.map(({ i }) => i),
    size: { L, W, H, top, halfW, frameTop: top + 0.55, bottom: fr ? -DECK : 0 },
    toScene,
    dispose: () => {
      for (const o of disposables) o.dispose();
      cargo?.dispose();
      ghost?.dispose();
    },
  };
}

/** Thirds of the length and the centre of mass, for the weight view. */
export function buildWeightOverlay(result: PlanResult, scene: ContainerScene, labels = true) {
  const { L, W, H, top } = scene.size;
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const planeGeo = new THREE.PlaneGeometry(W, H);
  const planeMat = new THREE.MeshBasicMaterial({ color: "#081427", transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
  const lineMat = new THREE.LineBasicMaterial({ color: "#081427", transparent: true, opacity: 0.5 });
  const edgeGeo = new THREE.EdgesGeometry(planeGeo);
  disposables.push(planeGeo, planeMat, lineMat, edgeGeo);
  for (const k of [1, 2]) {
    const x = -L / 2 + (L * k) / 3;
    const p = new THREE.Mesh(planeGeo, planeMat);
    p.rotation.y = Math.PI / 2;
    p.position.set(x, H / 2, 0);
    const e = new THREE.LineSegments(edgeGeo, lineMat);
    e.rotation.y = Math.PI / 2;
    e.position.copy(p.position);
    group.add(p, e);
  }
  if (labels && typeof document !== "undefined") {
    result.weight.zones.forEach((z, k) => {
      const s = textSprite(`${z.label} · ${z.pct.toFixed(0)}%`, "#081427", Math.max(0.3, L / 22));
      s.position.set(-L / 2 + (L * (k + 0.5)) / 3, top + 0.3, 0);
      group.add(s);
      disposables.push(s.material.map!, s.material);
    });
  }
  const com = result.weight.com;
  if (com) {
    const c = scene.toScene(com.x, com.y, com.z);
    const ballGeo = new THREE.SphereGeometry(0.09, 24, 16);
    const ballMat = new THREE.MeshBasicMaterial({ color: "#081427", depthTest: false });
    const ball = new THREE.Mesh(ballGeo, ballMat);
    ball.position.copy(c);
    ball.renderOrder = 20;
    const ringGeo = new THREE.RingGeometry(0.12, 0.17, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: "#081427", side: THREE.DoubleSide, depthTest: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(c.x, 0.004, c.z);
    ring.renderOrder = 20;
    const stemGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(c.x, 0, c.z), c.clone()]);
    const stem = new THREE.Line(stemGeo, new THREE.LineBasicMaterial({ color: "#081427", depthTest: false }));
    stem.renderOrder = 20;
    group.add(ball, ring, stem);
    disposables.push(ballGeo, ballMat, ringGeo, ringMat, stemGeo, stem.material as THREE.Material);
  }
  return { group, dispose: () => disposables.forEach((x) => x.dispose()) };
}

/** Outline around a selected stack. */
export function stackOutline(p: Placement[], scene: ContainerScene) {
  if (!p.length) return null;
  const top = p.reduce((m, u) => Math.max(m, u.z + u.lz), 0);
  const a = p[0]!;
  const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry((a.lx + 30) / 1000, (top + 30) / 1000, (a.ly + 30) / 1000));
  const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: "#081427", depthTest: false }));
  line.renderOrder = 15;
  line.position.copy(scene.toScene(a.x + a.lx / 2, a.y + a.ly / 2, top / 2));
  return { object: line, dispose: () => (geo.dispose(), (line.material as THREE.Material).dispose()) };
}

export type CameraView = "iso" | "top" | "side" | "doors";

const VIEW_DIRECTION: Record<CameraView, [number, number, number]> = {
  iso: [0.62, 0.62, 1], // ¾ view from the door end, left side
  top: [0, 1, 0.0001], // plan view: doors on the right, right wall at the top (matches the 2D view)
  side: [0, 0.12, 1], // elevation from the left side
  doors: [1, 0.3, 0.02], // looking in through the open doors
};

/**
 * Camera position for a named view, at the distance where the whole
 * container (plus labels and open doors) just fits the frame.
 */
export function cameraFor(view: CameraView, size: { L: number; W: number; H: number; halfW?: number; frameTop?: number; bottom?: number }, aspect = 16 / 9, fovDeg = 35) {
  const { L, W, H } = size;
  const halfZ = Math.max(W / 2 + 0.25, (size.halfW ?? 0) + 0.1);
  const target = new THREE.Vector3(0, H / 2, 0);
  const dir = new THREE.Vector3(...VIEW_DIRECTION[view]).normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
  const up = new THREE.Vector3().crossVectors(dir, right);
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  const margin = view === "iso" ? 1.06 : 1.1;
  let dist = 0;
  const c = new THREE.Vector3();
  // Box around the container, its open doors, any out-of-gauge cargo and the labels above it.
  for (const x of [-L / 2 - 0.2, L / 2 + W * 0.5])
    for (const y of [size.bottom ?? 0, size.frameTop ?? H + 0.55])
      for (const z of [-halfZ, halfZ]) {
        c.set(x, y, z).sub(target);
        const depth = c.dot(dir);
        dist = Math.max(dist, depth + (Math.abs(c.dot(right)) * margin) / tanH, depth + (Math.abs(c.dot(up)) * margin) / tanV);
      }
  return { pos: target.clone().addScaledVector(dir, dist), target, dist };
}

export function addLights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight("#ffffff", "#aab6c9", 1.1));
  const sun = new THREE.DirectionalLight("#ffffff", 1.6);
  sun.position.set(4, 9, 6);
  scene.add(sun);
  const fill = new THREE.DirectionalLight("#ffffff", 0.45);
  fill.position.set(-6, 4, -5);
  scene.add(fill);
}

/**
 * Render a still 3D image of the full plan (all cargo, standard camera) for
 * the PDF report. Returns a JPEG data URL, or null without WebGL.
 */
export function renderSnapshot(result: PlanResult, width = 1600, height = 900): string | null {
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.setClearColor("#ffffff", 1);
    const scene = new THREE.Scene();
    addLights(scene);
    const built = buildContainerScene(result);
    scene.add(built.root);
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.05, 200);
    const { pos, target } = cameraFor("iso", built.size, width / height, 32);
    camera.position.copy(pos);
    camera.lookAt(target);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/jpeg", 0.88);
    built.dispose();
    return url;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
