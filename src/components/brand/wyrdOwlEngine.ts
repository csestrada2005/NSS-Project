import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SavePass } from "three/examples/jsm/postprocessing/SavePass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Búho robot de Wyrd en 3D.
 * Se construye por código a partir de los polígonos del antiguo búho 2D (retirado el 2026-10-13).
 * Única dependencia: three.
 *
 * Modo posado (setPerched): saca garras y se agarra del borde de un elemento; sin levitación.
 * WyrdOwlPerch (abajo) lo mueve por la UI y vuela entre la barra y la tarjeta de turno.
 *
 * Estados:
 *  idle       baja energía; voltea, bosteza, se acicala, te mira
 *  listening  ojos redondos, cabeza muy inclinada, ondas que entran; reacciona a cada tecla (pulse("key"))
 *  reading    holograma frente a él, haz de escaneo, ojos-barra que recorren renglones
 *  speaking   el pico sube y baja al ritmo del stream (pulse("token")), gesticula con un ala
 *  flying     (buscando) alas abiertas, radar, propulsores, líneas de velocidad
 *  success    ojos ^ ^ blancos, giro de 360°, destello
 *  error      ojos X, glitch, sacude la cabeza, se encoge
 *  sleeping   ojos apagados, cabeza caída, Zzz
 */

export type OwlState =
  | "idle" | "listening" | "reading" | "speaking" | "flying"
  | "success" | "error" | "sleeping";

export type OwlPulse = "key" | "token";

export interface OwlColors {
  armor: string; // placas
  panel: string; // líneas de panel / pico
  visor: string; // fondo del visor
  glow: string;  // rojo principal
  white: string; // acento: atención, lectura, éxito
}

export const DEFAULT_OWL_COLORS: OwlColors = {
  armor: "#141418",
  panel: "#3A3A44",
  visor: "#050506",
  glow: "#FF2A3A",
  white: "#F4F4F7",
};

/* ------------------------------------------------------------------ */
/* Geometría                                                           */
/* ------------------------------------------------------------------ */

type P = [number, number];
const S = 0.02; // 1 unidad SVG = 0.02 unidades 3D
const ORIGIN: P = [100, 120];
const TAU = Math.PI * 2;

const toV3 = (p: P, o: P, z = 0) => new THREE.Vector3((p[0] - o[0]) * S, (o[1] - p[1]) * S, z);

function shapeFrom(pts: P[], o: P): THREE.Shape {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => {
    const X = (x - o[0]) * S;
    const Y = (o[1] - y) * S;
    if (i === 0) s.moveTo(X, Y);
    else s.lineTo(X, Y);
  });
  s.closePath();
  return s;
}

const centroid = (pts: P[]): P => [
  pts.reduce((a, p) => a + p[0], 0) / pts.length,
  pts.reduce((a, p) => a + p[1], 0) / pts.length,
];
const scalePts = (pts: P[], k: number): P[] => {
  const [cx, cy] = centroid(pts);
  return pts.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
};
const circlePts = (cx: number, cy: number, r: number, n: number): P[] =>
  Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * TAU) * r, cy + Math.sin((i / n) * TAU) * r] as P);
const mirror = (pts: P[]): P[] => pts.map(([x, y]) => [200 - x, y]);
const mirrorP = ([x, y]: P): P => [200 - x, y];

/** Placa extruida con chaflán, centrada en z. Cara frontal en frontZ(depth, bevel). */
function slab(
  pts: P[], o: P, depth: number, bevel: number,
  mat: THREE.Material, edges?: THREE.LineBasicMaterial, name?: string,
): THREE.Mesh {
  const g = new THREE.ExtrudeGeometry(shapeFrom(pts, o), {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.55, bevelSegments: 1, curveSegments: 1,
  });
  g.translate(0, 0, -depth / 2);
  const m = new THREE.Mesh(g, mat);
  if (name) m.name = name;
  if (edges) {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), edges);
    l.name = `${name ?? "slab"}-edges`;
    m.add(l);
  }
  return m;
}
const frontZ = (depth: number, bevel: number) => depth / 2 + bevel;

function bar(a: P, b: P, o: P, z: number, w: number, mat: THREE.Material): THREE.Mesh {
  const A = toV3(a, o), B = toV3(b, o);
  const m = new THREE.Mesh(new THREE.BoxGeometry(A.distanceTo(B) + w * 0.6, w, w * 0.7), mat);
  m.position.set((A.x + B.x) / 2, (A.y + B.y) / 2, z);
  m.rotation.z = Math.atan2(B.y - A.y, B.x - A.x);
  return m;
}
function polyBars(pts: P[], o: P, z: number, w: number, mat: THREE.Material, name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  for (let i = 0; i < pts.length - 1; i++) g.add(bar(pts[i], pts[i + 1], o, z, w, mat));
  return g;
}
const pivot = (name: string, p: P, parentOrigin: P, z = 0) => {
  const g = new THREE.Group();
  g.name = name;
  g.position.copy(toV3(p, parentOrigin, z));
  return g;
};
const fxMat = (color: string, opacity: number) =>
  new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });

// Polígonos del diseño 2D
const BODY: P[] = [[66, 120], [134, 120], [150, 158], [138, 196], [100, 210], [62, 196], [50, 158]];
const WING_L: P[] = [[64, 124], [36, 136], [22, 172], [26, 210], [40, 190], [44, 206], [54, 184], [60, 196], [66, 152]];
const WING_EDGE_L: P[] = [[58, 134], [40, 150], [32, 182]];
const HELMET: P[] = [[52, 42], [80, 30], [120, 30], [148, 42], [158, 78], [142, 112], [100, 126], [58, 112], [42, 78]];
const VISOR: P[] = [[58, 60], [100, 72], [142, 60], [136, 92], [100, 102], [64, 92]];
const EYE_L: P[] = [[68, 74], [93, 81], [91, 87], [70, 82]];
const BEAK: P[] = [[94, 100], [106, 100], [100, 114]];
const HORN_L: P[] = [[56, 46], [30, 2], [48, 10], [82, 36]];
const HORN_EDGE_L: P[] = [[36, 6], [52, 22]];
const EYE_C_L: P = [80.5, 81];

export type OwlGlyph = "slant" | "round" | "line" | "scan" | "happy" | "x";
const GLYPHS: OwlGlyph[] = ["slant", "round", "line", "scan", "happy", "x"];

export interface OwlParts {
  root: THREE.Group;
  bot: THREE.Group;
  head: THREE.Group;
  eyes: THREE.Group;
  glyphs: Record<OwlGlyph, { group: THREE.Group; pivots: THREE.Group[] }>;
  hornL: THREE.Group;
  hornR: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  dots: THREE.Mesh[];
  beak: THREE.Group;
  talons: THREE.Group;
  fx: {
    holo: THREE.Group; holoLines: THREE.Mesh[]; holoFill: THREE.MeshBasicMaterial;
    beam: THREE.Mesh; beamMat: THREE.MeshBasicMaterial;
    rings: THREE.Mesh[];
    radar: THREE.Group; radarArc: THREE.Mesh; radarMat: THREE.MeshBasicMaterial;
    speed: THREE.Group; speedMat: THREE.MeshBasicMaterial;
    glitch: THREE.Group;
    burst: THREE.Group; burstRing: THREE.Mesh; burstParts: THREE.Mesh[];
    zzz: THREE.Group[];
  };
  mats: {
    red: THREE.MeshStandardMaterial[]; // intensidad base en userData.base
    rim: THREE.MeshStandardMaterial;
    core: THREE.MeshStandardMaterial;
    dots: THREE.MeshStandardMaterial[];
  };
  base: { headY: number; dotsY: number[]; holoY: number[]; beakY: number };
}

/** Línea de agarre (borde del elemento) en coordenadas del modelo, con el búho posado. */
export const OWL_GRIP_Y = (120 - 212) * S;

export function buildWyrdOwl(colors: Partial<OwlColors> = {}): OwlParts {
  const c = { ...DEFAULT_OWL_COLORS, ...colors };

  const armor = new THREE.MeshStandardMaterial({ name: "armor", color: c.armor, metalness: 0.55, roughness: 0.42, flatShading: true, envMapIntensity: 0.3 });
  const panel = new THREE.MeshStandardMaterial({ name: "panel", color: c.panel, metalness: 0.7, roughness: 0.35, flatShading: true, envMapIntensity: 0.45 });
  const visor = new THREE.MeshStandardMaterial({ name: "visor", color: c.visor, metalness: 0.8, roughness: 0.08, envMapIntensity: 0.6 });
  const edgeMat = new THREE.LineBasicMaterial({ name: "edges", color: c.panel, transparent: true, opacity: 0.85 });
  const glow = (name: string, color: string, intensity: number) => {
    const m = new THREE.MeshStandardMaterial({ name, color, emissive: color, emissiveIntensity: intensity, roughness: 0.5, metalness: 0 });
    m.userData.base = intensity;
    return m;
  };

  const eyeMat = glow("glow-eyes", c.glow, 3.2);
  const whiteMat = glow("glow-white", c.white, 1.5);
  const lineMat = glow("glow-lines", c.glow, 2.2);
  const lineDim = glow("glow-lines-dim", c.glow, 1.2);
  const rimMat = glow("glow-visor-rim", c.glow, 2);
  const coreMat = glow("glow-core", c.glow, 2.6);

  const root = new THREE.Group();
  root.name = "WyrdOwl";
  const bot = new THREE.Group();
  bot.name = "bot";
  root.add(bot);

  /* Cuerpo */
  const BD = 0.5, BB = 0.12, bf = frontZ(BD, BB);
  bot.add(slab(BODY, ORIGIN, BD, BB, armor, edgeMat, "body"));
  bot.add(polyBars([[66, 120], [80, 158], [62, 196]], ORIGIN, bf + 0.005, 0.03, panel, "seam-l"));
  bot.add(polyBars(mirror([[66, 120], [80, 158], [62, 196]]), ORIGIN, bf + 0.005, 0.03, panel, "seam-r"));
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.08, 6), visor);
  socket.name = "core-socket";
  socket.rotation.x = Math.PI / 2;
  socket.position.copy(toV3([100, 148], ORIGIN, bf + 0.04));
  bot.add(socket);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 6), coreMat);
  core.name = "core";
  core.rotation.x = Math.PI / 2;
  core.position.copy(toV3([100, 148], ORIGIN, bf + 0.09));
  bot.add(core);
  bot.add(polyBars([[86, 170], [100, 180], [114, 170]], ORIGIN, bf + 0.02, 0.055, lineMat, "chevron-1"));
  bot.add(polyBars([[90, 184], [100, 191], [110, 184]], ORIGIN, bf + 0.02, 0.05, lineDim, "chevron-2"));

  /* Alas */
  const makeWing = (name: string, pts: P[], edge: P[], sweep: number) => {
    const sh = pts[0];
    const g = pivot(name, sh, ORIGIN, -0.14);
    const WD = 0.1, WB = 0.035;
    const wing = new THREE.Group();
    wing.name = `${name}-mesh`;
    wing.add(slab(pts, sh, WD, WB, armor, edgeMat, `${name}-plate`));
    wing.add(polyBars(edge, sh, frontZ(WD, WB) + 0.01, 0.035, lineMat, `${name}-edge`));
    wing.rotation.y = sweep;
    g.add(wing);
    bot.add(g);
    return g;
  };
  const wingL = makeWing("wing-l", WING_L, WING_EDGE_L, -0.4);
  const wingR = makeWing("wing-r", mirror(WING_L), mirror(WING_EDGE_L), 0.4);

  /* Cabeza */
  const H: P = [100, 122];
  const head = pivot("head", H, ORIGIN, 0.12);
  bot.add(head);
  const HD = 0.62, HB = 0.15, hf = frontZ(HD, HB);
  head.add(slab(HELMET, H, HD, HB, armor, edgeMat, "helmet"));
  head.add(polyBars([[88, 31], [100, 46], [112, 31]], H, hf + 0.006, 0.03, panel, "crest-seam"));
  head.add(bar([100, 47], [100, 58], H, hf + 0.012, 0.04, lineMat));
  const rim = slab(scalePts(VISOR, 1.07), H, 0.02, 0, rimMat, undefined, "visor-rim");
  rim.position.z = hf + 0.012;
  head.add(rim);
  const visorMesh = slab(VISOR, H, 0.03, 0.008, visor, undefined, "visor");
  visorMesh.position.z = hf + 0.032;
  head.add(visorMesh);

  /* Ojos: un "glifo" por estado; se cambian cerrando uno y abriendo otro */
  const eyes = new THREE.Group();
  eyes.name = "eyes";
  head.add(eyes);
  const EZ = hf + 0.068;
  const glyphs = {} as OwlParts["glyphs"];
  const makeGlyph = (name: OwlGlyph, build: (side: "l" | "r", cen: P) => THREE.Object3D[]) => {
    const group = new THREE.Group();
    group.name = `glyph-${name}`;
    const pivots: THREE.Group[] = [];
    (["l", "r"] as const).forEach((sd) => {
      const cen = sd === "l" ? EYE_C_L : mirrorP(EYE_C_L);
      const pv = pivot(`eye-${sd}-${name}`, cen, H, EZ);
      build(sd, cen).forEach((o) => pv.add(o));
      group.add(pv);
      pivots.push(pv);
    });
    group.visible = name === "slant";
    group.scale.y = name === "slant" ? 1 : 0.001;
    eyes.add(group);
    glyphs[name] = { group, pivots };
  };
  const sidePts = (sd: "l" | "r", pts: P[]) => (sd === "l" ? pts : mirror(pts));
  const sideP = (sd: "l" | "r", p: P) => (sd === "l" ? p : mirrorP(p));
  makeGlyph("slant", (sd, cen) => [slab(sidePts(sd, EYE_L), cen, 0.02, 0, eyeMat)]);
  makeGlyph("round", (sd, cen) => {
    const ring = slab(circlePts(cen[0], 80, 8.5, 14), cen, 0.02, 0, eyeMat);
    const pc = sideP(sd, [82.5, 82.5]);
    // Pupila roja (Samuel, 2026-10-13): con blanco "parecía que te acosa".
    const pupil = slab(circlePts(pc[0], pc[1], 3.4, 10), cen, 0.02, 0, eyeMat);
    pupil.position.z = 0.014;
    return [ring, pupil];
  });
  makeGlyph("line", (sd, cen) => [bar(sideP(sd, [70, 83]), sideP(sd, [91, 83]), cen, 0, 0.055, eyeMat)]);
  makeGlyph("scan", (sd, cen) => [
    bar(sideP(sd, [72, 79]), sideP(sd, [89, 79]), cen, 0, 0.045, whiteMat),
    bar(sideP(sd, [72, 85]), sideP(sd, [83, 85]), cen, 0, 0.035, whiteMat),
  ]);
  makeGlyph("happy", (sd, cen) => [polyBars(sidePts(sd, [[71, 86], [80.5, 77], [90, 86]]), cen, 0, 0.06, whiteMat, "happy")]);
  makeGlyph("x", (sd, cen) => [
    bar(sideP(sd, [74, 75]), sideP(sd, [87, 88]), cen, 0, 0.055, eyeMat),
    bar(sideP(sd, [87, 75]), sideP(sd, [74, 88]), cen, 0, 0.055, eyeMat),
  ]);

  /* Glitch (error) */
  const glitch = new THREE.Group();
  glitch.name = "fx-glitch";
  glitch.visible = false;
  head.add(glitch);
  ([[66, 70], [62, 84], [70, 95]] as P[]).forEach(([x, y], i) => {
    glitch.add(bar([x, y], [200 - x - i * 6, y], H, EZ + 0.01, 0.025, whiteMat));
  });

  const beak = pivot("beak", [100, 100], H, hf + 0.075);
  beak.add(slab(BEAK, [100, 100], 0.1, 0.035, panel, edgeMat, "beak-plate"));
  beak.rotation.x = -0.35;
  head.add(beak);

  const makeHorn = (name: string, pts: P[], edge: P[]) => {
    const base: P = [(pts[0][0] + pts[3][0]) / 2, (pts[0][1] + pts[3][1]) / 2];
    const g = pivot(name, base, H, -0.02);
    const tilt = new THREE.Group();
    tilt.name = `${name}-tilt`;
    tilt.rotation.x = -0.32;
    const D = 0.16, B = 0.045;
    tilt.add(slab(pts, base, D, B, armor, edgeMat, `${name}-blade`));
    tilt.add(polyBars(edge, base, frontZ(D, B) + 0.01, 0.035, lineMat, `${name}-edge`));
    g.add(tilt);
    head.add(g);
    return g;
  };
  const hornL = makeHorn("horn-l", HORN_L, HORN_EDGE_L);
  const hornR = makeHorn("horn-r", mirror(HORN_L), mirror(HORN_EDGE_L));

  /* Ondas de sonido que entran (escuchando) */
  const rings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 6, 56), fxMat(c.white, 0));
    r.name = `fx-ring-${i + 1}`;
    r.position.copy(toV3([100, 80], H, hf + 0.25));
    r.visible = false;
    head.add(r);
    rings.push(r);
  }

  /* Holograma + haz (leyendo) */
  const holo = new THREE.Group();
  holo.name = "fx-holo";
  holo.position.copy(toV3([100, 172], ORIGIN, 1.15));
  holo.rotation.x = -0.6;
  holo.visible = false;
  bot.add(holo);
  const HW = 1.3, HH = 0.82;
  const holoFill = fxMat(c.glow, 0.14);
  holo.add(new THREE.Mesh(new THREE.PlaneGeometry(HW, HH), holoFill));
  const frameMat = fxMat(c.white, 0.55);
  ([[0, HH / 2, HW, 0.018], [0, -HH / 2, HW, 0.018], [-HW / 2, 0, 0.018, HH], [HW / 2, 0, 0.018, HH]] as const).forEach(([x, y, w, h]) => {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, h), frameMat);
    f.position.set(x, y, 0.002);
    holo.add(f);
  });
  const holoLines: THREE.Mesh[] = [];
  const lineFx = fxMat(c.white, 0.75);
  const holoY: number[] = [];
  [0.9, 0.7, 0.85, 0.55, 0.8, 0.65].forEach((w, i) => {
    const L = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.035), lineFx);
    const y = HH / 2 - 0.12 - i * 0.12;
    L.position.set(-HW / 2 + 0.14 + w / 2, y, 0.004);
    holo.add(L);
    holoLines.push(L);
    holoY.push(y);
  });
  const beamMat = fxMat(c.white, 0.07);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1, 4, 1, true), beamMat);
  beam.name = "fx-beam";
  beam.visible = false;
  root.add(beam);

  /* Radar + líneas de velocidad (buscando) */
  const radar = new THREE.Group();
  radar.name = "fx-radar";
  radar.position.copy(toV3([100, 165], ORIGIN, 0));
  radar.rotation.x = Math.PI / 2 - 0.28;
  radar.visible = false;
  bot.add(radar);
  const radarMat = fxMat(c.white, 0.25);
  radar.add(new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.008, 4, 96), radarMat));
  const radarArc = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.025, 4, 32, 1.1), fxMat(c.glow, 0.95));
  radar.add(radarArc);
  const speed = new THREE.Group();
  speed.name = "fx-speed";
  speed.visible = false;
  root.add(speed);
  const speedMat = fxMat(c.white, 0.3);
  for (let i = 0; i < 9; i++) {
    const sl = new THREE.Mesh(new THREE.PlaneGeometry(0.014, 0.5 + (i % 3) * 0.25), speedMat);
    sl.position.set(-1.9 + i * 0.47 + (i % 2) * 0.1, ((i * 1.37) % 4) - 2, -0.9);
    speed.add(sl);
  }

  /* Destello (éxito) */
  const burst = new THREE.Group();
  burst.name = "fx-burst";
  burst.visible = false;
  burst.position.set(0, 0.35, 0.6);
  root.add(burst);
  const burstRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.02, 6, 64), fxMat(c.white, 0));
  burst.add(burstRing);
  const burstParts: THREE.Mesh[] = [];
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), fxMat(i % 2 ? c.glow : c.white, 0));
    m.userData.dir = new THREE.Vector3(Math.cos((i / 12) * TAU), Math.sin((i / 12) * TAU), 0.15);
    burst.add(m);
    burstParts.push(m);
  }

  /* Zzz (dormido) */
  const zzz: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const z = new THREE.Group();
    z.name = `fx-z-${i + 1}`;
    z.visible = false;
    const m = fxMat(c.white, 0);
    const k = 6;
    const segs: [P, P][] = [[[-k, -k], [k, -k]], [[k, -k], [-k, k]], [[-k, k], [k, k]]];
    segs.forEach(([a, b]) => z.add(bar(a, b, [0, 0], 0, 0.035, m)));
    z.userData.mat = m;
    root.add(z);
    zzz.push(z);
  }

  /* Garras retráctiles (sólo al posarse) */
  const talons = new THREE.Group();
  talons.name = "talons";
  talons.visible = false;
  talons.scale.setScalar(0.001);
  bot.add(talons);
  const bar3 = (A: THREE.Vector3, B: THREE.Vector3, w: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, A.distanceTo(B) + w * 0.5, w), mat);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    return m;
  };
  const gripY = (120 - 212) * S;
  [88, 112].forEach((fx) => {
    const foot = new THREE.Group();
    foot.name = fx < 100 ? "foot-l" : "foot-r";
    const fp = toV3([fx, 203], ORIGIN, 0.08);
    foot.position.copy(fp);
    talons.add(foot);
    const ankle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.16), armor);
    foot.add(ankle);
    const dy = gripY - fp.y; // hasta el borde
    [-0.065, 0, 0.065].forEach((dx, i) => {
      const claw = new THREE.Group();
      claw.position.set(dx, -0.02, 0.03);
      claw.rotation.y = (i - 1) * 0.3;
      const A = new THREE.Vector3(0, 0, 0);
      const B = new THREE.Vector3(0, dy + 0.01, 0.06);   // baja hasta el borde
      const C = new THREE.Vector3(0, dy - 0.07, 0.15);   // gancho hacia el frente, por encima del borde
      claw.add(bar3(A, B, 0.04, armor));
      claw.add(bar3(B, C, 0.035, lineMat));
      foot.add(claw);
    });
  });

  /* Levitación */
  const dotsGroup = new THREE.Group();
  dotsGroup.name = "hover-dots";
  root.add(dotsGroup);
  const dotMats: THREE.MeshStandardMaterial[] = [];
  const dots: THREE.Mesh[] = [];
  ([[86, 226], [100, 229], [114, 226]] as P[]).forEach((p, i) => {
    const m = glow(`glow-dot-${i + 1}`, c.glow, 2);
    const d = new THREE.Mesh(new THREE.OctahedronGeometry(i === 1 ? 0.075 : 0.065), m);
    d.name = `dot-${i + 1}`;
    d.position.copy(toV3(p, ORIGIN, 0.1));
    dotsGroup.add(d);
    dotMats.push(m);
    dots.push(d);
  });

  return {
    root, bot, head, eyes, glyphs, hornL, hornR, wingL, wingR, dots, beak, talons,
    fx: {
      holo, holoLines, holoFill, beam, beamMat, rings, radar, radarArc, radarMat,
      speed, speedMat, glitch, burst, burstRing, burstParts, zzz,
    },
    mats: { red: [eyeMat, whiteMat, lineMat, lineDim], rim: rimMat, core: coreMat, dots: dotMats },
    base: { headY: head.position.y, dotsY: dots.map((d) => d.position.y), holoY, beakY: beak.position.y },
  };
}

/* ------------------------------------------------------------------ */
/* Animación                                                           */
/* ------------------------------------------------------------------ */

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const BLINK_GAP: Record<OwlState, [number, number]> = {
  idle: [2.5, 6], listening: [1.6, 3.5], reading: [3, 6], speaking: [2.5, 5], flying: [2, 4],
  success: [2, 4], error: [3, 6], sleeping: [99, 99],
};
const BLINKABLE: OwlGlyph[] = ["slant", "round", "scan"];
type IdleBehavior = "glance" | "yawn" | "preen" | "stare";
type FxKey = "holo" | "rings" | "radar" | "speed" | "zzz";

export interface OwlAnimator {
  update(state: OwlState, dt: number, t: number, pointer?: { x: number; y: number }, perched?: boolean): void;
  pulse(kind: OwlPulse): void;
}

export function createOwlAnimator(p: OwlParts): OwlAnimator {
  const s = {
    init: false, now: 0, prev: "" as OwlState | "", enterT: 0,
    yaw: 0, pitch: 0, roll: 0, headY: 0, eyeX: 0, eyeY: 0, eyeS: 1,
    hornSpread: 0, hornFwd: 0, botY: 0.06, tilt: 0, squash: 1,
    wingL: 0, wingR: 0, fwdL: 0, fwdR: 0, flap: 0,
    energy: 0.6, rim: 2, core: 2.2,
    gw: Object.fromEntries(GLYPHS.map((g) => [g, g === "slant" ? 1 : 0])) as Record<OwlGlyph, number>,
    fx: { holo: 0, rings: 0, radar: 0, speed: 0, zzz: 0 } as Record<FxKey, number>,
    perch: 0, landT: -10, beakV: 0,
    nextBlink: 0, blinkT: -1, doubleBlink: false,
    beh: null as IdleBehavior | null, behT: 0, behDir: 1, nextBeh: 0,
    nextTwitch: 0, twitchT: -1,
    keyT: -10, keySide: 1, tokT: -10, tokE: 0,
    tiltSide: 1, nextTiltFlip: 0, gestSide: 1, nextGest: 0,
    glitchUntil: -1, glitchX: 0,
  };
  const damp = (cur: number, target: number, k: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-k * dt));
  const v3a = new THREE.Vector3(), v3b = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

  return {
    pulse(kind) {
      if (kind === "key") {
        s.keyT = s.now;
        s.keySide *= -1;
      } else {
        s.tokT = s.now;
        s.tokE = Math.min(1, s.tokE + 0.35);
      }
    },

    update(state, dt, t, pointer, perched = false) {
      s.now = t;
      if (!s.init) {
        s.init = true;
        s.nextBlink = t + rand(0.8, 2);
        s.nextBeh = t + rand(3, 6);
        s.nextTwitch = t + rand(4, 8);
      }
      if (state !== s.prev) {
        s.prev = state;
        s.enterT = t;
        s.beh = null;
        s.nextBeh = t + rand(3, 6);
        s.nextTiltFlip = t + rand(2.5, 4);
        s.nextGest = t + rand(3.5, 5);
      }
      const e = t - s.enterT;
      const px = pointer?.x ?? 0, py = pointer?.y ?? 0;

      let follow = 1, yaw = 0, pitch = 0, roll = 0, headY = 0;
      let eyeX = 0, eyeY = 0, eyeS = 1, glyph: OwlGlyph = "slant";
      let hornSpread = 0, hornFwd = 0, twitch = 0;
      let botY = 0.06 + Math.sin(t * 1.7) * 0.035, tilt = 0, squash = 1, spin = 0;
      let wingL = 0, wingR = 0, fwdL = 0, fwdR = 0, flap = 0, flutter = 0;
      let energy = 1, rimI = 2, coreI = 2.2 + Math.sin(t * 1.8) * 0.9;
      let breatheAmt = 1, breatheF = 1.75;
      let dotSpeed = 1, dotStretch = 1, dotBright = 1;
      const fx: Record<FxKey, number> = { holo: 0, rings: 0, radar: 0, speed: 0, zzz: 0 };
      const perchTarget = perched && state !== "flying" ? 1 : 0;
      const isPerched = s.perch > 0.5;
      let beakV = 0;
      let forceBlink = false, glitchOn = false;

      switch (state) {
        case "idle": {
          energy = 0.6;
          if (!s.beh && t > s.nextBeh) {
            const r = Math.random();
            s.beh = r < 0.35 ? "glance" : r < 0.55 ? "yawn" : r < 0.8 ? "preen" : "stare";
            s.behT = t;
            s.behDir = Math.random() < 0.5 ? -1 : 1;
            if (s.beh === "stare") forceBlink = true;
          }
          if (s.beh) {
            const d = { glance: 1.6, yawn: 2.1, preen: 1.9, stare: 1.6 }[s.beh];
            const be = t - s.behT;
            const env = Math.sin(Math.PI * clamp01(be / d));
            if (be > d) { s.beh = null; s.nextBeh = t + rand(4, 8); }
            else if (s.beh === "glance") {
              follow = 0; yaw = s.behDir * 0.45 * env; roll = -s.behDir * 0.15 * env; eyeX = s.behDir * 0.12 * env;
            } else if (s.beh === "yawn") {
              follow = 0; pitch = -0.32 * env; hornSpread = 0.28 * env; squash = 1 + 0.045 * env;
              if (env > 0.25) glyph = "line";
            } else if (s.beh === "preen") {
              follow = 0; yaw = -0.75 * env; pitch = 0.35 * env;
              wingL = 0.3 * env + Math.sin(be * 18) * 0.06 * env; fwdL = 0.35 * env;
            } else {
              follow = 0; // stare: te mira directo
            }
          }
          if (s.twitchT < 0 && t > s.nextTwitch) s.twitchT = t;
          if (s.twitchT >= 0) {
            const te = t - s.twitchT;
            if (te < 0.5) twitch = Math.sin(te * 40) * 0.28 * (1 - te / 0.5);
            else { s.twitchT = -1; s.nextTwitch = t + rand(5, 11); }
          }
          break;
        }

        case "listening": {
          glyph = "round"; fx.rings = 1; follow = 0.4;
          if (t > s.nextTiltFlip) { s.tiltSide *= -1; s.nextTiltFlip = t + rand(2.5, 4.5); }
          roll = s.tiltSide * 0.5; yaw = s.tiltSide * 0.12 + Math.sin(t * 1.6) * 0.05; pitch = 0.12;
          hornFwd = 0.35; hornSpread = -0.06; tilt = 0.12; botY = 0.08 + Math.sin(t * 2.6) * 0.03;
          eyeY = -0.012; eyeS = 1.05;
          const ke = t - s.keyT;
          if (ke < 0.35) {
            const k = Math.sin((Math.PI * ke) / 0.35);
            pitch += 0.13 * k; eyeS += 0.1 * k; twitch = s.keySide * 0.22 * k;
          }
          coreI = 2.4 + Math.sin(t * 6.2) * 1.2;
          break;
        }

        case "reading": {
          glyph = "scan"; fx.holo = 1; follow = 0; energy = 0.85;
          // Posado, lee la tarjeta que tiene abajo: sin holograma, cabeza más baja
          const cyc = (t % 2.2) / 2.2, ret = cyc >= 0.78;
          const sweep = !ret ? -1 + 2 * (cyc / 0.78) : 1 - 2 * ((cyc - 0.78) / 0.22);
          eyeX = sweep * 0.07; eyeY = ret ? -0.02 : 0;
          yaw = sweep * 0.06; pitch = 0.4 + (ret ? 0.05 : 0);
          if (isPerched) { pitch += 0.15; }
          else { wingL = 0.28; wingR = 0.28; fwdL = 0.95; fwdR = 0.95; }
          botY = 0.05 + Math.sin(t * 1.4) * 0.025;
          coreI = 2 + Math.sin(t * 2.85) * 0.8;
          break;
        }

        case "speaking": {
          follow = 0.6; energy = 1.1;
          const fresh = t - s.tokT < 0.8;
          const v = fresh ? s.tokE : Math.abs(Math.sin(t * 11) * Math.sin(t * 7.3));
          rimI = 1.6 + v * 2.6; coreI = 2 + v * 2.4;
          pitch = -0.05 - v * 0.06; headY = v * 0.02; roll = Math.sin(t * 2.4) * 0.07; yaw = Math.sin(t * 1.3) * 0.08;
          hornSpread = Math.max(0, Math.sin(t * 4.8)) * 0.1;
          if (t > s.nextGest) { s.gestSide *= -1; s.nextGest = t + rand(3.5, 5); }
          const g = 0.55 + Math.sin(t * 3.1) * 0.18 + v * 0.1;
          if (s.gestSide > 0) { wingR = g; fwdR = 0.4; wingL = 0.05; } else { wingL = g; fwdL = 0.4; wingR = 0.05; }
          botY = 0.07 + Math.sin(t * 2.4) * 0.03;
          // El pico "habla": baja y sube con cada fragmento
          beakV = fresh ? v : Math.max(0, Math.sin(t * 13)) * Math.abs(Math.sin(t * 3.1));
          break;
        }

        case "flying": {
          energy = 1.2; eyeS = 0.5; follow = 0.3; fx.radar = 1; fx.speed = 1;
          eyeX = Math.sin(t * 4) * 0.05;
          if (e < 0.3) { botY = -0.12; squash = 0.88; flap = 0; }
          else { flap = 1; botY = 0.42 + Math.sin(t * 9) * 0.07; tilt = 0.18; }
          rimI = 2.6; coreI = 2.2 + Math.abs(Math.sin(t * 7)) * 2.4;
          dotSpeed = 2.8; dotStretch = 2.4; breatheAmt = 0;
          break;
        }

        case "success": {
          glyph = "happy"; energy = 1.3; follow = 0.5;
          if (isPerched) {
            botY = e < 0.5 ? Math.sin((Math.PI * e) / 0.5) * 0.35 : Math.abs(Math.sin(t * 5)) * 0.04;
          } else {
            spin = e < 0.9 ? TAU * easeOut(e / 0.9) : 0;
            botY = 0.12 + Math.abs(Math.sin(t * 5)) * 0.08;
          }
          flutter = 1; hornSpread = 0.2; rimI = 2.6; coreI = 3.2;
          break;
        }

        case "error": {
          glyph = "x"; energy = 0.9; follow = 0;
          const shake = Math.sin(e * 28) * 0.38 * Math.exp(-e * 3.2);
          const cyc = ((e - 1.4) % 3 + 3) % 3;
          const again = e > 1.4 && cyc < 0.6 ? Math.sin(cyc * 26) * 0.14 * Math.sin((Math.PI * cyc) / 0.6) : 0;
          yaw = shake + again; pitch = 0.18; roll = -0.08;
          squash = 0.95; botY = Math.sin(t * 1.4) * 0.015;
          wingL = -0.1; wingR = -0.1; hornSpread = 0.25; hornFwd = -0.2;
          if (s.glitchUntil < t && Math.random() < 0.07) { s.glitchUntil = t + rand(0.05, 0.16); s.glitchX = rand(-0.05, 0.05); }
          glitchOn = s.glitchUntil > t;
          if (glitchOn) { eyeX = s.glitchX; rimI = 0.3; energy = 0.35; } else rimI = 1.8;
          break;
        }

        case "sleeping": {
          glyph = "line"; energy = 0.22; follow = 0; fx.zzz = 1;
          pitch = 0.4; roll = 0.22; yaw = 0.1;
          botY = -0.02 + Math.sin(t * 1.2) * 0.045; breatheF = 1.2; breatheAmt = 1.6;
          hornSpread = 0.18; hornFwd = -0.15; rimI = 0.8; coreI = 0.9 + Math.sin(t * 1.2) * 0.4;
          dotSpeed = 0.4; dotBright = 0.4;
          break;
        }
      }

      // Posado: sin flotar (el cuerpo descansa sobre las garras)
      const wasPerched = s.perch;
      s.perch = damp(s.perch, perchTarget, 9, dt);
      if (wasPerched < 0.6 && s.perch >= 0.6 && perchTarget === 1) s.landT = t;
      if (perchTarget) {
        const hop = state === "success" && e < 0.5 ? botY : 0;
        botY = hop + Math.sin(t * 1.7) * 0.004;
        if (state === "sleeping") botY = -0.01;
      }
      const le = t - s.landT;
      if (le < 0.35) squash *= 1 - 0.09 * Math.sin((Math.PI * le) / 0.35);

      yaw += px * 0.3 * follow;
      pitch += -py * 0.16 * follow;
      eyeX += px * 0.05 * follow;
      eyeY += py * 0.025 * follow;

      const k = 7;
      s.yaw = damp(s.yaw, yaw, state === "error" && e < 1.5 ? 30 : k, dt);
      s.pitch = damp(s.pitch, pitch, k, dt);
      s.roll = damp(s.roll, roll, 6, dt);
      s.headY = damp(s.headY, headY, 12, dt);
      s.eyeX = damp(s.eyeX, eyeX, glitchOn ? 60 : 10, dt);
      s.eyeY = damp(s.eyeY, eyeY, 10, dt);
      s.eyeS = damp(s.eyeS, eyeS, 12, dt);
      s.hornSpread = damp(s.hornSpread, hornSpread, 10, dt);
      s.hornFwd = damp(s.hornFwd, hornFwd, 8, dt);
      s.botY = damp(s.botY, botY, state === "flying" && e < 0.3 ? 14 : 5, dt);
      s.tilt = damp(s.tilt, tilt, 5, dt);
      s.squash = damp(s.squash, squash, 12, dt);
      s.wingL = damp(s.wingL, wingL, 7, dt);
      s.wingR = damp(s.wingR, wingR, 7, dt);
      s.fwdL = damp(s.fwdL, fwdL, 6, dt);
      s.fwdR = damp(s.fwdR, fwdR, 6, dt);
      s.flap = damp(s.flap, flap, 6, dt);
      s.energy = damp(s.energy, energy, glitchOn ? 60 : 4, dt);
      s.rim = damp(s.rim, rimI, glitchOn ? 60 : 18, dt);
      s.core = damp(s.core, coreI, 10, dt);
      s.tokE = damp(s.tokE, 0, 3, dt);
      (Object.keys(s.fx) as FxKey[]).forEach((key) => (s.fx[key] = damp(s.fx[key], fx[key], 8, dt)));

      // Parpadeo
      let blink = 1;
      if (forceBlink) { s.blinkT = t; s.doubleBlink = true; }
      else if (s.blinkT < 0 && t > s.nextBlink) { s.blinkT = t; s.doubleBlink = Math.random() < 0.22; }
      if (s.blinkT >= 0) {
        const be = t - s.blinkT, d = 0.15, gap = 0.08;
        if (be < d) blink = 1 - Math.sin((Math.PI * be) / d) * 0.92;
        else if (s.doubleBlink && be > d + gap && be < 2 * d + gap) blink = 1 - Math.sin((Math.PI * (be - d - gap)) / d) * 0.92;
        else if (be >= (s.doubleBlink ? 2 * d + gap : d)) {
          s.blinkT = -1;
          const [a, b] = BLINK_GAP[state];
          s.nextBlink = t + rand(a, b);
        }
      }

      // Cabeza y ojos
      p.head.rotation.set(s.pitch, s.yaw, s.roll);
      p.head.position.y = p.base.headY + s.headY;
      p.eyes.position.set(s.eyeX, s.eyeY, 0);
      for (const g of GLYPHS) {
        s.gw[g] = damp(s.gw[g], g === glyph ? 1 : 0, 16, dt);
        const { group, pivots } = p.glyphs[g];
        group.visible = s.gw[g] > 0.02;
        // El cambio de ojos se hace sobre el centro de cada ojo (pivote), no
        // sobre el grupo: su origen es el cuello y los ojos "bajaban".
        group.scale.y = 1;
        const b = BLINKABLE.includes(g) ? blink : 1;
        pivots.forEach((pv) => (pv.scale.y = Math.max(0.001, s.gw[g]) * Math.max(0.05, s.eyeS * b)));
      }
      s.beakV = damp(s.beakV, beakV, 22, dt);
      p.beak.position.y = p.base.beakY - 0.05 * s.beakV;
      p.beak.rotation.x = -0.35 - 0.28 * s.beakV;
      p.hornL.rotation.set(s.hornFwd, 0, s.hornSpread);
      p.hornR.rotation.set(s.hornFwd, 0, -s.hornSpread + twitch);

      // Cuerpo
      const br = ((Math.sin(t * breatheF) + 1) / 2) * breatheAmt;
      p.bot.position.y = s.botY;
      p.bot.rotation.set(s.tilt, spin, 0);
      p.bot.scale.set(1 + 0.012 * br, (1 + 0.022 * br) * s.squash, 1 + 0.012 * br);

      // Alas
      const beat = Math.sin(t * 14);
      const flapAng = s.flap * (1.0 + beat * 0.55);
      const flut = flutter * (0.3 + Math.sin(t * 12) * 0.15);
      const idleSway = (1 - s.flap) * Math.sin(t * 1.75) * 0.03;
      p.wingL.rotation.set(0, s.fwdL, -(s.wingL + flapAng + flut + idleSway));
      p.wingR.rotation.set(0, -s.fwdR, s.wingR + flapAng + flut + idleSway);

      // Brillos
      p.mats.red.forEach((m) => (m.emissiveIntensity = (m.userData.base as number) * s.energy));
      p.mats.rim.emissiveIntensity = s.rim * s.energy;
      p.mats.core.emissiveIntensity = s.core * Math.max(0.35, s.energy);
      p.talons.visible = s.perch > 0.02;
      p.talons.scale.setScalar(Math.max(0.001, s.perch));
      const hover = 1 - s.perch;
      p.dots.forEach((d, i) => {
        d.visible = hover > 0.03;
        const v = (Math.sin(t * dotSpeed * 3.9 - i * 0.8) + 1) / 2;
        const sc = (0.75 + 0.45 * v) * hover;
        d.scale.set(sc, sc * (1 + (dotStretch - 1) * s.fx.speed), sc);
        d.position.y = p.base.dotsY[i] - v * 0.05;
        d.rotation.y = t * (0.8 + dotSpeed * 0.6) + i;
        p.mats.dots[i].emissiveIntensity = (0.5 + 2 * v) * dotBright;
      });

      /* Efectos */
      const F = s.fx;
      // Posado también se ve el recuadro con renglones (más chico, frente al pecho).
      const holoW = F.holo * (1 - 0.35 * s.perch);
      p.fx.holo.visible = holoW > 0.02;
      p.fx.beam.visible = F.holo > 0.05;
      if (p.fx.holo.visible) {
        p.fx.holo.scale.setScalar(Math.max(0.001, holoW * 1.35));
        p.fx.holoFill.opacity = 0.14 * F.holo;
        const HH = 0.82;
        p.fx.holoLines.forEach((L, i) => {
          let y = p.base.holoY[i] + ((t * 0.12) % 0.12);
          if (y > HH / 2 - 0.08) y -= 0.72;
          L.position.y = y;
          const edge = Math.min(1, (HH / 2 - 0.08 - y) / 0.1, (y + HH / 2 - 0.06) / 0.1);
          L.scale.x = Math.max(0.001, edge);
        });
      }
      if (p.fx.beam.visible) {
        p.root.updateMatrixWorld(true);
        // Centro del visor = punto medio entre los dos ojos
        p.glyphs.scan.pivots[0].getWorldPosition(v3a);
        p.glyphs.scan.pivots[1].getWorldPosition(dir);
        v3a.add(dir).multiplyScalar(0.5);
        p.fx.holo.getWorldPosition(v3b);
        p.root.worldToLocal(v3a);
        p.root.worldToLocal(v3b);
        // Posado: el haz apunta a la tarjeta, debajo de las garras
        v3b.lerp(dir.set(0, OWL_GRIP_Y - 0.55, 0.9), s.perch);
        dir.copy(v3a).sub(v3b);
        const len = dir.length();
        p.fx.beam.position.copy(v3a).add(v3b).multiplyScalar(0.5);
        p.fx.beam.quaternion.setFromUnitVectors(up, dir.normalize());
        p.fx.beam.scale.set(F.holo, len, F.holo);
        p.fx.beamMat.opacity = 0.2 * F.holo * (0.7 + 0.3 * Math.sin(t * 6));
      }
      p.fx.rings.forEach((r, i) => {
        r.visible = F.rings > 0.02;
        if (!r.visible) return;
        const ph = (t * 0.8 + i / 3) % 1;
        r.scale.setScalar(1.75 - 0.85 * ph);
        (r.material as THREE.MeshBasicMaterial).opacity = Math.sin(Math.PI * ph) * 0.28 * F.rings;
      });
      p.fx.radar.visible = F.radar > 0.02;
      if (p.fx.radar.visible) {
        p.fx.radar.scale.setScalar(Math.max(0.001, 0.6 + 0.4 * F.radar));
        p.fx.radarArc.rotation.z = t * 4.5;
        p.fx.radarMat.opacity = 0.25 * F.radar;
        (p.fx.radarArc.material as THREE.MeshBasicMaterial).opacity = 0.95 * F.radar;
      }
      p.fx.speed.visible = F.speed > 0.02;
      if (p.fx.speed.visible) {
        p.fx.speedMat.opacity = 0.3 * F.speed;
        p.fx.speed.children.forEach((sl, i) => {
          sl.position.y = 2.4 - ((((t * 5.5 + i * 0.61) % 4.8) + 4.8) % 4.8);
        });
      }
      p.fx.glitch.visible = glitchOn;
      const burstOn = state === "success" && e < 1.0;
      p.fx.burst.visible = burstOn;
      if (burstOn) {
        const k2 = easeOut(e);
        p.fx.burstRing.scale.setScalar(0.3 + 2.6 * k2);
        (p.fx.burstRing.material as THREE.MeshBasicMaterial).opacity = (1 - e) * 0.8;
        p.fx.burstParts.forEach((m) => {
          m.position.copy(m.userData.dir as THREE.Vector3).multiplyScalar(0.3 + 2.2 * k2);
          m.rotation.z = t * 6;
          (m.material as THREE.MeshBasicMaterial).opacity = 1 - e;
        });
      }
      p.fx.zzz.forEach((z, i) => {
        z.visible = F.zzz > 0.02;
        if (!z.visible) return;
        const ph = (t * 0.33 + i / 3) % 1;
        z.position.set(0.75 + ph * 0.5 + Math.sin(ph * 6) * 0.06, 1.75 + ph * 1.1, 0.4);
        z.scale.setScalar(0.4 + ph * 0.8);
        (z.userData.mat as THREE.MeshBasicMaterial).opacity = Math.sin(Math.PI * ph) * 0.9 * F.zzz;
      });
    },
  };
}

/* ------------------------------------------------------------------ */
/* Escena lista para montar                                            */
/* ------------------------------------------------------------------ */

export function createOwlLights(colors: Partial<OwlColors> = {}): THREE.Group {
  const c = { ...DEFAULT_OWL_COLORS, ...colors };
  const g = new THREE.Group();
  g.name = "owl-lights";
  g.add(new THREE.HemisphereLight(0xffffff, 0x220a0e, 0.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(3, 4, 6);
  const rimA = new THREE.DirectionalLight(c.glow, 2.6);
  rimA.position.set(-4, 2, -4);
  const rimB = new THREE.DirectionalLight(c.glow, 2);
  rimB.position.set(4, -1, -3);
  g.add(key, rimA, rimB);
  return g;
}

/** Recupera la transparencia después del bloom: alfa = max(alfa original, brillo). */
const AlphaFromGlowShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, tOrig: { value: null as THREE.Texture | null } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform sampler2D tOrig; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float a0 = texture2D(tOrig, vUv).a;
      float g = max(c.r, max(c.g, c.b));
      // El brillo muy débil se vuelve transparente (evita el "recuadro" sobre fondos claros)
      float k = smoothstep(0.04, 0.32, g);
      // y se desvanece hacia los bordes del canvas
      vec2 e = smoothstep(vec2(0.0), vec2(0.14), vUv) * smoothstep(vec2(1.0), vec2(0.86), vUv);
      k *= e.x * e.y;
      vec3 glowRgb = c.rgb * k;
      gl_FragColor = vec4(mix(glowRgb, c.rgb, a0), clamp(max(a0, g * k), 0.0, 1.0));
    }`,
};

export interface WyrdOwlSceneOptions {
  colors?: Partial<OwlColors>;
  /** Brillo neón (bloom). Funciona con o sin fondo. Default: true */
  glow?: boolean;
  /** Color de fondo; null = transparente (para flotar sobre la UI). Default: null */
  background?: string | null;
  /** La cabeza sigue al cursor (en los estados donde tiene sentido). Default: true */
  followPointer?: boolean;
  /** Tope de pixel ratio. Default: 2 */
  maxPixelRatio?: number;
}

export class WyrdOwlScene {
  readonly canvas: HTMLCanvasElement;
  readonly owl: OwlParts;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private composer?: EffectComposer;
  private env: THREE.Texture;
  private anim: OwlAnimator;
  private state: OwlState = "idle";
  private clock = new THREE.Clock();
  private pointer = { x: 0, y: 0 };
  private raf = 0;
  private onScreen = true;
  private reduce: boolean;
  private ro: ResizeObserver;
  private io?: IntersectionObserver;
  private followPointer: boolean;
  private perched = false;
  private active = true;
  private foot = { x: 0, y: 0 };
  private container: HTMLElement;

  constructor(container: HTMLElement, opts: WyrdOwlSceneOptions = {}) {
    this.container = container;
    const bg = opts.background ?? null;
    const glow = opts.glow ?? true;
    this.followPointer = opts.followPointer ?? true;
    this.reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio ?? 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // fondo exacto, rojos saturados tipo neón
    this.renderer.setClearColor(0x000000, 0);
    if (bg) this.scene.background = new THREE.Color(bg);

    this.canvas = this.renderer.domElement;
    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    container.appendChild(this.canvas);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.env;

    this.scene.add(createOwlLights(opts.colors));
    this.owl = buildWyrdOwl(opts.colors);
    this.scene.add(this.owl.root);
    this.anim = createOwlAnimator(this.owl);

    if (glow) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      const save = new SavePass();
      this.composer.addPass(save);
      const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0, 0.3);
      // Halo pegado a las luces (casi sin peso en los mips grandes)
      bloom.compositeMaterial.uniforms["bloomFactors"].value = [1.0, 0.75, 0.3, 0.08, 0.02];
      this.composer.addPass(bloom);
      this.composer.addPass(new OutputPass());
      const alpha = new ShaderPass(AlphaFromGlowShader);
      alpha.uniforms["tOrig"].value = save.renderTarget.texture;
      this.composer.addPass(alpha);
    }

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    if (typeof IntersectionObserver !== "undefined") {
      this.io = new IntersectionObserver(([en]) => { this.onScreen = en.isIntersecting; });
      this.io.observe(container);
    }
    window.addEventListener("pointermove", this.onPointer, { passive: true });
    this.resize();
    this.loop();
  }

  setState(state: OwlState) {
    this.state = state;
    if (this.reduce) this.renderFrame(1, 0);
  }

  /** Posado: saca garras y se apoya en la línea de agarre (ver getFootPoint). */
  setPerched(perched: boolean) {
    this.perched = perched;
    if (this.reduce) this.renderFrame(1, 0);
  }

  /** Pausa el render (p. ej. durante el peek). */
  setActive(active: boolean) {
    this.active = active;
  }

  /** Punto de agarre (px CSS dentro del canvas): ahí debe quedar el borde del elemento. */
  getFootPoint() {
    return { ...this.foot };
  }

  /** "key" por cada tecla mientras escucha; "token" por cada fragmento del stream mientras responde. */
  pulse(kind: OwlPulse) {
    this.anim.pulse(kind);
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const span = 5.8; // cabe con alas abiertas, Zzz y radar
    const d = Math.max(span / 2 / Math.tan(vFov / 2), span / 2 / Math.tan(vFov / 2) / this.camera.aspect);
    this.camera.position.set(0, 0.55, d);
    this.camera.lookAt(0, 0.2, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3(0, OWL_GRIP_Y, 0.1).project(this.camera);
    this.foot = { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
    if (this.reduce) this.renderFrame(1, 0);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io?.disconnect();
    window.removeEventListener("pointermove", this.onPointer);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.env.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  private onPointer = (ev: PointerEvent) => {
    if (!this.followPointer) return;
    const r = this.canvas.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const cl = (v: number) => Math.max(-1, Math.min(1, v));
    this.pointer.x = cl((ev.clientX - cx) / (window.innerWidth / 2));
    this.pointer.y = cl(-(ev.clientY - cy) / (window.innerHeight / 2));
  };

  private renderFrame(dt: number, t: number) {
    this.anim.update(this.state, dt, t, this.pointer, this.perched);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.reduce || !this.active || !this.onScreen || document.hidden) return;
    this.renderFrame(dt, this.clock.elapsedTime);
  };
}

/* ------------------------------------------------------------------ */
/* Percha: el búho flotando sobre la UI, agarrado de un elemento        */
/* ------------------------------------------------------------------ */

export type PerchAlign = "left" | "center" | "right";

export interface WyrdOwlPerchOptions extends Omit<WyrdOwlSceneOptions, "background"> {
  /** Lado del cuadro del búho en px. Default: 150 */
  size?: number;
  /** Dónde se agarra sobre el borde superior del ancla. Default: "right" */
  align?: PerchAlign;
  /** Distancia a la esquina cuando align es left/right (px). Default: 44 */
  inset?: number;
  zIndex?: number;
  /** Dónde se monta la capa. Default: document.body */
  parent?: HTMLElement;
}

/**
 * Una sola capa para toda la app. Le pasas un ancla (la tarjeta de turno o la barra)
 * y el búho se agarra de su borde superior:
 *  - si el borde se mueve poco (la tarjeta crece), lo sigue;
 *  - si cambia el ancla o el borde salta, vuela en arco hasta el nuevo sitio y aterriza;
 *  - en "flying" se suelta y flota sobre el borde;
 *  - setVisible(false) lo esconde (peek) y pausa el render.
 */
export class WyrdOwlPerch {
  readonly scene: WyrdOwlScene;
  private el: HTMLDivElement;
  private inner: HTMLDivElement;
  private anchor: HTMLElement | null = null;
  private state: OwlState = "idle";
  private align: PerchAlign;
  private inset: number;
  private pos = { x: 0, y: 0 };
  private placed = false;
  private flight: { from: { x: number; y: number }; t0: number; dur: number } | null = null;
  private visible = true;
  private raf = 0;
  private last = 0;
  private yaw = 0;
  private reduce: boolean;

  constructor(opts: WyrdOwlPerchOptions = {}) {
    const size = opts.size ?? 150;
    this.align = opts.align ?? "right";
    this.inset = opts.inset ?? 44;
    this.reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.el = document.createElement("div");
    Object.assign(this.el.style, {
      position: "fixed", left: "0", top: "0", width: `${size}px`, height: `${size}px`,
      pointerEvents: "none", zIndex: String(opts.zIndex ?? 60), willChange: "transform",
    });
    this.inner = document.createElement("div");
    Object.assign(this.inner.style, {
      width: "100%", height: "100%",
      // Mismo ritmo que el desvanecido del chat (.75s ease, 8px): aparece y se va con él.
      transition: "opacity .75s ease, transform .75s ease",
      opacity: "0",
      transform: "translateY(8px)",
      transformOrigin: "50% 85%",
    });
    this.el.appendChild(this.inner);
    (opts.parent ?? document.body).appendChild(this.el);

    this.scene = new WyrdOwlScene(this.inner, { ...opts, background: null, maxPixelRatio: opts.maxPixelRatio ?? 2 });
    this.scene.setPerched(true);
    this.el.style.visibility = "hidden";
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Elemento del que se agarra (tarjeta de turno, o la barra si no hay tarjeta). */
  setAnchor(anchor: HTMLElement | null, align?: PerchAlign) {
    const changed = anchor !== this.anchor || (align && align !== this.align);
    if (align) this.align = align;
    this.anchor = anchor;
    if (changed && this.placed && anchor && !this.reduce) this.startFlight();
  }

  setState(state: OwlState) {
    this.state = state;
    if (!this.flight) {
      this.scene.setState(state);
      this.scene.setPerched(state !== "flying");
    }
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    // Un cuadro de espera: al montarse visible, el navegador debe pintar antes
    // la opacidad 0 para que haya fundido de entrada.
    requestAnimationFrame(() => {
      if (this.visible !== visible) return;
      this.inner.style.opacity = visible ? "1" : "0";
      this.inner.style.transform = visible ? "none" : "translateY(8px)";
    });
    if (visible) this.scene.setActive(true);
    else window.setTimeout(() => { if (!this.visible) this.scene.setActive(false); }, 800);
  }

  pulse(kind: OwlPulse) {
    this.scene.pulse(kind);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.scene.dispose();
    this.el.remove();
  }

  private target() {
    if (!this.anchor || !this.anchor.isConnected) return null;
    const r = this.anchor.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    const x = this.align === "center" ? r.left + r.width / 2
      : this.align === "left" ? r.left + this.inset
      : r.right - this.inset;
    return { x, y: r.top };
  }

  private startFlight() {
    this.flight = { from: { ...this.pos }, t0: performance.now(), dur: 0 };
    this.scene.setState("flying");
    this.scene.setPerched(false);
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min((now - (this.last || now)) / 1000, 0.05);
    this.last = now;
    const tgt = this.target();
    if (!tgt) { this.el.style.visibility = "hidden"; return; }
    this.el.style.visibility = "visible";

    if (!this.placed) { this.pos = { ...tgt }; this.placed = true; }

    if (this.flight) {
      const f = this.flight;
      const dist = Math.hypot(tgt.x - f.from.x, tgt.y - f.from.y);
      if (!f.dur) f.dur = Math.min(1100, 520 + dist * 1.1);
      const k = clamp01((now - f.t0) / f.dur);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const arc = Math.min(140, 50 + dist * 0.35);
      this.pos.x = f.from.x + (tgt.x - f.from.x) * e;
      this.pos.y = f.from.y + (tgt.y - f.from.y) * e - arc * Math.sin(Math.PI * k);
      if (k >= 1) {
        this.flight = null;
        this.scene.setState(this.state);
        this.scene.setPerched(this.state !== "flying");
      }
    } else {
      const jump = Math.hypot(tgt.x - this.pos.x, tgt.y - this.pos.y);
      if (jump > 160 && !this.reduce) this.startFlight();
      else {
        const a = 1 - Math.exp(-16 * dt);
        this.pos.x += (tgt.x - this.pos.x) * a;
        this.pos.y += (tgt.y - this.pos.y) * a;
      }
    }

    // De lado en las esquinas: mira hacia el centro de la pantalla
    const yawT = this.align === "right" ? -0.3 : this.align === "left" ? 0.3 : 0;
    this.yaw += (yawT - this.yaw) * (1 - Math.exp(-6 * dt));
    this.scene.owl.root.rotation.y = this.yaw;

    const foot = this.scene.getFootPoint();
    this.el.style.transform = `translate3d(${(this.pos.x - foot.x).toFixed(1)}px, ${(this.pos.y - foot.y).toFixed(1)}px, 0)`;
  };
}
