/**
 * Artificial-life sim for the hero: tiny fish schools and the sharks that hunt them.
 *
 * Fish: Reynolds boids (separation / alignment / cohesion) in Couzin-style
 * zones, with a blind spot behind each fish. Alarm spreads from fish to fish
 * through the school (a "wave of agitation"), so a whole school bolts even
 * when only its edge can see the shark. Fleeing fish break sideways around the
 * shark's path, which gives the fountain effect seen in real bait balls.
 *
 * Sharks: Reynolds steering (wander + pursuit + separation) on a
 * follow-the-leader spine. Hunger builds over time and drops when they eat.
 * They prefer fish in sparse spots, since dense schools confuse predators,
 * so stragglers get picked off. Eaten fish come back later as new schools
 * swimming in from the edges, which keeps the population steady.
 */
import { angleDiff, clamp, current, rand, randInt, TAU } from "./math";
import { random, randomSeed, seedFromUrl, setSeed } from "./rng";
import { pickSpecies, SPECIES } from "./species";
import { pageParams } from "./params";

export const SHARK_NODES = 20;

/**
 * ?bare=1 — the battlefield: open water and one species. The page hides its own
 * chrome; the world also drops the small schools and, unless the URL names a
 * mix, starts on the squid.
 */
const BARE = pageParams().get("bare") === "1";

/** ?fish=0 — no small-fish schools, just the big animals on open water. */
const FISH_OFF = BARE || pageParams().get("fish") === "0";

export type SharkKind =
  | "classic" | "hammerhead" | "zebra" | "tiger" | "mako" | "thresher" | "nurse" | "whaleshark"
  | "manta" | "stingray" | "sawshark"
  // Drifters: cephalopods and jellyfish, drawn from the prototype lab.
  | "squid" | "jelly";

/** Species length multiplier at the same spec/stage; whale sharks dwarf the rest. */
/** Drawing scale: affects the rendered length only. */
const KIND_DRAW: Record<SharkKind, number> = {
  classic: 1,
  hammerhead: 1,
  zebra: 1,
  tiger: 1,
  mako: 1,
  thresher: 1,
  nurse: 1,
  whaleshark: 3,
  manta: 0.7,
  stingray: 0.65,
  sawshark: 1,
  squid: 0.62,
  jelly: 0.66,
};

/** Actual size factor: affects volume occupancy only. */
const KIND_ACTUAL: Record<SharkKind, number> = {
  classic: 1,
  hammerhead: 1,
  zebra: 1,
  tiger: 1,
  mako: 1,
  thresher: 1,
  nurse: 1,
  whaleshark: 2,
  manta: 1,
  stingray: 1,
  sawshark: 1,
  squid: 0.55,
  jelly: 0.55,
};

/** Which sharks to put in the water; size is relative to the biggest. */
export type SharkSpec = { kind: SharkKind; size: number };

// The landing hero: four of the same shark at different depths.
const DEFAULT_SHARKS: SharkSpec[] = [
  { kind: "classic", size: 1 },
  { kind: "classic", size: 0.7 },
  { kind: "classic", size: 0.84 },
  { kind: "classic", size: 0.77 },
];

export interface Fish {
  x: number;
  y: number;
  vx: number;
  vy: number;
  species: number;
  /** 0 calm → 1 panicking. Spreads to neighbours. */
  alarm: number;
  alive: boolean;
  respawnAt: number;
  /** Tail-beat phase. */
  phase: number;
  /** Smoothed angular velocity (rad/s); hard turns flash silver. */
  turn: number;
  /** 0.55 far → 1 near. */
  depth: number;
  /** Rotation sense shared by a school when it mills into a bait ball. */
  millDir: 1 | -1;
}

export interface Shark {
  id: number;
  kind: SharkKind;
  length: number;
  /** Spine positions, snout first: [x0, y0, x1, y1, ...]. */
  nodes: Float32Array;
  heading: number;
  speed: number;
  /** Tail-beat phase; drives the body wave in the renderer. */
  phase: number;
  /** 摆尾幅度 0–1（默认 1）。设置页两侧在变形前会把它收到 0，把鱼摆直。 */
  swimScale?: number;
  /** Smoothed angular velocity (rad/s); the shark banks its fins into turns. */
  turn: number;
  hunger: number;
  wander: number;
  orbitDir: 1 | -1;
  orbitRadius: number;
  target: Fish | null;
  retargetAt: number;
  /** 0 far / dim → 1 near / bright. */
  depth: number;
  /** Reference-sheet mode: no swimming, no body wave. */
  still?: boolean;
  /** Life stage 0..5: juvenile, subadult, young adult, adult, old, mega. */
  stage: number;
  /** Stage-specific cruise multiplier. */
  stageSpeed: number;
  /** Set once the head leaves the frame, so the exit roll happens once per crossing. */
  exitRolled: boolean;
  /** True for a small companion following a mega/old adult; exempt from volume and caps. */
  companion?: boolean;
  /** Leader id for a companion. */
  leaderId?: number;
  /** 0/1 so two companions start on opposite sides and swap over time. */
  companionIndex?: number;
}

/** One circle of the body capsule used for overlap avoidance. */
interface BodyCircle {
  x: number;
  y: number;
  r: number;
}

/** Juveniles are quick and twitchy; mega adults cruise heavily. One notch slower overall. */
const STAGE_SPEED = [1.25, 1.12, 1.0, 0.9, 0.75, 0.62];

/** Spawn weights per stage. Volume is separate: 2 / 2.5 / 3 / 5 / 10. ?stages=0.7,1,1.2,1,0.3 */
const STAGES_PARAM = pageParams().get("stages");
const STAGE_WEIGHTS = (() => {
  const raw = STAGES_PARAM?.split(",").map(Number);
  if (raw && raw.length === 5 && raw.every((n) => Number.isFinite(n) && n >= 0)) {
    if (raw.reduce((a, b) => a + b, 0) > 0) return raw;
  }
  return [0.7, 1, 1.2, 1, 0.3];
})();
/** Drawing length per stage, adult = 1.0 (independent of p). */
const STAGE_SCALE = [0.5, 0.75, 1, 1.25, 1.5];

/** Volume cost per stage (the same p values). */
const STAGE_VOLUME = [2, 2.5, 3, 5, 10];

/** One shark's volume at a given stage, including its species' actual factor. */
const volumeCost = (kind: SharkKind, stage: number) =>
  STAGE_VOLUME[Math.max(1, stage) - 1] * (KIND_ACTUAL[kind] ?? 1);

/** Volume to reserve for the companions a leader would bring (half cost each). */
const companionReserve = (kind: SharkKind, stage: number) => {
  const actual = KIND_ACTUAL[kind] ?? 1;
  if (stage === 5) return 2 * (2.5 * actual * 0.5);
  if (stage === 4) return 2 * actual * 0.5;
  return 0;
};

/** Capacity in volume units. ?volume=20 */
const VOLUME_PARAM = pageParams().get("volume");
const MAX_VOLUME = VOLUME_PARAM === null ? 20 : clamp(Number(VOLUME_PARAM) || 0, 1, 100);
/** Lower bound tracks half the capacity. */
const MIN_VOLUME = MAX_VOLUME / 2;

/** Max sharks of any one species on screen. ?same=2 */
const SAME_PARAM = pageParams().get("same");
const SAME_SPECIES_MAX = SAME_PARAM === null ? 2 : Math.max(1, Math.floor(Number(SAME_PARAM) || 0));

/** Per-stage caps: juvenile ≤2, young ≤3, mega ≤1. */
const stageCap = (i: number) => (i === 0 ? 2 : i === 1 ? 3 : i === 4 ? 1 : Infinity);

/**
 * Body-overlap avoidance. 0 = off, 1 = body capsule (default), 2 = body + a
 * per-species fin margin. ?avoid=0|1|2 (also off|body|full).
 */
export type AvoidMode = 0 | 1 | 2;
const AVOID_PARAM = pageParams().get("avoid");
const AVOID_DEFAULT: AvoidMode = (() => {
  const s = AVOID_PARAM?.trim().toLowerCase();
  if (s === "0" || s === "off" || s === "none") return 0;
  if (s === "2" || s === "full" || s === "strict") return 2;
  return 1;
})();

/**
 * Five body-circle radii along the spine (fraction of length), snout → tail.
 * Sampled from renderer.ts halfWidth() × 0.86 at the same s values as AVOID_S.
 * Manta/stingray circles cover the wing disc; hammerhead includes the cephalofoil.
 */
const BODY_RADII: Record<SharkKind, readonly number[]> = {
  classic: [0.073, 0.091, 0.065, 0.038, 0.018],
  hammerhead: [0.12, 0.12, 0.061, 0.036, 0.017],
  tiger: [0.083, 0.098, 0.07, 0.041, 0.018],
  zebra: [0.065, 0.086, 0.039, 0.024, 0.022],
  mako: [0.054, 0.084, 0.06, 0.032, 0.014],
  thresher: [0.061, 0.054, 0.012, 0.013, 0.01],
  nurse: [0.074, 0.09, 0.061, 0.03, 0.027],
  whaleshark: [0.122, 0.121, 0.087, 0.053, 0.025],
  manta: [0.196, 0.421, 0.159, 0.013, 0.01],
  stingray: [0.218, 0.292, 0.247, 0.024, 0.014],
  sawshark: [0.01, 0.028, 0.051, 0.034, 0.02],
  // Squid: the mantle, then the arm crown trailing behind.
  squid: [0.012, 0.07, 0.1, 0.07, 0.05],
  // Jellyfish: the bell disc, then the oral arms and curtain.
  jelly: [0.14, 0.22, 0.2, 0.08, 0.05],
};
const AVOID_S = [0.1, 0.28, 0.46, 0.64, 0.82];
/** Look-ahead horizons (seconds) for the pair-caution test; hoisted so the
 *  per-pair loop does not allocate a fresh array on every frame. */
const AVOID_AHEAD = [0, 0.7];
/** Match renderer.ts stage bulk: [0.9, 0.95, 1, 1, 1.06, 1.1]. */
const STAGE_BULK = [0.9, 0.95, 1, 1, 1.06, 1.1];
const MEGA_BULK = 1.1;
/** Small safety pad for the body mode, so contact is avoided before the cells touch. */
const AVOID_PAD = 0.008;
/** Extra radius for ?avoid=full, as a fraction of length. */
const FIN_MARGIN: Record<SharkKind, number> = {
  classic: 0.05,
  hammerhead: 0.04,
  tiger: 0.05,
  zebra: 0.05,
  mako: 0.05,
  thresher: 0.05,
  nurse: 0.05,
  whaleshark: 0.06,
  manta: 0.015,
  stingray: 0.015,
  sawshark: 0.04,
  squid: 0.12,
  jelly: 0.14,
};

/** Weighted stage that fits volume and the per-stage caps. */
function pickStageWithin(budget: number, kind: SharkKind, counts: number[]): number {
  const fits = (i: number) =>
    volumeCost(kind, i + 1) <= budget && (counts[i] ?? 0) < stageCap(i);
  let total = 0;
  for (let i = 0; i < STAGE_VOLUME.length; i++) if (fits(i)) total += STAGE_WEIGHTS[i];
  if (total <= 0) return 0;
  let r = random() * total;
  for (let i = 0; i < STAGE_VOLUME.length; i++) {
    if (!fits(i)) continue;
    r -= STAGE_WEIGHTS[i];
    if (r <= 0) return i + 1;
  }
  return 0;
}

/** Species for live spawns (same seven as the chart rows). */
const LIVE_KINDS: SharkKind[] = [
  "classic", "hammerhead", "tiger", "zebra", "mako", "thresher", "nurse", "whaleshark",
  "manta", "stingray", "sawshark", "squid", "jelly",
];

/**
 * 鱿鱼 / 水母暂时不上场（?bare=1 也不放）。恢复时把这里改回
 * `BARE || (kind !== "squid" && kind !== "jelly")` 即可。
 */
const canSpawn = (kind: SharkKind) => kind !== "squid" && kind !== "jelly";

/** Species weights, equal by default. ?species=1,1,1,1,1,1,1 */
const SPECIES_PARAM = pageParams().get("species");
const SPECIES_WEIGHTS = (() => {
  const raw = SPECIES_PARAM?.split(",").map(Number);
  // A species named in the URL always wins — the battlefield's buttons write
  // this vector, and short-circuiting to the default made every choice spawn a
  // squid. The default only applies when the URL names nothing.
  if (raw && raw.length === LIVE_KINDS.length && raw.every((n) => Number.isFinite(n) && n >= 0)) {
    if (raw.reduce((a, b) => a + b, 0) > 0) return raw;
  }
  if (BARE) return LIVE_KINDS.map((k) => (k === "squid" ? 1 : 0));
  return LIVE_KINDS.map((k) =>
    k === "classic" || k === "hammerhead" ? 2.5 : k === "manta" ? 2 : k === "whaleshark" ? 0.5 : 1,
  );
})();
const SPECIES_WEIGHT_SUM = SPECIES_WEIGHTS.reduce((a, b) => a + b, 0);

/** Weighted species pick from the seven-species pool. */
function pickKind(): SharkKind {
  let total = 0;
  for (let i = 0; i < LIVE_KINDS.length; i++) {
    if (canSpawn(LIVE_KINDS[i])) total += SPECIES_WEIGHTS[i];
  }
  if (total <= 0) return LIVE_KINDS[0];
  let r = random() * total;
  for (let i = 0; i < LIVE_KINDS.length; i++) {
    if (!canSpawn(LIVE_KINDS[i])) continue;
    r -= SPECIES_WEIGHTS[i];
    if (r <= 0) return LIVE_KINDS[i];
  }
  return LIVE_KINDS[0];
}

/** Weighted species pick that skips species already at the per-species cap. */
function pickKindUnderCap(counts: Map<SharkKind, number>): SharkKind | null {
  let total = 0;
  for (let i = 0; i < LIVE_KINDS.length; i++) {
    if (!canSpawn(LIVE_KINDS[i])) continue;
    if ((counts.get(LIVE_KINDS[i]) ?? 0) < SAME_SPECIES_MAX) total += SPECIES_WEIGHTS[i];
  }
  if (total <= 0) return null;
  let r = random() * total;
  for (let i = 0; i < LIVE_KINDS.length; i++) {
    const kind = LIVE_KINDS[i];
    if (!canSpawn(kind)) continue;
    if ((counts.get(kind) ?? 0) >= SAME_SPECIES_MAX) continue;
    r -= SPECIES_WEIGHTS[i];
    if (r <= 0) return kind;
  }
  return null;
}

export interface WorldEvent {
  kind: "eat" | "splash";
  x: number;
  y: number;
  /** Splash strength, 1 = click. Dragging emits weaker pulses along the path. */
  power?: number;
}

// Demo tuning via URL: see renderer.ts ?cols=.
const SHARK_SCALE = Number(pageParams().get("shark")) || 0.44;

/**
 * Tightest turning radius as a fraction of body length. A shark can bend its
 * body over roughly one body length, but a whale shark longer than the screen
 * would wrap into a full ring at the generic 0.22 — it needs a much wider arc
 * to read as a big, stiff animal.
 */
const TURN_RADIUS: Record<SharkKind, number> = {
  classic: 0.22,
  hammerhead: 0.24,
  tiger: 0.24,
  zebra: 0.26,
  mako: 0.2,
  thresher: 0.3,
  nurse: 0.28,
  whaleshark: 0.32,
  manta: 0.4,
  stingray: 0.4,
  sawshark: 0.26,
  // Neither stops to pivot: the squid throws its arms wide on a jet, the jelly
  // is a drifting bell that barely answers the helm.
  squid: 0.34,
  jelly: 0.5,
};

/** Global shark cruise multiplier. ?speed=0.4..2.5, default 1.12. */
const SPEED_PARAM = pageParams().get("speed");
const SPEED_SCALE = SPEED_PARAM === null ? 1.12 : clamp(Number(SPEED_PARAM) || 1, 0.4, 2.5);


/** Chance a shark leaving the frame despawns and a fresh one enters. ?leave=0..1 */
const LEAVE_PARAM = pageParams().get("leave");
const LEAVE_CHANCE = LEAVE_PARAM === null ? 0.5 : clamp(Number(LEAVE_PARAM) || 0, 0, 1);

/** ?chart=1 — frozen reference sheet: one row per species, one column per size. */
const CHART_PARAM = pageParams().get("chart");
/** ?chart=1 freezes the sheet; ?chart=squid draws just that species' row. */
export const CHART = CHART_PARAM !== null && CHART_PARAM !== "0";
export const CHART_KINDS: SharkKind[] = [
  "classic", "hammerhead", "tiger", "zebra", "mako", "thresher", "nurse", "whaleshark",
  "manta", "stingray", "sawshark", "squid", "jelly",
];
/** Rows actually drawn: the whole pool, or the one species named by ?chart=. */
export const CHART_ROW_KINDS: SharkKind[] =
  CHART_PARAM && CHART_PARAM !== "1"
    ? CHART_KINDS.filter((k) => k === CHART_PARAM)
    : CHART_KINDS;

/** Fixed sheet geometry, so the chart does not depend on the browser window. */
export const CHART_W = 3820;
export const CHART_H = 8800;
export const CHART_MARGIN = 160;
export const CHART_GAP = 80;
/** Chart base length: 100% = 288px, the old 100% column that was still legible. */
export const CHART_BASE = 288;
/** Fractions of CHART_BASE → 288 / 432 / 576 / 720 / 864 px. */
export const CHART_SIZES = [1, 1.5, 2, 2.5, 3];
/** 幼体 = the old 半幼半青; the true juvenile (stage 0) is not shown on the sheet. */
export const CHART_LABELS = ["幼体", "青年体", "成年体", "老年体", "mega体"];

const FISH_SEPARATION_K = 420;
const FISH_ALIGN_K = 1.4;
const FISH_COHESION_K = 1;
const FISH_FLEE_K = 1100;
const BLIND_COS = -0.6; // ~127° either side of the heading is visible

export class World {
  width = 0;
  height = 0;
  time = 0;
  fish: Fish[] = [];
  sharks: Shark[] = [];
  events: WorldEvent[] = [];
  pointer = { x: 0, y: 0, active: false, down: false };
  readonly chart = CHART;

  /** Fish neighbourhood radius; the spatial hash bucket size matches it. */
  private perception = 60;
  /** Per-species personal space in px (x, y). */
  private sepX: number[] = [];
  private sepY: number[] = [];
  private foreignSep = 40;
  private bucketCols = 0;
  private bucketRows = 0;
  private bucketHead = new Int32Array(0);
  private bucketCount = new Uint16Array(0);
  private bucketNext = new Int32Array(0);
  private lastSpawn = 0;
  private tmp = { x: 0, y: 0 };
  /** Body-overlap avoidance; see AVOID_DEFAULT. */
  private avoidMode: AvoidMode;
  /** Scratch circle buffers, so stepping does not allocate. */
  private circleA: BodyCircle[] = AVOID_S.map(() => ({ x: 0, y: 0, r: 0 }));
  private circleB: BodyCircle[] = AVOID_S.map(() => ({ x: 0, y: 0, r: 0 }));

  /** fishCount overrides the area-based population (the sidebar wants a single small school). */
  /** 当前种子；同一颗种子重跑会得到逐帧一致的画面。 */
  private seedValue = 0;

  constructor(
    private sharkSpecs: SharkSpec[] = DEFAULT_SHARKS,
    private fishCount?: number,
    avoidMode: AvoidMode = AVOID_DEFAULT,
  ) {
    this.avoidMode = avoidMode;
    // 播种必须在第一次 seed() 之前完成，否则开局分配用的是上一颗种子。
    this.seedValue = seedFromUrl();
    setSeed(this.seedValue);
  }

  getSeed() {
    return this.seedValue;
  }

  /** Change the overlap rule at runtime (the settings panel will use this). */
  setAvoidMode(mode: AvoidMode) {
    this.avoidMode = mode;
  }

  getAvoidMode() {
    return this.avoidMode;
  }

  resize(width: number, height: number, cellW: number, cellH: number) {
    const first = this.width === 0;
    this.width = width;
    this.height = height;
    // Spacing is set in grid cells so every fish lands in its own cell.
    this.sepX = SPECIES.map((sp) => sp.spacing[0] * cellW);
    this.sepY = SPECIES.map((sp) => sp.spacing[1] * cellH);
    this.perception = Math.max(cellH * 3, cellW * 5.5);
    this.foreignSep = cellW * 3;

    if (first || this.fish.length === 0) {
      this.seed();
      return;
    }
    for (const f of this.fish) {
      f.x = clamp(f.x, 0, width);
      f.y = clamp(f.y, 0, height);
    }
  }

  seed() {
    const { width: W, height: H } = this;
    const minSide = Math.min(W, H);
    // The chart needs room for the 4× version, so skip the normal upper clamp there.
    const baseLength = CHART
      ? minSide * SHARK_SCALE
      : clamp(minSide * SHARK_SCALE, 120, 520);
    if (CHART) {
      this.seedChart();
      return;
    }
    // Fill the screen volume: each stage costs its STAGE_VOLUME units.
    const specs = this.sharkSpecs.length > 0 ? this.sharkSpecs : DEFAULT_SHARKS;
    const plan: { stage: number; kind: SharkKind; size: number }[] = [];
    const counts = new Map<SharkKind, number>();
    const stageCounts = [0, 0, 0, 0, 0];
    let budget = MAX_VOLUME;
    while (budget >= 1) {
      const kind = pickKindUnderCap(counts);
      if (!kind) break;
      const stage = pickStageWithin(budget, kind, stageCounts);
      if (!stage) break;
      budget -= volumeCost(kind, stage) + companionReserve(kind, stage);
      const spec = specs[plan.length % specs.length];
      plan.push({ stage, kind, size: spec.size });
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      stageCounts[stage - 1]++;
    }
    if (plan.length === 0) {
      plan.push({ stage: 1, kind: specs[0].kind, size: specs[0].size });
    }
    const sharkCount = plan.length;

    this.sharks = [];
    for (let i = 0; i < sharkCount; i++) {
      const { kind, size, stage } = plan[i];
      const stageScale = STAGE_SCALE[stage - 1];
      const length = baseLength * size * stageScale * KIND_DRAW[kind];
      const orbitDir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const a0 = (i / sharkCount) * TAU + rand(-0.4, 0.4);
      // Place each newcomer where its straight body is clear of the sharks
      // already placed. Colliding on the first frame and untangling afterwards
      // reads as two animals swimming through each other.
      let x = 0;
      let y = 0;
      let heading = 0;
      let orbitRadius = minSide * rand(0.28, 0.4);
      let placed = false;
      for (let attempt = 0; attempt < 24 && !placed; attempt++) {
        const spread = attempt === 0 ? 0.4 : Math.PI;
        const a = a0 + rand(-spread, spread);
        orbitRadius =
          attempt === 0 ? minSide * rand(0.28, 0.4) : minSide * rand(0.2, 0.5);
        heading = a + (orbitDir * Math.PI) / 2 + (attempt > 0 ? rand(-0.6, 0.6) : 0);
        x = W / 2 + Math.cos(a) * orbitRadius * (W / minSide) * 0.9;
        y = H / 2 + Math.sin(a) * orbitRadius;
        placed = this.spotGap(x, y, heading, length, kind, stage) >= 0;
      }
      const nodes = new Float32Array(SHARK_NODES * 2);
      const seg = length / (SHARK_NODES - 1);
      for (let n = 0; n < SHARK_NODES; n++) {
        nodes[n * 2] = x - Math.cos(heading) * seg * n;
        nodes[n * 2 + 1] = y - Math.sin(heading) * seg * n;
      }
      this.sharks.push({
        id: i + 1,
        kind,
        length,
        nodes,
        heading,
        speed: 30,
        stage,
        stageSpeed: STAGE_SPEED[stage],
        phase: rand(0, TAU),
        turn: 0,
        hunger: rand(0.25, 0.75),
        wander: 0,
        orbitDir,
        orbitRadius,
        target: null,
        retargetAt: 0,
        depth: clamp(size * stageScale, 0.35, 1),
        exitRolled: false,
      });
    }
    // Attach companions, then draw small sharks first so the big one swims over them.
    this.ensureCompanions();
    this.sharks.sort((a, b) => a.length - b.length);
    // The seeded orbits routinely overlap on dense screens. Settle until the
    // capsules are actually clear, not just for a fixed number of passes.
    for (let it = 0; it < 120; it++) {
      if (this.relaxOverlaps(1, 24) <= 0.5) break;
    }

    // The battlefield (?bare=1) asks for still water: no small-fish schools,
    // so the species on screen is the only thing moving.
    const total = FISH_OFF ? 0 : this.fishCount ?? clamp(Math.round((W * H) / 4400), 85, 340);
    this.fish = [];
    while (this.fish.length < total) {
      const species = pickSpecies();
      const sp = SPECIES[species];
      const size = Math.min(randInt(sp.schoolSize[0], sp.schoolSize[1]), total - this.fish.length);
      const millDir: 1 | -1 = random() < 0.5 ? 1 : -1;
      const cx = rand(W * 0.06, W * 0.94);
      const cy = rand(H * 0.08, H * 0.92);
      // Mostly level headings: fish cruise sideways far more than up or down.
      const dir = (random() < 0.5 ? 0 : Math.PI) + rand(-0.5, 0.5);
      for (let k = 0; k < size; k++) {
        this.fish.push({
          x: cx + rand(-1, 1) * this.sepX[species] * Math.sqrt(size),
          y: cy + rand(-1, 1) * this.sepY[species] * Math.sqrt(size) * 0.6,
          vx: Math.cos(dir) * sp.cruise,
          vy: Math.sin(dir) * sp.cruise,
          species,
          alarm: 0,
          alive: true,
          respawnAt: 0,
          phase: rand(0, TAU),
          turn: 0,
          depth: rand(0.55, 1),
          millDir,
        });
      }
    }
    this.bucketNext = new Int32Array(this.fish.length);
  }

  splash(x: number, y: number, power = 1) {
    this.events.push({ kind: "splash", x, y, power });
    const p = Math.max(0.15, Math.min(1.5, power));
    const r = 240 * p;
    for (const f of this.fish) {
      if (!f.alive) continue;
      const dx = f.x - x;
      const dy = f.y - y;
      const d = Math.hypot(dx, dy);
      if (d > r || d < 1e-3) continue;
      // Flash expansion: everybody nearby bolts straight out.
      const k = (1 - d / r) * 260 * p;
      f.vx += (dx / d) * k;
      f.vy += (dy / d) * k;
      f.alarm = Math.max(f.alarm, Math.min(1, 0.45 + p * 0.55));
    }
  }

  /**
   * Rebuild the ecosystem from scratch, keeping the current viewport/settings.
   * 传种子就复现那一颗；不传就摇新的（刷新按钮的默认行为）。
   */
  reseed(seed: number = randomSeed()) {
    this.seedValue = seed;
    setSeed(seed);
    this.time = 0;
    this.lastSpawn = 0;
    this.events.length = 0;
    this.pointer.active = false;
    this.pointer.down = false;
    this.seed();
  }

  step(dt: number) {
    this.time += dt;
    if (CHART) return;
    this.rebuildHash();
    this.stepFish(dt);
    this.stepSharks(dt);
    this.respawn();
  }

  /** Freeze-frame reference sheet: rows by species, columns by size, all facing right. */
  private seedChart() {
    const rows = CHART_ROW_KINDS.length;
    const rowH = CHART_H / rows;
    this.sharks = [];
    this.fish = [];
    let id = 1;
    for (let r = 0; r < rows; r++) {
      let x = CHART_MARGIN;
      for (let c = 0; c < CHART_SIZES.length; c++) {
        // Cap the chart scale so a grown shark still fits inside its column.
        const chartScale = Math.min(
          KIND_DRAW[CHART_ROW_KINDS[r]],
          1 + 40 / (CHART_BASE * CHART_SIZES[c]),
        );
        const length = CHART_BASE * CHART_SIZES[c] * chartScale;
        const colW = length + CHART_GAP;
        const seg = length / (SHARK_NODES - 1);
        const headX = x + colW - 40;
        const y = (r + 0.5) * rowH;
        x += colW;
        const stage = c + 1;
        const nodes = new Float32Array(SHARK_NODES * 2);
        // Pose by life stage: juveniles kick through an S-curve, adults level out,
        // old animals carry a gentle bow, mega adults cruise dead straight.
        const bendAmp = [0.045, 0.03, 0.012, 0.02, 0.004][stage - 1] * length;
        const waves = [2, 2, 1, 1, 1][stage - 1];
        for (let n = 0; n < SHARK_NODES; n++) {
          const t = n / (SHARK_NODES - 1);
          nodes[n * 2] = headX - seg * n; // heading = 0, so the body trails to the left
          nodes[n * 2 + 1] = y + bendAmp * Math.sin(t * Math.PI * waves);
        }
        this.sharks.push({
          id: id++,
          kind: CHART_ROW_KINDS[r],
          length,
          nodes,
          heading: 0,
          speed: 0,
          stage,
          stageSpeed: STAGE_SPEED[stage],
          phase: 0,
          turn: 0,
          hunger: 0,
          wander: 0,
          orbitDir: 1,
          orbitRadius: 0,
          target: null,
          retargetAt: Number.POSITIVE_INFINITY,
          depth: 1,
          still: true,
          exitRolled: false,
        });
        // Companions: mega swims with two same-species young adults or juveniles;
        // the old adult is followed by one juvenile.
        const companionStages =
          stage === 5
            ? [random() < 0.5 ? 1 : 2, random() < 0.5 ? 1 : 2]
            : stage === 4
              ? [1]
              : [];
        for (let p = 0; p < companionStages.length; p++) {
          const compStage = companionStages[p];
          const compLen = CHART_BASE * CHART_SIZES[compStage - 1] * chartScale;
          const compSeg = compLen / (SHARK_NODES - 1);
          const compHeadX = headX - length * 0.5;
          const side = companionStages.length === 2 ? (p === 0 ? -1 : 1) : -1;
          const compY = y + side * rowH * 0.28;
          const compNodes = new Float32Array(SHARK_NODES * 2);
          const compBend = [0.045, 0.03, 0.012, 0.02, 0.004][compStage - 1] * compLen;
          const compWaves = [2, 2, 1, 1, 1][compStage - 1];
          for (let n = 0; n < SHARK_NODES; n++) {
            const t = n / (SHARK_NODES - 1);
            compNodes[n * 2] = compHeadX - compSeg * n;
            compNodes[n * 2 + 1] = compY + compBend * Math.sin(t * Math.PI * compWaves);
          }
          this.sharks.push({
            id: id++,
            kind: CHART_ROW_KINDS[r],
            length: compLen,
            nodes: compNodes,
            heading: 0,
            speed: 0,
            stage: compStage,
            stageSpeed: STAGE_SPEED[compStage],
            phase: 0,
            turn: 0,
            hunger: 0,
            wander: 0,
            orbitDir: 1,
            orbitRadius: 0,
            target: null,
            retargetAt: Number.POSITIVE_INFINITY,
            depth: 1,
            still: true,
            exitRolled: false,
          });
        }
      }
    }
  }

  /** Replace a shark that left the frame with a fresh arrival at a random edge. */
  private speciesCounts(except?: Shark): Map<SharkKind, number> {
    const counts = new Map<SharkKind, number>();
    for (const s of this.sharks) {
      if (s === except || s.companion) continue;
      counts.set(s.kind, (counts.get(s.kind) ?? 0) + 1);
    }
    return counts;
  }

  private totalVolume(except?: Shark): number {
    let v = 0;
    for (const s of this.sharks) {
      if (s === except) continue;
      v += volumeCost(s.kind, s.stage) * (s.companion ? 0.5 : 1);
    }
    return v;
  }

  private stageCounts(except?: Shark): number[] {
    const counts = [0, 0, 0, 0, 0];
    for (const s of this.sharks) {
      if (s === except) continue;
      counts[Math.max(1, s.stage) - 1]++;
    }
    return counts;
  }

  private randomEdgeSpot() {
    const { width: W, height: H } = this;
    const side = randInt(0, 3);
    if (side === 0) return { x: 30, y: rand(H * 0.15, H * 0.85), heading: 0 };
    if (side === 1) return { x: W - 30, y: rand(H * 0.15, H * 0.85), heading: Math.PI };
    if (side === 2) return { x: rand(W * 0.15, W * 0.85), y: 30, heading: Math.PI / 2 };
    return { x: rand(W * 0.15, W * 0.85), y: H - 30, heading: -Math.PI / 2 };
  }

  /**
   * Pick an edge spawn point. With avoidance on, try a few candidates and keep
   * the first one whose body capsule does not already intersect another shark.
   * Returns null when every candidate is blocked: the caller waits a frame
   * instead of dropping two bodies into the same patch of water.
   */
  private edgeSpot(
    length: number,
    kind: SharkKind,
    stage: number,
    except?: Shark,
  ): { x: number; y: number; heading: number } | null {
    if (this.avoidMode === 0) return this.randomEdgeSpot();
    for (let tries = 0; tries < 24; tries++) {
      const spot = this.randomEdgeSpot();
      if (this.spotGap(spot.x, spot.y, spot.heading, length, kind, stage, except) >= 0) {
        return spot;
      }
    }
    return null;
  }

  /** Smallest capsule clearance for a straight spawn pose; negative = overlap. */
  private spotGap(
    x: number,
    y: number,
    heading: number,
    length: number,
    kind: SharkKind,
    stage: number,
    except?: Shark,
  ) {
    this.circlesAlong(x, y, heading, length, kind, stage, this.circleA, this.extraRadius(kind));
    const margin = length * 0.02;
    let best = Infinity;
    for (const other of this.sharks) {
      if (other === except) continue;
      this.circlesOf(other, this.circleB, this.extraRadius(other.kind));
      for (let i = 0; i < AVOID_S.length; i++) {
        for (let j = 0; j < AVOID_S.length; j++) {
          const dx = this.circleA[i].x - this.circleB[j].x;
          const dy = this.circleA[i].y - this.circleB[j].y;
          const gap =
            Math.hypot(dx, dy) - this.circleA[i].r - this.circleB[j].r - margin;
          if (gap < best) best = gap;
        }
      }
    }
    return best;
  }

  /** Radius of circle i, as a fraction of the shark's length. */
  private circleRadius(kind: SharkKind, stage: number, i: number, extra: number) {
    const base = BODY_RADII[kind]?.[i] ?? BODY_RADII.classic[i] ?? 0.05;
    const bulk = STAGE_BULK[clamp(stage, 0, 5)] ?? 1;
    const mega = stage >= 5 ? MEGA_BULK : 1;
    return (base + extra) * bulk * mega;
  }

  /** Extra radius used by the active avoidance mode (0 for the plain metric). */
  private extraRadius(kind: SharkKind) {
    return this.avoidMode === 2 ? (FIN_MARGIN[kind] ?? 0.05) : AVOID_PAD;
  }

  /** Fill `out` from the shark's current (possibly curved) spine. */
  private circlesOf(sh: Shark, out: BodyCircle[], extra = this.extraRadius(sh.kind)) {
    const L = sh.length;
    for (let i = 0; i < AVOID_S.length; i++) {
      const node = Math.min(SHARK_NODES - 1, Math.round(AVOID_S[i] * (SHARK_NODES - 1)));
      out[i].x = sh.nodes[node * 2];
      out[i].y = sh.nodes[node * 2 + 1];
      out[i].r = this.circleRadius(sh.kind, sh.stage, i, extra) * L;
    }
  }

  /** Fill `out` for a straight body starting at (x, y); used for spawn checks. */
  private circlesAlong(
    x: number,
    y: number,
    heading: number,
    length: number,
    kind: SharkKind,
    stage: number,
    out: BodyCircle[],
    extra: number,
  ) {
    const seg = length / (SHARK_NODES - 1);
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    for (let i = 0; i < AVOID_S.length; i++) {
      const along = AVOID_S[i] * (SHARK_NODES - 1) * seg;
      out[i].x = x - c * along;
      out[i].y = y - s * along;
      out[i].r = this.circleRadius(kind, stage, i, extra) * length;
    }
  }

  /** `a` and `b` are a companion/leader pair; they are meant to swim close. */
  private linked(a: Shark, b: Shark) {
    return (
      (a.companion === true && a.leaderId === b.id) ||
      (b.companion === true && b.leaderId === a.id)
    );
  }

  private gapTmp = { gap: Infinity, nx: 0, ny: 0 };

  /** Nearest circle gap after shifting `a` by (sx, sy); normal points from b to a. */
  private nearestGap(a: BodyCircle[], b: BodyCircle[], sx: number, sy: number) {
    let best = Infinity;
    let nx = 1;
    let ny = 0;
    for (let i = 0; i < AVOID_S.length; i++) {
      for (let j = 0; j < AVOID_S.length; j++) {
        const dx = a[i].x + sx - b[j].x;
        const dy = a[i].y + sy - b[j].y;
        const d = Math.hypot(dx, dy);
        const gap = d - a[i].r - b[j].r;
        if (gap < best) {
          best = gap;
          if (d > 1e-3) {
            nx = dx / d;
            ny = dy / d;
          }
        }
      }
    }
    this.gapTmp.gap = best;
    this.gapTmp.nx = nx;
    this.gapTmp.ny = ny;
    return this.gapTmp;
  }

  private translate(sh: Shark, x: number, y: number) {
    for (let k = 0; k < SHARK_NODES * 2; k += 2) {
      sh.nodes[k] += x;
      sh.nodes[k + 1] += y;
    }
  }

  /**
   * Positional safety net: push apart any pair whose body capsules still overlap.
   * Only the deepest circle pair is resolved, and the bigger shark moves less.
   *
   * Companions are included too (with a 2 px tolerance): a leader and its
   * escort may swim shoulder to shoulder, but they must not pass through each
   * other. Returns the deepest overlap seen, so callers can settle until zero.
   */
  private relaxOverlaps(iterations = 2, stepCap = 3): number {
    if (this.avoidMode === 0) return 0;
    const n = this.sharks.length;
    if (n < 2) return 0;
    const a = this.circleA;
    const b = this.circleB;
    let worst = 0;
    for (let it = 0; it < iterations; it++) {
      for (let i = 0; i < n; i++) {
        const sa = this.sharks[i];
        this.circlesOf(sa, a);
        for (let j = i + 1; j < n; j++) {
          const sb = this.sharks[j];
          this.circlesOf(sb, b);
          let depth = 0;
          let nx = 1;
          let ny = 0;
          for (let p = 0; p < AVOID_S.length; p++) {
            for (let q = 0; q < AVOID_S.length; q++) {
              const dx = a[p].x - b[q].x;
              const dy = a[p].y - b[q].y;
              const d = Math.hypot(dx, dy);
              const overlap = a[p].r + b[q].r - d;
              if (overlap > depth) {
                depth = overlap;
                if (d > 1e-3) {
                  nx = dx / d;
                  ny = dy / d;
                }
              }
            }
          }
          const tolerance = this.linked(sa, sb) ? 2 : 0;
          if (depth <= tolerance) continue;
          if (depth > worst) worst = depth;
          const ma = sa.length * sa.length;
          const mb = sb.length * sb.length;
          const push = Math.min(depth, stepCap);
          this.translate(sa, nx * push * (mb / (ma + mb)), ny * push * (mb / (ma + mb)));
          this.translate(sb, -nx * push * (ma / (ma + mb)), -ny * push * (ma / (ma + mb)));
          // Later pairs in this pass need the corrected positions.
          this.circlesOf(sa, a);
          this.circlesOf(sb, b);
        }
      }
    }
    return worst;
  }

  /** Body-only overlap metric for the headless sim; independent of avoidMode. */
  overlapReport() {
    let pairs = 0;
    let maxDepth = 0;
    const n = this.sharks.length;
    const a = this.circleA;
    const b = this.circleB;
    for (let i = 0; i < n; i++) {
      const sa = this.sharks[i];
      this.circlesOf(sa, a, 0);
      for (let j = i + 1; j < n; j++) {
        const sb = this.sharks[j];
        if (this.linked(sa, sb)) continue;
        this.circlesOf(sb, b, 0);
        let depth = 0;
        for (let p = 0; p < AVOID_S.length; p++) {
          for (let q = 0; q < AVOID_S.length; q++) {
            const d = Math.hypot(a[p].x - b[q].x, a[p].y - b[q].y);
            const overlap = a[p].r + b[q].r - d;
            if (overlap > depth) depth = overlap;
          }
        }
        if (depth > 0) {
          pairs++;
          if (depth > maxDepth) maxDepth = depth;
        }
      }
    }
    return { pairs, maxDepth };
  }

  /** Debug: which shark pairs overlap, and by how much. */
  overlapDetails() {
    const out: { a: string; b: string; depth: number }[] = [];
    const n = this.sharks.length;
    const a = this.circleA;
    const b = this.circleB;
    for (let i = 0; i < n; i++) {
      const sa = this.sharks[i];
      this.circlesOf(sa, a, 0);
      for (let j = i + 1; j < n; j++) {
        const sb = this.sharks[j];
        if (this.linked(sa, sb)) continue;
        this.circlesOf(sb, b, 0);
        let depth = 0;
        for (let p = 0; p < AVOID_S.length; p++) {
          for (let q = 0; q < AVOID_S.length; q++) {
            const d = Math.hypot(a[p].x - b[q].x, a[p].y - b[q].y);
            const overlap = a[p].r + b[q].r - d;
            if (overlap > depth) depth = overlap;
          }
        }
        if (depth > 0) {
          out.push({
            a: `${sa.kind}${sa.companion ? "(c)" : ""} s${sa.stage}`,
            b: `${sb.kind}${sb.companion ? "(c)" : ""} s${sb.stage}`,
            depth,
          });
        }
      }
    }
    return out;
  }

  private makeShark(
    kind: SharkKind,
    stage: number,
    length: number,
    x: number,
    y: number,
    heading: number,
  ): Shark {
    const minSide = Math.min(this.width, this.height);
    const baseLength = clamp(minSide * SHARK_SCALE, 120, 520);
    const nodes = new Float32Array(SHARK_NODES * 2);
    const seg = length / (SHARK_NODES - 1);
    for (let n = 0; n < SHARK_NODES; n++) {
      nodes[n * 2] = x - Math.cos(heading) * seg * n;
      nodes[n * 2 + 1] = y - Math.sin(heading) * seg * n;
    }
    return {
      id: 1000 + Math.floor(random() * 100000),
      kind,
      length,
      nodes,
      heading,
      speed: 30,
      stage,
      stageSpeed: STAGE_SPEED[stage],
      phase: rand(0, TAU),
      turn: 0,
      hunger: rand(0.25, 0.75),
      wander: 0,
      orbitDir: random() < 0.5 ? 1 : -1,
      orbitRadius: minSide * rand(0.28, 0.4),
      target: null,
      retargetAt: 0,
      depth: clamp(length / baseLength, 0.35, 1),
      exitRolled: false,
    };
  }

  /** Spawn one companion beside a mega (stage 5) or old adult (stage 4). */
  private addCompanion(leader: Shark, index: number) {
    const counts = this.stageCounts();
    let compStage = leader.stage === 5 ? (random() < 0.5 ? 1 : 2) : 1;
    // Respect the juvenile/young caps; a mega companion may take the other stage.
    if (counts[compStage - 1] >= stageCap(compStage - 1)) {
      if (leader.stage === 5) {
        const alt = compStage === 1 ? 2 : 1;
        if (counts[alt - 1] >= stageCap(alt - 1)) return;
        compStage = alt;
      } else {
        return;
      }
    }
    // Companions cost half volume; add as many as fit.
    if (this.totalVolume() + volumeCost(leader.kind, compStage) * 0.5 > MAX_VOLUME + 1e-6) {
      return;
    }
    const kindScale = KIND_DRAW[leader.kind] ?? 1;
    const unit = leader.length / STAGE_SCALE[Math.max(1, leader.stage) - 1] / kindScale;
    const length = Math.max(40, unit * STAGE_SCALE[compStage - 1] * kindScale);
    const heading = leader.heading;
    const side = index % 2 === 0 ? -1 : 1;
    // Companions spawn beside a moving body, so probe a few flanks/rear gaps
    // and only take one that is clear of every shark (the leader included).
    let x = 0;
    let y = 0;
    let clear = false;
    for (let attempt = 0; attempt < 12 && !clear; attempt++) {
      const flank = attempt < 8 ? side : -side;
      const back = leader.length * rand(0.55, 0.95);
      const off = leader.length * rand(0.3, 0.6) * flank;
      x = leader.nodes[0] - Math.cos(heading) * back - Math.sin(heading) * off;
      y = leader.nodes[1] - Math.sin(heading) * back + Math.cos(heading) * off;
      clear = this.spotGap(x, y, heading, length, leader.kind, compStage) >= 0;
    }
    if (!clear) return;
    const mate = this.makeShark(leader.kind, compStage, length, x, y, heading);
    mate.companion = true;
    mate.leaderId = leader.id;
    mate.companionIndex = index;
    this.sharks.push(mate);
  }

  /** Keep one or two companions with every mega/old adult; drop orphans. */
  private ensureCompanions() {
    const leaderIds = new Set(this.sharks.filter((s) => !s.companion).map((s) => s.id));
    this.sharks = this.sharks.filter(
      (s) => !s.companion || (s.leaderId !== undefined && leaderIds.has(s.leaderId)),
    );
    const counts = new Map<number, number>();
    for (const s of this.sharks) {
      if (s.companion && s.leaderId !== undefined) {
        counts.set(s.leaderId, (counts.get(s.leaderId) ?? 0) + 1);
      }
    }
    for (const leader of this.sharks) {
      if (leader.companion) continue;
      const want = leader.stage === 5 ? 2 : leader.stage === 4 ? 1 : 0;
      const have = counts.get(leader.id) ?? 0;
      for (let i = have; i < want; i++) this.addCompanion(leader, i);
    }
  }

  /** Keep the occupied volume at or above half the capacity. */
  private topUp() {
    let total = this.totalVolume();
    const counts = this.speciesCounts();
    const stageCounts = this.stageCounts();
    const baseLength = clamp(Math.min(this.width, this.height) * SHARK_SCALE, 120, 520);
    for (let guard = 0; guard < 32 && total < MIN_VOLUME; guard++) {
      const kind = pickKindUnderCap(counts);
      if (!kind) break;
      const stage = pickStageWithin(MAX_VOLUME - total, kind, stageCounts);
      if (!stage) break;
      const cost = volumeCost(kind, stage);
      if (total + cost > MAX_VOLUME) break;
      const length = Math.max(60, baseLength * STAGE_SCALE[stage - 1] * KIND_DRAW[kind]);
      const spot = this.edgeSpot(length, kind, stage);
      if (!spot) break;
      this.sharks.push(this.makeShark(kind, stage, length, spot.x, spot.y, spot.heading));
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      stageCounts[stage - 1]++;
      total += cost;
    }
  }

  /**
   * Replace a shark that left the frame; respects species caps and capacity.
   * Returns false when no clear edge spot exists, leaving the shark outside
   * until the next attempt rather than spawning it on top of another body.
   */
  private respawnShark(sh: Shark): boolean {
    const counts = this.speciesCounts(sh);
    const used = this.totalVolume(sh);
    const kind = pickKindUnderCap(counts) ?? sh.kind;
    const stageCounts = this.stageCounts(sh);
    const stage = pickStageWithin(MAX_VOLUME - used, kind, stageCounts) || Math.max(1, sh.stage);
    const unit = sh.length / STAGE_SCALE[Math.max(1, sh.stage) - 1] / (KIND_DRAW[sh.kind] ?? 1);
    const length = Math.max(60, unit * STAGE_SCALE[stage - 1] * (KIND_DRAW[kind] ?? 1));
    const spot = this.edgeSpot(length, kind, stage, sh);
    if (!spot) return false;
    const seg = length / (SHARK_NODES - 1);
    for (let n = 0; n < SHARK_NODES; n++) {
      sh.nodes[n * 2] = spot.x - Math.cos(spot.heading) * seg * n;
      sh.nodes[n * 2 + 1] = spot.y - Math.sin(spot.heading) * seg * n;
    }
    sh.id = 1000 + Math.floor(random() * 100000);
    sh.kind = kind;
    sh.length = length;
    sh.stage = stage;
    sh.stageSpeed = STAGE_SPEED[stage];
    sh.heading = spot.heading;
    sh.speed = 30;
    sh.phase = rand(0, TAU);
    sh.turn = 0;
    sh.hunger = rand(0.25, 0.75);
    sh.wander = 0;
    sh.orbitDir = random() < 0.5 ? 1 : -1;
    sh.orbitRadius = Math.min(this.width, this.height) * rand(0.28, 0.4);
    sh.target = null;
    sh.retargetAt = 0;
    sh.exitRolled = false;
    sh.depth = clamp(
      length / clamp(Math.min(this.width, this.height) * SHARK_SCALE, 120, 520),
      0.35,
      1,
    );
    return true;
  }

  private rebuildHash() {
    const size = this.perception;
    const pad = 2;
    this.bucketCols = Math.ceil(this.width / size) + pad * 2;
    this.bucketRows = Math.ceil(this.height / size) + pad * 2;
    const n = this.bucketCols * this.bucketRows;
    if (this.bucketHead.length !== n) {
      this.bucketHead = new Int32Array(n);
      this.bucketCount = new Uint16Array(n);
    }
    this.bucketHead.fill(-1);
    this.bucketCount.fill(0);
    if (this.bucketNext.length !== this.fish.length) {
      this.bucketNext = new Int32Array(this.fish.length);
    }
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];
      if (!f.alive) continue;
      const b = this.bucketOf(f.x, f.y);
      this.bucketNext[i] = this.bucketHead[b];
      this.bucketHead[b] = i;
      this.bucketCount[b]++;
    }
  }

  private bucketOf(x: number, y: number) {
    const size = this.perception;
    const c = clamp(Math.floor(x / size) + 2, 0, this.bucketCols - 1);
    const r = clamp(Math.floor(y / size) + 2, 0, this.bucketRows - 1);
    return r * this.bucketCols + c;
  }

  private stepFish(dt: number) {
    const { fish, sharks, pointer, width: W, height: H, time } = this;
    const R = this.perception;
    const R2 = R * R;
    const foreignSep = this.foreignSep;
    const size = this.perception;
    const cols = this.bucketCols;
    const rows = this.bucketRows;
    const head = this.bucketHead;
    const next = this.bucketNext;
    const cur = this.tmp;
    const calmDecay = Math.exp(-dt * 0.7);
    const contagion = Math.min(1, dt * 6);

    for (let i = 0; i < fish.length; i++) {
      const f = fish[i];
      if (!f.alive) continue;
      const sp = SPECIES[f.species];
      // Alarmed fish want more room: the school flashes apart around a
      // shark and closes back up once the threat fades.
      const spread = 1 + 1.8 * f.alarm;
      const sepX = this.sepX[f.species] * spread;
      const sepY = this.sepY[f.species] * spread;

      const speed = Math.hypot(f.vx, f.vy) || 1;
      const hx = f.vx / speed;
      const hy = f.vy / speed;

      let ax = 0;
      let ay = 0;
      let sx = 0;
      let sy = 0;
      let avx = 0;
      let avy = 0;
      let cx = 0;
      let cy = 0;
      let n = 0;
      let neighbourAlarm = 0;

      const bc = clamp(Math.floor(f.x / size) + 2, 0, cols - 1);
      const br = clamp(Math.floor(f.y / size) + 2, 0, rows - 1);
      for (let r = Math.max(0, br - 1); r <= Math.min(rows - 1, br + 1); r++) {
        for (let c = Math.max(0, bc - 1); c <= Math.min(cols - 1, bc + 1); c++) {
          let j = head[r * cols + c];
          while (j !== -1) {
            if (j !== i) {
              const o = fish[j];
              const dx = o.x - f.x;
              const dy = o.y - f.y;
              const d2 = dx * dx + dy * dy;
              if (d2 < R2 && d2 > 1e-6) {
                const d = Math.sqrt(d2);
                // Blind zone directly behind the fish.
                if ((dx * hx + dy * hy) / d > BLIND_COS) {
                  // Elliptical personal space: wide along x, tight along y.
                  const qx = dx / sepX;
                  const qy = dy / sepY;
                  const q2 = qx * qx + qy * qy;
                  if (q2 < 1) {
                    const q = Math.sqrt(q2) || 1e-3;
                    const k = (1 - q) / q;
                    sx -= qx * k;
                    sy -= qy * k;
                  }
                  if (o.species === f.species) {
                    avx += o.vx;
                    avy += o.vy;
                    cx += dx;
                    cy += dy;
                    n++;
                  } else if (d < foreignSep) {
                    // Different species keep their own schools.
                    const k = ((1 - d / foreignSep) / d) * 0.6;
                    sx -= dx * k;
                    sy -= dy * k;
                  }
                  if (o.alarm > neighbourAlarm) neighbourAlarm = o.alarm;
                }
              }
            }
            j = next[j];
          }
        }
      }

      ax += sx * FISH_SEPARATION_K;
      ay += sy * FISH_SEPARATION_K;
      if (n > 0) {
        const alignK = FISH_ALIGN_K * sp.align;
        const cohesionK = FISH_COHESION_K * sp.cohesion * (1 - 0.8 * f.alarm);
        ax += (avx / n - f.vx) * alignK + (cx / n) * cohesionK;
        ay += (avy / n - f.vy) * alignK + (cy / n) * cohesionK;
        if (sp.mill > 0) {
          // Circle the local centre: the school spins into a bait ball.
          const cl = Math.hypot(cx, cy) || 1;
          ax += (-cy / cl) * f.millDir * sp.mill * (1 - f.alarm);
          ay += (cx / cl) * f.millDir * sp.mill * (1 - f.alarm);
        }
      }

      // Predators. Distance is measured to the nearest point along the front
      // half of the shark, so fish also give the flanks a wide berth.
      let fear = 0;
      for (const sh of sharks) {
        const fearR = sh.length * 0.6 + 60;
        let best = Infinity;
        let bx = 0;
        let by = 0;
        for (let k = 0; k <= 12; k += 3) {
          const nx = sh.nodes[k * 2];
          const ny = sh.nodes[k * 2 + 1];
          const d2 = (f.x - nx) ** 2 + (f.y - ny) ** 2;
          if (d2 < best) {
            best = d2;
            bx = nx;
            by = ny;
          }
        }
        const d = Math.sqrt(best);
        if (d >= fearR || d < 1e-3) continue;
        let w = 1 - d / fearR;
        w *= w;
        const awayX = (f.x - bx) / d;
        const awayY = (f.y - by) / d;
        // Fountain effect: break to whichever side of the shark's path you're on.
        const shx = Math.cos(sh.heading);
        const shy = Math.sin(sh.heading);
        const side = shx * (f.y - sh.nodes[1]) - shy * (f.x - sh.nodes[0]) >= 0 ? 1 : -1;
        ax += (awayX * 0.7 - shy * side * 0.9) * FISH_FLEE_K * w;
        ay += (awayY * 0.7 + shx * side * 0.9) * FISH_FLEE_K * w;
        fear = Math.max(fear, Math.sqrt(w));
      }

      if (pointer.active) {
        // Dragging is a stronger, wider disturbance than a passing cursor.
        const pr = pointer.down ? 170 : 130;
        const push = pointer.down ? 2.1 : 1;
        const dx = f.x - pointer.x;
        const dy = f.y - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < pr && d > 1e-3) {
          const w = (1 - d / pr) ** 2;
          ax += (dx / d) * FISH_FLEE_K * w * push;
          ay += (dy / d) * FISH_FLEE_K * w * push;
          fear = Math.max(fear, Math.sqrt(w) * (pointer.down ? 1 : 0.8));
        }
      }

      // Alarm: direct threat sets it, neighbours pass it along (slightly
      // weaker each hop), and it fades on its own.
      let alarm = Math.max(f.alarm * calmDecay, fear);
      const relayed = neighbourAlarm * 0.86;
      if (relayed > alarm) alarm += (relayed - alarm) * contagion;
      f.alarm = alarm;

      // Soft walls.
      const m = 36;
      if (f.x < m) ax += (m - f.x) * 7;
      else if (f.x > W - m) ax -= (f.x - (W - m)) * 7;
      if (f.y < m) ay += (m - f.y) * 7;
      else if (f.y > H - m) ay -= (f.y - (H - m)) * 7;

      // Ambient current and a little individual restlessness.
      current(f.x, f.y, time, cur);
      ax += cur.x * 0.5 + (random() - 0.5) * sp.jitter;
      ay += cur.y * 0.5 + (random() - 0.5) * sp.jitter;
      // Swim level, except when bolting from danger.
      ay -= f.vy * sp.verticalDrag * (1 - 0.7 * f.alarm);

      // Relax toward a preferred speed that rises with panic.
      const preferred = sp.cruise * (1 + 1.3 * f.alarm);
      ax += (preferred - speed) * hx * 1.6;
      ay += (preferred - speed) * hy * 1.6;

      const before = Math.atan2(f.vy, f.vx);
      f.vx += ax * dt;
      f.vy += ay * dt;
      const maxSpeed = sp.maxSpeed * (1 + 1.8 * f.alarm);
      const s = Math.hypot(f.vx, f.vy);
      if (s > maxSpeed) {
        f.vx *= maxSpeed / s;
        f.vy *= maxSpeed / s;
      } else if (s < sp.minSpeed && s > 1e-3) {
        f.vx *= sp.minSpeed / s;
        f.vy *= sp.minSpeed / s;
      }
      f.turn += (angleDiff(before, Math.atan2(f.vy, f.vx)) / dt - f.turn) * Math.min(1, dt * 8);
      f.phase += dt * (7 + Math.hypot(f.vx, f.vy) * 0.12);
      f.x = clamp(f.x + f.vx * dt, -60, W + 60);
      f.y = clamp(f.y + f.vy * dt, -60, H + 60);
    }
  }

  private stepSharks(dt: number) {
    const { sharks, width: W, height: H, time } = this;
    const minSide = Math.min(W, H);
    const cxW = W / 2;
    const cyW = H / 2;

    for (const sh of sharks) {
      const L = sh.length;
      const nodes = sh.nodes;
      const hx = nodes[0];
      const hy = nodes[1];

      sh.hunger = Math.min(1, sh.hunger + dt * 0.03);

      // Momentum.
      let dx = Math.cos(sh.heading);
      let dy = Math.sin(sh.heading);

      // Wander: a slowly drifting offset on a circle ahead of the snout.
      // A whale shark's path should meander far less than a reef shark's;
      // a jellyfish barely steers at all, and a squid only nudges its heading.
      const wanderRate = sh.kind === "whaleshark" ? 1.2 : 3.2;
      const wanderMax = sh.kind === "whaleshark" ? 0.5 : 1.1;
      sh.wander = clamp(
        sh.wander + (random() - 0.5) * dt * wanderRate,
        -wanderMax,
        wanderMax,
      );
      dx += Math.cos(sh.heading + sh.wander) * 0.45;
      dy += Math.sin(sh.heading + sh.wander) * 0.45;

      let hunting = false;
      let closing = 0;
      if (sh.companion) {
        // Companions ride just behind and beside their leader.
        const leader = this.sharks.find((s) => s.id === sh.leaderId && !s.companion);
        if (leader) {
          // Weave from one flank to the other; the two companions start opposite.
          // Anchor to the rear of the leader's spine, so they trace its path.
          const side = Math.sin(time * 0.6 + (sh.companionIndex ?? 0) * Math.PI);
          const anchor = Math.round((SHARK_NODES - 1) * 0.75);
          const ax = leader.nodes[anchor * 2];
          const ay = leader.nodes[anchor * 2 + 1];
          const sx = leader.nodes[(anchor - 1) * 2] - leader.nodes[(anchor + 1) * 2];
          const sy = leader.nodes[(anchor - 1) * 2 + 1] - leader.nodes[(anchor + 1) * 2 + 1];
          const sl = Math.hypot(sx, sy) || 1;
          const off = leader.length * 0.3 * side;
          const tx = ax + (-sy / sl) * off - hx;
          const ty = ay + (sx / sl) * off - hy;
          const d = Math.hypot(tx, ty) || 1;
          dx += (tx / d) * 4.5;
          dy += (ty / d) * 4.5;
        }
      } else {
        // Hunt. Whale sharks are filter feeders: they cruise and never chase,
        // which also keeps their huge tail from whipping at prey-chase tempo.
        if (sh.kind !== "whaleshark" && time >= sh.retargetAt) {
          sh.target = this.findPrey(sh);
          sh.retargetAt = time + 0.45;
        }
        const t = sh.target;
        if (t && t.alive && sh.hunger > 0.3) {
          // Pursuit: aim at where the fish is about to be.
          const tx = t.x + t.vx * 0.35 - hx;
          const ty = t.y + t.vy * 0.35 - hy;
          const d = Math.hypot(tx, ty) || 1;
          const w = 1.4 + 2.6 * sh.hunger;
          dx += (tx / d) * w;
          dy += (ty / d) * w;
          hunting = true;
          closing = clamp(1 - d / (L * 0.9), 0, 1);
        } else {
          // Patrol: a lazy circuit around the headline.
          const rx = (hx - cxW) / (W / minSide);
          const ry = hy - cyW;
          const r = Math.hypot(rx, ry) || 1;
          const radius = sh.orbitRadius * (1 + 0.15 * Math.sin(time * 0.05 + sh.id));
          const radial = clamp((radius - r) / radius, -1, 1);
          dx += ((-ry / r) * sh.orbitDir + (rx / r) * radial * 0.9) * 0.55;
          dy += ((rx / r) * sh.orbitDir + (ry / r) * radial * 0.9) * 0.55;
        }
      }

      // Body-capsule avoidance. Check the current pose and where both sharks
      // will be in ~0.7 s, so a head-on crossing starts yielding before contact.
      let caution = 0;
      if (this.avoidMode > 0) {
        const own = this.circleA;
        const otherCircles = this.circleB;
        this.circlesOf(sh, own);
        for (const other of sharks) {
          if (other === sh) continue;
          // A companion and its leader swim shoulder to shoulder: no wide
          // caution zone, but still enough push to keep them from merging.
          const linked = this.linked(sh, other);
          this.circlesOf(other, otherCircles);
          const margin = (L + other.length) * (linked ? 0.03 : 0.08);
          let strength = 0;
          let nx = 0;
          let ny = 0;
          for (const ahead of AVOID_AHEAD) {
            const sx =
              (Math.cos(sh.heading) * sh.speed - Math.cos(other.heading) * other.speed) * ahead;
            const sy =
              (Math.sin(sh.heading) * sh.speed - Math.sin(other.heading) * other.speed) * ahead;
            const gap = this.nearestGap(own, otherCircles, sx, sy);
            if (gap.gap < margin) {
              const w = 1 - Math.max(0, gap.gap) / margin;
              if (w > strength) {
                strength = w;
                nx = gap.nx;
                ny = gap.ny;
              }
            }
          }
          if (strength > 0) {
            const k = linked ? 0.5 : 1;
            dx += nx * strength * 7 * k;
            dy += ny * strength * 7 * k;
            // Slip sideways past the other shark instead of braking head-on.
            const side = Math.cos(sh.heading) * ny - Math.sin(sh.heading) * nx >= 0 ? 1 : -1;
            dx += -Math.sin(sh.heading) * side * strength * 2.5 * k;
            dy += Math.cos(sh.heading) * side * strength * 2.5 * k;
            caution = Math.max(caution, strength * k);
          }
        }
      }

      // Keep the headline mostly clear: a soft elliptical no-swim zone.
      const ex = (hx - cxW) / (W * 0.3);
      const ey = (hy - cyW) / (H * 0.16);
      const e2 = ex * ex + ey * ey;
      if (!sh.companion && e2 < 1) {
        const e = Math.sqrt(e2) || 1e-3;
        const w = (1 - e) * (hunting ? 1 : 2.5);
        dx += (ex / e) * w;
        dy += (ey / e) * w;
      }

      const over = Math.max(-hx, hx - W, -hy, hy - H);
      // Vanish only when the whole drawn animal — spine plus fin reach — is outside.
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let k = 0; k < SHARK_NODES; k++) {
        const px = nodes[k * 2];
        const py = nodes[k * 2 + 1];
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const reach = L * 0.36;
      const fullyOut =
        maxX + reach < 0 || minX - reach > W || maxY + reach < 0 || minY - reach > H;
      if (!sh.companion && fullyOut) {
        if (!sh.exitRolled) {
          sh.exitRolled = true;
          if (random() < LEAVE_CHANCE) {
            // No clear water at the edges: it swims back in and leaves another day.
            if (this.respawnShark(sh)) continue;
          }
        }
      } else if (over < -L * 0.05 && sh.exitRolled) {
        sh.exitRolled = false;
      }
      // Turn back once the snout leaves the frame, so bodies dip off-screen
      // now and then but the sharks never wander away for good.
      if (over > -L * 0.05) {
        const w = clamp((over + L * 0.05) / (L * 0.35), 0, 1) * 3.5;
        const toX = cxW - hx;
        const toY = cyW - hy;
        const d = Math.hypot(toX, toY) || 1;
        dx += (toX / d) * w;
        dy += (toY / d) * w;
      }

      const desired = Math.atan2(dy, dx);
      // Sharks can't pivot on the spot: the turning circle grows with speed.
      const agility = Math.min(
        hunting ? 1.7 + closing : 0.8,
        sh.speed / (L * (TURN_RADIUS[sh.kind] ?? 0.22)),
      );
      const maxTurn = agility * dt;
      const turned = clamp(angleDiff(sh.heading, desired), -maxTurn, maxTurn);
      sh.heading += turned;
      sh.turn += (turned / dt - sh.turn) * Math.min(1, dt * 3);

      const cruise = (30 + L * 0.04) * sh.stageSpeed * SPEED_SCALE;
      // Drifters pulse instead of cruising: a squid's jet and a jelly's bell
      // stroke both come out as a strong burst followed by a long coast.
      const pulse =
        sh.kind === "squid"
          ? Math.pow(0.5 + 0.5 * Math.sin(sh.phase * 2.2), 3)
          : sh.kind === "jelly"
            ? Math.pow(0.5 + 0.5 * Math.sin(sh.phase * 0.5), 2)
            : 0;
      const pulsed =
        pulse > 0 ? cruise * (0.45 + 1.5 * pulse) : 0;
      const targetSpeed =
        (pulse > 0 ? pulsed : hunting ? cruise * (1.45 + closing * 1.5) : cruise) *
        (1 - 0.3 * caution);
      sh.speed += (targetSpeed - sh.speed) * Math.min(1, dt * 1.1);
      sh.phase += dt * (2 + sh.speed / 24);

      nodes[0] += Math.cos(sh.heading) * sh.speed * dt;
      nodes[1] += Math.sin(sh.heading) * sh.speed * dt;

      // Follow-the-leader spine, with a stiffness limit per joint so the
      // body bends into a C at most and never folds back on itself.
      const seg = L / (SHARK_NODES - 1);
      const maxBend = 0.16;
      // A sawshark's rostrum is cartilage: it stays dead straight.
      const rigidFront = sh.kind === "sawshark" ? Math.round((SHARK_NODES - 1) * 0.34) : 0;
      // A manta's disc is stiff but not a plank: each front joint is pulled
      // part-way toward the heading, strongest at the nose and fading to zero
      // at the disc's trailing edge. Full follow bends like cloth, a locked
      // front looks like a rotating plate — this is the in-between.
      // The stingray is the same plate at a smaller span, so it gets the same
      // treatment with its disc ending a little earlier.
      const discEnd =
        sh.kind === "manta" ? 0.62 :
        sh.kind === "stingray" ? 0.55 :
        // A bell and a mantle are rigid shells; only the trailing arms swing.
        sh.kind === "jelly" ? 0.42 :
        sh.kind === "squid" ? 0.34 : 0;
      const mantaStiff = (k: number) => {
        if (!discEnd) return 0;
        const sn = k / (SHARK_NODES - 1);
        if (sn >= discEnd) return 0;
        return 0.8 * (1 - sn / discEnd);
      };
      let prevAngle = sh.heading + Math.PI;
      for (let k = 1; k < SHARK_NODES; k++) {
        const px = nodes[(k - 1) * 2];
        const py = nodes[(k - 1) * 2 + 1];
        let angle = Math.atan2(nodes[k * 2 + 1] - py, nodes[k * 2] - px);
        if (k <= rigidFront) {
          angle = sh.heading + Math.PI;
        } else {
          angle = prevAngle + clamp(angleDiff(prevAngle, angle), -maxBend, maxBend);
          const stiff = mantaStiff(k);
          if (stiff > 0) {
            angle += angleDiff(angle, sh.heading + Math.PI) * stiff;
          }
        }
        nodes[k * 2] = px + Math.cos(angle) * seg;
        nodes[k * 2 + 1] = py + Math.sin(angle) * seg;
        prevAngle = angle;
      }

      // Feed.
      if (sh.hunger > 0.15) {
        const mouthR = L * 0.05 + 8;
        const mx = nodes[0];
        const my = nodes[1];
        for (const f of this.fish) {
          if (!f.alive) continue;
          if ((f.x - mx) ** 2 + (f.y - my) ** 2 < mouthR * mouthR) {
            f.alive = false;
            f.respawnAt = time + rand(3, 8);
            sh.hunger = Math.max(0, sh.hunger - 0.16);
            this.events.push({ kind: "eat", x: f.x, y: f.y });
          }
        }
      }
    }
    // Safety net for whatever the steering could not prevent.
    this.relaxOverlaps(2, 4);
    this.topUp();
    this.ensureCompanions();
    // New arrivals / companions may have landed close; settle them too.
    this.relaxOverlaps(3, 8);
  }

  /**
   * Pick prey in the shark's forward cone, preferring close fish in sparse
   * buckets (stragglers) over fish buried in a dense school.
   */
  private findPrey(sh: Shark): Fish | null {
    const range = sh.length * 0.9 + 160;
    const hx = sh.nodes[0];
    const hy = sh.nodes[1];
    const fx = Math.cos(sh.heading);
    const fy = Math.sin(sh.heading);
    let best: Fish | null = null;
    let bestScore = Infinity;
    let currentScore = Infinity;

    for (const f of this.fish) {
      if (!f.alive) continue;
      const dx = f.x - hx;
      const dy = f.y - hy;
      const d = Math.hypot(dx, dy);
      if (d > range || d < 1e-3) continue;
      const cos = (dx * fx + dy * fy) / d;
      if (cos < 0.2) continue;
      const crowd = this.bucketCount[this.bucketOf(f.x, f.y)];
      const score = d * (1 + (1 - cos) * 0.8) * (1 + crowd * 0.07);
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
      if (f === sh.target) currentScore = score;
    }
    // Stick with the current target unless something is clearly better.
    if (sh.target && currentScore < bestScore * 1.3) return sh.target;
    return best;
  }

  private respawn() {
    const { time, width: W, height: H } = this;
    const due: Fish[] = [];
    for (const f of this.fish) if (!f.alive && f.respawnAt <= time) due.push(f);
    if (due.length === 0) return;
    if (due.length < 6 && time - this.lastSpawn < 9) return;
    this.lastSpawn = time;

    // A new school swims in from a random edge.
    const side = randInt(0, 3);
    const along = rand(0.15, 0.85);
    const x = side === 0 ? -20 : side === 1 ? W + 20 : along * W;
    const y = side === 2 ? -20 : side === 3 ? H + 20 : along * H;
    const inward = Math.atan2(H / 2 - y, W / 2 - x) + rand(-0.5, 0.5);
    const species = pickSpecies();
    const sp = SPECIES[species];
    const millDir: 1 | -1 = random() < 0.5 ? 1 : -1;
    for (const f of due.slice(0, sp.schoolSize[1])) {
      f.alive = true;
      f.species = species;
      f.alarm = 0;
      f.turn = 0;
      f.millDir = millDir;
      f.x = x + rand(-1, 1) * this.perception;
      f.y = y + rand(-1, 1) * this.perception;
      f.vx = Math.cos(inward) * sp.cruise * 1.4;
      f.vy = Math.sin(inward) * sp.cruise * 1.4;
    }
  }
}
