/**
 * Draws the World as a grid of ASCII cells:
 *   1. a pure black cell grid
 *   2. a wake field that diffuses where things swim, lighting the dots cyan
 *   3. fish as minimal ASCII dashes, one per cell, glinting on hard turns
 *   4. sharks rasterised cell-by-cell with supersampled edges: grey blocks
 *      shaded by the light, dense glyphs, and shimmering accent colours
 */
import { clamp, hash3, smoothstep } from "./math";
import { bodyHalfWidth, HEADS, inPoly, MASKS, type MaskPoly, type MaskSpec } from "./masks";
import { SHARK_NODES, type Shark, type SharkKind, type World } from "./world";
import { pageParams } from "./params";

// Demo tuning via URL: ?cols=180 (grid density, higher = finer), ?shark=0.4 (shark size).
const params = pageParams();
const COLS_TARGET = clamp(Number(params.get("cols")) || 124, 60, 2000);
/** ?theme=light — white page with realistic skin colours. */
let LIGHT = params.get("theme") === "light";

/** 当前色系的着色（取 --glass-rgb）；null = 用中性纸色。 */
let PALETTE_RGB: [number, number, number] | null = null;
export function setRendererPalette(rgb: [number, number, number] | null) {
  PALETTE_RGB = rgb;
}

/**
 * 画布底色。中性时是纸白 / 纯黑；选了色系就朝那个色偏一点点，
 * 让整片格子的"底"跟着走，但又不至于变成一块彩色板。
 */
function baseFill(): string {
  if (!PALETTE_RGB) return LIGHT ? "#f2f6fb" : "#000";
  const k = LIGHT ? 0.12 : 0.1;
  const [pr, pg, pb] = LIGHT ? [242, 246, 251] : [0, 0, 0];
  const [tr, tg, tb] = PALETTE_RGB;
  const mix = (a: number, b: number) => Math.round(a * (1 - k) + b * k);
  return `rgb(${mix(pr, tr)},${mix(pg, tg)},${mix(pb, tb)})`;
}
/** ?grid=1 restores the cell grid; off by default. */
const GRID = params.get("grid") === "1";
/**
 * ?alpha=0..1 — opacity of a shark cell at the very edge of the page. It rises
 * smoothly to 1 further in, so animals dissolve into the frame instead of being
 * cut off by it. 1 (the default) disables the fade.
 */
const ALPHA_RAW = params.get("alpha");
const EDGE_ALPHA =
  ALPHA_RAW !== null && Number.isFinite(Number(ALPHA_RAW))
    ? clamp(Number(ALPHA_RAW), 0, 1)
    : 1;
/**
 * ?shape=mask — override the whole silhouette with the hand-traced outlines in masks.ts.
 * ?shape=head — override only hammerhead cephalofoils, which the analytic code draws
 * as a rectangular bar. This is the default recommendation: the traced bodies and fins
 * do not beat the tuned parametric ones at this grid size, but the wing clearly does.
 */
/** ?rim=0 turns the silhouette contour off, for A/B against the old soft edge. */
const RIM = params.get("rim") !== "0";

const SHAPE_MODE = params.get("shape") ?? "";
const SHAPE_MASK = SHAPE_MODE === "mask";
const SHAPE_HEAD = SHAPE_MODE === "head";

const ALPHA_LEVELS = 6;
const FISH_ALPHAS = [0.28, 0.42, 0.58, 0.74, 0.9];
/** One glyph per species, in SPECIES order: sardine, anchovy, silverside, mackerel, goby. */
const FISH_GLYPHS = ["-", "~", ":", "=", "·"];
/**
 * 鱼的字形模式：0 = 每物种一个字符（原样），1 = 全体按游向换笔画，
 * 2 = 水平时用物种字符、其余方向用笔画。默认 0，只有鱼群靶场会打开。
 */
const DEFAULT_FISH_DIR = Number(params.get("fishdir") ?? 0) || 0;
/** 0 横 → 1 ↘ → 2 竖 → 3 ↙。方向按屏幕坐标（y 向下）。 */
const FISH_DIR_GLYPHS = ["-", "\\", "|", "/"];

function dirIndex(vx: number, vy: number) {
  const ang = Math.abs(Math.atan2(vy, vx)); // 0..π，左右对称
  const q = Math.PI / 8;
  if (ang < q || ang > 7 * q) return 0;
  if (ang < 3 * q) return 1;
  if (ang < 5 * q) return 2;
  return 3;
}
/** One Morandi ink per fish species; dark enough to read on the paper ground. */
const FISH_COLORS: [number, number, number][] = [
  [62, 78, 96],   // sardine — slate blue
  [56, 94, 90],   // anchovy — muted teal
  [112, 96, 72],  // silverside — warm taupe
  [70, 84, 104],  // mackerel — blue-grey
  [114, 78, 62],  // goby — clay
];

// Dot colour classes: blue, green, red, pale; the last entry is the cyan wake.
const DOT_RGB: [number, number, number][] = [
  [48, 52, 235],
  [52, 205, 60],
  [228, 50, 44],
  [190, 212, 255],
  [110, 230, 255],
];
const DOT_BASE_ALPHA = [1, 1, 1, 1, 1];
const WAKE = DOT_RGB.length - 1;
/** Clicks and drags share one ink strength, so neither outcrows the other. */
const WAKE_ALPHA = 0.55;
/** Light theme: click/drag marks are a soft grey, noticeably lighter than ink. */
const LIGHT_WAKE = "rgba(148,156,166,0.42)";

// Sparse glyphs on bright skin, dense glyphs in shadow, so the texture
// reinforces the shading instead of fighting it.
const SKIN_RAMP = ":;t%SX8#@";
const FIN_GLYPHS = "%;tS:";
const RIDGE_GLYPHS = "@8%";
const EDGE_HEAVY = ":;";
const EDGE_LIGHT = ".',`";


const FLAG_BODY = 1;
const FLAG_EDGE = 2;
const FLAG_FIN = 3;
const FLAG_RIDGE = 4;
const FLAG_EYE = 5;
/** Dark skin markings: tiger bars, zebra-shark spots. */
const FLAG_MARK = 6;
/** Mega-stage dorsal crest: a bright plated ridge along the spine. */
const FLAG_CREST = 8;
/** Squid arms / jelly tentacles: a strand, drawn as a glyph with no block. */
const FLAG_TENDRIL = 9;
/**
 * Tentacle inks: strokes picked by the strand's own direction (vertical,
 * up-right, horizontal, down-right), so a curtain reads as lines rather than
 * a shimmer of dots. Order must match the armGlyph codes.
 */
const TENDRIL_GLYPHS = ["|", "/", "-", "\\"];
const MARK_GLYPHS = "#%@";

// Sub-cell sample offsets for anti-aliased silhouettes. Two opposite corners
// are enough at this cell size; the previous four samples quadrupled the most
// expensive loop in the frame for a difference the eye cannot see.
const SUBSAMPLES = [0.25, 0.3, 0.75, 0.72];

/** Classic top-down half-width at s ∈ [0, 1] (snout → tail), as a fraction of length. */
function classicHalfWidth(s: number) {
  if (s < 0.13) return 0.09 * Math.pow(Math.sin(((s / 0.13) * Math.PI) / 2), 0.95);
  if (s < 0.3) return 0.09 + 0.016 * smoothstep(0.13, 0.3, s);
  if (s < 0.84) return 0.019 + 0.087 * Math.pow(1 - (s - 0.3) / 0.54, 1.25);
  const k = (s - 0.84) / 0.16;
  return 0.019 * (1 - k) + 0.012 * Math.sin(k * Math.PI);
}

// ── drifters (ported from the prototype lab) ───────────────────────────────
// Squid, top view, mantle tip leading: pointed tip → triangular fin pair →
// tubular mantle → collar → head with eyes → arm crown (arms drawn separately).
function squidMantle(s: number) {
  if (s < 0.045) return 0.006 + 0.03 * Math.pow(s / 0.045, 0.75);
  if (s < 0.22) return 0.036 + 0.072 * smoothstep(0, 1, (s - 0.045) / 0.175);
  if (s < 0.6) return 0.108 - 0.03 * smoothstep(0.3, 1, (s - 0.22) / 0.38);
  if (s < 0.67) {
    const t = (s - 0.6) / 0.07;
    return 0.078 - 0.016 * smoothstep(0, 1, t);
  }
  if (s < 0.78) {
    const t = (s - 0.67) / 0.11;
    return 0.062 + 0.016 * Math.sin(Math.PI * t);
  }
  const k = (s - 0.78) / 0.22;
  return 0.05 * (1 - k) + 0.008;
}

/** The fin pair: a long triangular lobe either side of the mantle tip. */
const SQUID_FIN_FROM = 0.04;
const SQUID_FIN_TO = 0.38;
function squidFin(s: number) {
  if (s <= SQUID_FIN_FROM || s >= SQUID_FIN_TO) return 0;
  const t = (s - SQUID_FIN_FROM) / (SQUID_FIN_TO - SQUID_FIN_FROM);
  // Rise fast off the tip, then a long trailing edge back into the mantle.
  return 0.13 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.66)), 0.85);
}

function squidHalfWidth(s: number) {
  return squidMantle(s) + squidFin(s);
}

// Jellyfish: the bell is a disc in plan view. Its centre sits a little behind
// the snout line so the leading arc still reads as the front of the animal.
const JELLY_BELL_S = 0.22;
const JELLY_BELL_RU = 0.22;
const JELLY_BELL_RV = 0.235;
/** Trailing margin of the bell, as a fraction of its radius (bends aft at the sides). */
function jellyRearOf(v: number, rv: number) {
  return -0.18 + 0.16 * (v / rv) * (v / rv);
}

function jellyHalfWidth(s: number) {
  const t = (s - JELLY_BELL_S) / JELLY_BELL_RU;
  if (Math.abs(t) >= 1) return 0;
  return JELLY_BELL_RV * Math.sqrt(1 - t * t);
}

/** Body outline and fin layout per species. All values are fractions of length. */
interface SharkShape {
  halfWidth: (s: number) => number;
  /** Pectoral fin: leading root, trailing root, tip position along the body, and reach. */
  pectoral: [number, number, number, number];
  /** Notched (falcate) trailing edge on the pectorals. */
  falcate: boolean;
  /** Pelvic fins: leading root, trailing root, tip, reach. */
  pelvic: [number, number, number, number];
  /** Forked caudal fin reach, or 0 when the tail is a ribbon (zebra shark). */
  caudal: number;
  dorsal: [number, number];
  secondDorsal: [number, number];
  /**
   * Hammerheads' cephalofoil: half-span, how far its tips sweep back, its depth, and the
   * notch in the middle of the front edge. All fractions of length; absent for other sharks.
   */
  head?: { span: number; sweep: number; depth: number; notch: number };
  /** null when the eyes sit somewhere else (hammerhead: on the cephalofoil tips). */
  eye: [number, number] | null;
  gills: [number, number];
  /** Skin colour multipliers (r, g, b). */
  tint: [number, number, number];
}

const SHAPES: Record<SharkKind, SharkShape> = {
  classic: {
    halfWidth: classicHalfWidth,
    pectoral: [0.17, 0.3, 0.62, 0.16],
    falcate: true,
    pelvic: [0.57, 0.65, 0.69, 0.085],
    caudal: 0.085,
    dorsal: [0.33, 0.47],
    secondDorsal: [0.71, 0.76],
    eye: [0.1, 0.14],
    gills: [0.19, 0.29],
    tint: [0.84, 0.86, 0.88],
  },
  // Single hammerhead: broad, nearly straight-edged cephalofoil with a centre notch,
  // tall sickle first dorsal, long upper tail lobe. Sage-grey Morandi tint.
  hammerhead: {
    halfWidth: (s) => {
      if (s < 0.05) return 0.04;
      if (s < 0.3) return 0.04 + 0.07 * smoothstep(0.05, 0.3, s);
      return classicHalfWidth(s) * 0.95;
    },
    head: { span: 0.125, sweep: 0.004, depth: 0.085, notch: 0.012 },
    pectoral: [0.16, 0.27, 0.57, 0.15],
    falcate: true,
    pelvic: [0.55, 0.62, 0.67, 0.085],
    caudal: 0.13,
    dorsal: [0.24, 0.45],
    secondDorsal: [0.68, 0.74],
    eye: null,
    gills: [0.15, 0.25],
    tint: [0.76, 0.85, 0.97],
  },
  // Blunt, square snout on a heavy body; barred back. Warm grey-brown.
  tiger: {
    halfWidth: (s) => {
      if (s < 0.13) return 0.1 * Math.pow(Math.sin(((s / 0.13) * Math.PI) / 2), 0.45);
      if (s < 0.3) return 0.1 + 0.014 * smoothstep(0.13, 0.3, s);
      if (s < 0.84) return 0.019 + 0.095 * Math.pow(1 - (s - 0.3) / 0.54, 1.2);
      const k = (s - 0.84) / 0.16;
      return 0.019 * (1 - k) + 0.012 * Math.sin(k * Math.PI);
    },
    pectoral: [0.16, 0.3, 0.6, 0.16],
    falcate: true,
    pelvic: [0.57, 0.65, 0.69, 0.085],
    caudal: 0.095,
    dorsal: [0.33, 0.46],
    secondDorsal: [0.71, 0.75],
    eye: [0.08, 0.12],
    gills: [0.19, 0.28],
    tint: [0.98, 0.9, 0.82],
  },
  // Short rounded head, body done by half-length, then a long ribbon of a
  // tail fin. Broad rounded pectorals, spotted sandy skin.
  zebra: {
    halfWidth: (s) => {
      if (s < 0.1) return 0.075 * Math.pow(Math.sin(((s / 0.1) * Math.PI) / 2), 0.7);
      if (s < 0.28) return 0.075 + 0.025 * smoothstep(0.1, 0.28, s);
      if (s < 0.55) return 0.022 + 0.078 * Math.pow(1 - (s - 0.28) / 0.27, 1.1);
      const k = (s - 0.55) / 0.45;
      return 0.022 * (1 - k * k) + 0.012 * Math.sin(k * Math.PI);
    },
    pectoral: [0.13, 0.22, 0.46, 0.11],
    falcate: false,
    pelvic: [0.42, 0.48, 0.51, 0.065],
    caudal: 0,
    dorsal: [0.36, 0.44],
    secondDorsal: [0.49, 0.53],
    eye: [0.06, 0.09],
    gills: [0.13, 0.2],
    tint: [1.1, 0.98, 0.76],
  },
  // Shortfin mako: a long conical snout, a torpedo body that narrows hard to the tail stalk,
  // and a tall crescent tail. Metallic indigo back.
  mako: {
    halfWidth: (s) => {
      if (s < 0.17) return 0.088 * Math.pow(Math.sin(((s / 0.17) * Math.PI) / 2), 1.5);
      if (s < 0.32) return 0.088 + 0.012 * smoothstep(0.17, 0.32, s);
      if (s < 0.86) return 0.014 + 0.086 * Math.pow(1 - (s - 0.32) / 0.54, 1.45);
      const k = (s - 0.86) / 0.14;
      return 0.014 * (1 - k) + 0.01 * Math.sin(k * Math.PI);
    },
    pectoral: [0.18, 0.28, 0.56, 0.15],
    falcate: true,
    pelvic: [0.58, 0.64, 0.68, 0.06],
    caudal: 0.13,
    dorsal: [0.34, 0.45],
    secondDorsal: [0.76, 0.79],
    eye: [0.11, 0.15],
    gills: [0.2, 0.3],
    tint: [0.62, 0.72, 1.02],
  },
  // Thresher: a compact body over the front half, then the upper tail lobe as a long whip
  // that's as long as the shark itself. Big eyes, long sickle pectorals, bronze-violet skin.
  thresher: {
    halfWidth: (s) => {
      if (s < 0.08) return 0.07 * Math.pow(Math.sin(((s / 0.08) * Math.PI) / 2), 0.75);
      if (s < 0.2) return 0.07 + 0.02 * smoothstep(0.08, 0.2, s);
      if (s < 0.48) return 0.012 + 0.078 * Math.pow(1 - (s - 0.2) / 0.28, 1.3);
      // The whip: thin, with a slight sickle swell before it tapers out.
      const k = (s - 0.48) / 0.52;
      return 0.012 * (1 - k) + 0.006 * Math.sin(k * Math.PI * 0.9) + 0.002;
    },
    pectoral: [0.12, 0.2, 0.44, 0.16],
    falcate: true,
    pelvic: [0.37, 0.41, 0.44, 0.045],
    caudal: 0,
    dorsal: [0.24, 0.32],
    secondDorsal: [0.45, 0.47],
    eye: [0.05, 0.1],
    gills: [0.11, 0.18],
    tint: [0.74, 0.8, 0.94],
  },
  // Nurse shark: a blunt, broad head, a heavy flattened body with both dorsals set far back,
  // rounded paddle pectorals, and a long low tail with no lower lobe. Tawny brown.
  nurse: {
    halfWidth: (s) => {
      if (s < 0.08) return 0.085 * Math.pow(Math.sin(((s / 0.08) * Math.PI) / 2), 0.4);
      if (s < 0.3) return 0.085 + 0.02 * smoothstep(0.08, 0.3, s);
      if (s < 0.72) return 0.022 + 0.083 * Math.pow(1 - (s - 0.3) / 0.42, 1.1);
      const k = (s - 0.72) / 0.28;
      return 0.022 * (1 - k * k) + 0.014 * Math.sin(k * Math.PI);
    },
    pectoral: [0.15, 0.24, 0.46, 0.11],
    falcate: false,
    pelvic: [0.45, 0.52, 0.55, 0.075],
    caudal: 0,
    dorsal: [0.5, 0.58],
    secondDorsal: [0.63, 0.69],
    eye: [0.05, 0.075],
    gills: [0.14, 0.22],
    tint: [1.06, 0.9, 0.72],
    // Nurse sharks are plain tawny brown as adults; young have spots that fade.
  },
  // Whale shark: blunt, broad head, very thick trunk, huge pectorals, first dorsal
  // far back, semi-lunate tail. Dark blue-grey with pale spots and bars.
  whaleshark: {
    halfWidth: (s) => {
      if (s < 0.055) return 0.14;
      if (s < 0.24) return 0.14 + 0.01 * smoothstep(0.055, 0.24, s);
      if (s < 0.78) return 0.15 * (1 - ((s - 0.24) / 0.54) * 0.8);
      const k = (s - 0.78) / 0.22;
      return 0.028 * (1 - k) + 0.012 * Math.sin(k * Math.PI);
    },
    pectoral: [0.18, 0.33, 0.6, 0.23],
    falcate: true,
    pelvic: [0.62, 0.7, 0.74, 0.09],
    caudal: 0.16,
    dorsal: [0.55, 0.7],
    secondDorsal: [0.79, 0.83],
    eye: [0.065, 0.095],
    gills: [0.18, 0.3],
    tint: [0.45, 0.5, 0.58],
  },
  // Manta ray: a huge diamond disc, tiny pelvic fins, no dorsal fin, short whip tail.
  manta: {
    halfWidth: (s) => {
      // Lab-tuned delta: a small head, a nearly straight leading edge out to
      // sharp wing tips at 29% of the body, then a deeply concave trailing
      // edge tucking into a long whip tail.
      if (s < 0.07) return 0.055 + 0.02 * Math.sin(Math.PI * (s / 0.07));
      if (s < 0.29) {
        const t = (s - 0.07) / 0.22;
        return 0.075 + 0.425 * Math.pow(t, 0.52);
      }
      if (s < 0.62) {
        const t = (s - 0.29) / 0.33;
        return 0.025 + 0.475 * Math.pow(1 - t, 1.5);
      }
      const k = (s - 0.62) / 0.38;
      return 0.016 * (1 - k) + 0.004 * Math.sin(Math.PI * k);
    },
    pectoral: [0.25, 0.4, 0.5, 0.02],
    falcate: false,
    pelvic: [0.55, 0.6, 0.62, 0.05],
    caudal: 0,
    dorsal: [1, 1],
    secondDorsal: [1, 1],
    eye: [1, 1],
    gills: [0.2, 0.28],
    tint: [0.38, 0.44, 0.54],
  },
  // Stingray: rounded diamond disc with a short whip tail.
  stingray: {
    halfWidth: (s) => {
      if (s < 0.58) {
        const t = (s - 0.3) / 0.3;
        return Math.abs(t) < 1 ? 0.34 * Math.sqrt(1 - t * t) : 0.02;
      }
      const k = (s - 0.58) / 0.42;
      return 0.03 * (1 - k) + 0.004 * Math.sin(k * Math.PI);
    },
    pectoral: [0.25, 0.4, 0.5, 0.02],
    falcate: false,
    pelvic: [0.56, 0.6, 0.62, 0.045],
    caudal: 0,
    dorsal: [1, 1],
    secondDorsal: [1, 1],
    eye: [1, 1],
    gills: [0.22, 0.3],
    tint: [0.86, 0.8, 0.7],
  },
  // Sawshark: long, thin toothed rostrum in front of a normal shark body.
  sawshark: {
    halfWidth: (s) => {
      if (s < 0.24) return 0.012;
      if (s < 0.34) return 0.012 + 0.06 * smoothstep(0.24, 0.34, s);
      if (s < 0.8) return 0.072 * (1 - ((s - 0.34) / 0.46) * 0.7);
      const k = (s - 0.8) / 0.2;
      return 0.022 * (1 - k) + 0.01 * Math.sin(k * Math.PI);
    },
    pectoral: [0.3, 0.4, 0.6, 0.13],
    falcate: true,
    pelvic: [0.62, 0.7, 0.74, 0.08],
    caudal: 0.12,
    dorsal: [0.45, 0.55],
    secondDorsal: [0.75, 0.8],
    eye: [0.26, 0.3],
    gills: [0.32, 0.4],
    tint: [0.68, 0.66, 0.62],
  },
  // Squid: no pectorals or tail — the arms are stamped separately as strands.
  squid: {
    halfWidth: squidHalfWidth,
    pectoral: [1, 1, 1, 0],
    falcate: false,
    pelvic: [1, 1, 1, 0],
    caudal: 0,
    dorsal: [1, 1],
    secondDorsal: [1, 1],
    eye: [0.695, 0.735],
    gills: [1, 1],
    tint: [0.94, 0.88, 0.9],
  },
  // Jellyfish: a half-domed bell, arms and a marginal curtain behind it.
  jelly: {
    halfWidth: jellyHalfWidth,
    pectoral: [1, 1, 1, 0],
    falcate: false,
    pelvic: [1, 1, 1, 0],
    caudal: 0,
    dorsal: [1, 1],
    secondDorsal: [1, 1],
    eye: [1, 1],
    gills: [1, 1],
    tint: [0.86, 0.87, 1],
  },
};

const KINDS = Object.keys(SHAPES) as SharkKind[];

/**
 * Where the manta's disc ends and the whip tail begins, along the spine.
 * Rays are driven differently from sharks: the disc must stay rigid, because a
 * travelling body wave shears it (each station's cross-section follows the local
 * tangent, and the disc is ~1 body-length wide). Only the tail behind this
 * point sways, and the wing tips beat by modulating the disc's projected width.
 */
const MANTA_DISC_END = 0.62;

/**
 * Mega-stage proportions per species. These deliberately push each animal past
 * its modern silhouette: heavier bodies, longer snouts, oversized tails and a
 * row of dorsal plates — a primordial, near-mythical build rather than a scale-up.
 */
/**
 * Per-species barbel/tendril styles, in body coordinates.
 * `root` — station behind the snout tip where the barbel leaves the body (the mouth corner).
 * `len`  — its length, `tilt` — angle from the spine's forward axis toward the flank, so
 *          the tendril runs outward and slightly aft rather than hugging the flank.
 */
const BARBELS: Record<
  SharkKind,
  {
    root: number;
    len: number;
    tilt: number;
    thick: number;
    /** Mega crown spurs per side: [tilt offset, length scale, thickness scale]. */
    crown: [number, number, number][];
  }
> = {
  classic:     { root: 0.035, len: 0.1,   tilt: 1.08, thick: 0.011,  crown: [[-0.26, 0.62, 0.7]] },
  hammerhead:  { root: 0.03,  len: 0.065, tilt: 1.19, thick: 0.0085, crown: [[-0.22, 0.55, 0.65], [0.28, 0.46, 0.6]] },
  tiger:       { root: 0.04,  len: 0.12,  tilt: 1.05, thick: 0.012,  crown: [[-0.2, 0.8, 0.8], [0.24, 0.68, 0.74]] },
  zebra:       { root: 0.032, len: 0.145, tilt: 0.96, thick: 0.011,  crown: [[-0.3, 0.5, 0.6], [0.02, 0.62, 0.62], [0.3, 0.42, 0.55]] },
  mako:        { root: 0.04,  len: 0.09,  tilt: 1.13, thick: 0.008,  crown: [[-0.34, 0.75, 0.7]] },
  thresher:    { root: 0.03,  len: 0.16,  tilt: 0.87, thick: 0.009,  crown: [[-0.28, 0.85, 0.7], [0.3, 0.7, 0.65]] },
  nurse:       { root: 0.038, len: 0.05,  tilt: 1.05, thick: 0.011,  crown: [[-0.18, 0.9, 0.9]] },
  whaleshark:  { root: 0.04,  len: 0.032, tilt: 1.1,  thick: 0.006,  crown: [] },
  manta:       { root: 0.03,  len: 0.001, tilt: 1.0,  thick: 0.002,  crown: [] },
  stingray:    { root: 0.03,  len: 0.001, tilt: 1.0,  thick: 0.002,  crown: [] },
  sawshark:    { root: 0.03,  len: 0.001, tilt: 1.0,  thick: 0.002,  crown: [] },
  squid:       { root: 0.03,  len: 0.001, tilt: 1.0,  thick: 0.002,  crown: [] },
  jelly:       { root: 0.03,  len: 0.001, tilt: 1.0,  thick: 0.002,  crown: [] },
};

const MEGA: Record<SharkKind, { bulk: number; snout: number; tail: number; fin: number; hammer: number }> = {
  classic:     { bulk: 1.14, snout: 1.16, tail: 1.25, fin: 1.16, hammer: 1 },
  hammerhead:  { bulk: 1.12, snout: 1.05, tail: 1.25, fin: 1.16, hammer: 1.12 },
  tiger:       { bulk: 1.18, snout: 1.2,  tail: 1.22, fin: 1.16, hammer: 1 },
  zebra:       { bulk: 1.08, snout: 1.08, tail: 1.45, fin: 1.08, hammer: 1 },
  mako:        { bulk: 1.04, snout: 1.28, tail: 1.38, fin: 1.14, hammer: 1 },
  thresher:    { bulk: 1.0,  snout: 1.06, tail: 1.8,  fin: 1.2,  hammer: 1 },
  nurse:       { bulk: 1.2,  snout: 1.06, tail: 1.16, fin: 1.1,  hammer: 1 },
  whaleshark:  { bulk: 1.12, snout: 1.02, tail: 1.25, fin: 1.15, hammer: 1 },
  manta:       { bulk: 1.08, snout: 1.02, tail: 1.2,  fin: 1.05, hammer: 1 },
  stingray:    { bulk: 1.06, snout: 1.02, tail: 1.2,  fin: 1.05, hammer: 1 },
  sawshark:    { bulk: 1.1,  snout: 1.15, tail: 1.15, fin: 1.1,  hammer: 1 },
  squid:       { bulk: 1.08, snout: 1.05, tail: 1.2,  fin: 1.08, hammer: 1 },
  jelly:       { bulk: 1.1,  snout: 1.02, tail: 1.15, fin: 1.05, hammer: 1 },
};

/** A global wash over every species colour: muted, then lifted toward white. ?wash=0 turns it off. */
const WASH_OFF = params.get("wash") === "0";
const WASH_SAT = WASH_OFF ? 1 : 0.68;
const WASH_LIGHT = WASH_OFF ? 0 : 0.32;
/** ?sat=1.25 — how far every species colour is pushed away from grey. */
const SAT_BOOST = clamp(Number(params.get("sat")) || 1.25, 0.5, 2.5);

/**
 * Colour-string cache. `drawSharks` asks for two strings per filled cell per
 * frame — tens of thousands of template literals a second, which showed up as
 * ~5% GC. Quantising the inputs and reusing the string removes that churn; the
 * shade ramp is already continuous, so 1/60 of a shade is invisible.
 */
const washCache = new Map<number, string>();
const MAX_WASH_CACHE = 30000;

/** Mix toward luminance (t = 1 keeps colour), apply the wash, then lighten toward white. */
function desaturate(r: number, g: number, b: number, t: number) {
  const rr = Math.round(clamp(r, 0, 255));
  const gg = Math.round(clamp(g, 0, 255));
  const bb = Math.round(clamp(b, 0, 255));
  const tb = Math.max(0, Math.min(127, Math.round(t * 60)));
  const key = ((rr << 16) | (gg << 8) | bb) * 128 + tb;
  const cached = washCache.get(key);
  if (cached !== undefined) return cached;

  const l = 0.299 * rr + 0.587 * gg + 0.114 * bb;
  // Above 1 the colour is pushed *past* its own chroma, which is what makes the whole
  // cast one notch more vivid rather than each species drifting to a different hue.
  const s = (tb / 60) * WASH_SAT * SAT_BOOST;
  const wash = (c: number) => {
    const muted = l + (c - l) * s;
    const out = muted + (255 - muted) * WASH_LIGHT;
    return Math.round(clamp(out, 0, 255));
  };
  const out = `rgb(${wash(rr)},${wash(gg)},${wash(bb)})`;
  if (washCache.size >= MAX_WASH_CACHE) washCache.clear();
  washCache.set(key, out);
  return out;
}

function inTriangle(
  px: number, py: number,
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number,
) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** Visible dark-grey cell grid, snapped to device pixels. Shared with the sidebar backdrop. */
export function paintGrid(g: CanvasRenderingContext2D, W: number, H: number, cw: number, ch: number, dpr: number, light = false) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.strokeStyle = light ? "rgba(0,0,0,0.04)" : "rgba(255,255,255,0.055)";
  g.lineWidth = 1;
  g.beginPath();
  for (let c = 0; c <= Math.ceil(W / cw); c++) {
    const x = Math.round(c * cw * dpr) + 0.5;
    g.moveTo(x, 0);
    g.lineTo(x, H * dpr);
  }
  for (let r = 0; r <= Math.ceil(H / ch); r++) {
    const y = Math.round(r * ch * dpr) + 0.5;
    g.moveTo(0, y);
    g.lineTo(W * dpr, y);
  }
  g.stroke();
}

export class AsciiRenderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private width = 0;
  private height = 0;
  /** No seabed: the canvas keeps its alpha and only animals get painted. */
  private transparent = false;
  /** Optional wash colour for the animals (see washInk). */
  private inkTint: [number, number, number] | null = null;
  private inkMix = 0;
  private cw = 12;
  private ch = 18;
  private cols = 0;
  private rows = 0;
  private fontFamily = "ui-monospace, Menlo, monospace";

  private dotKind = new Uint8Array(0); // 0 none, 1 blue, 2 green, 3 red, 4 pale
  private dotPhase = new Float32Array(0);
  private dotFreq = new Float32Array(0);
  private energy = new Float32Array(0);
  private energyTmp = new Float32Array(0);
  /** Separate, gentler field for the drag trail so it never competes with a click. */
  private trail = new Float32Array(0);
  private trailTmp = new Float32Array(0);
  private heat = new Float32Array(0);
  private bucketOf = new Uint8Array(0);
  private bucketOrder = new Int32Array(0);
  private bucketCounts = new Int32Array(DOT_RGB.length * ALPHA_LEVELS + 1);
  /** Counting-sort scratch, reused so drawDots allocates nothing per frame. */
  private bucketStarts = new Int32Array(DOT_RGB.length * ALPHA_LEVELS + 1);
  private bucketCursor = new Int32Array(DOT_RGB.length * ALPHA_LEVELS + 1);
  private dotStyles: string[] = [];

  private sharkFlag = new Uint8Array(0);
  private sharkShade = new Float32Array(0);
  private sharkKey = new Uint32Array(0);
  private sharkDepth = new Float32Array(0);
  /** Per-cell saturation multiplier: smaller sharks fade toward grey. */
  private sharkSat = new Float32Array(0);
  private sharkKind = new Uint8Array(0);
  /** Life stage 0..5 per cell, so tint/pattern can vary inside one frame. */
  private sharkStage = new Uint8Array(0);
  /** Cells darkened by a shark's shadow on the seabed. */
  private sharkShadow = new Uint8Array(0);
  /** Boundary cells of a shark, drawn as a contour so the silhouette reads as inked. */
  private sharkRim = new Uint8Array(0);
  /** How strongly each cell's shark wants that contour: small animals fade it out. */
  private sharkRimK = new Float32Array(0);
  /** Cells where a fin meets the body, drawn as a soft seam. */
  private sharkSeam = new Uint8Array(0);
  /** Scratch coverage field for the drifters' arms and tentacles. */
  private armCov = new Float32Array(0);
  private armShade = new Float32Array(0);
  private armTouch: number[] = [];
  /** Direction class per strand cell (0 |, 1 /, 2 -, 3 \\), so a tentacle reads as a line. */
  private armGlyph = new Uint8Array(0);
  /** Last drag position, so the trail can be stamped along the travelled segment. */
  private lastPointer = { x: 0, y: 0, valid: false };
  private spine = new Float32Array(SHARK_NODES * 2);
  private arc = new Float32Array(SHARK_NODES);
  private arcTotal = 1;
  private shape = SHAPES.classic;
  private stage = 3;
  private kindName: SharkKind = "classic";
  private heading = 0;
  private bulk = 1;
  private finScale = 1;
  private hammerScale = 1;
  private hammerCurve = 1;
  private dorsalScale = 1;
  /** 0 for small sharks, 1 when the animal spans enough cells for fine fin detail. */
  private fine = 0;
  private sharkId = 0;
  private finTipLeft = 0;
  private finTipRight = 0;
  /** Lateral spread of the hand-traced pectorals when the shark banks into a turn. */
  private finSpreadLeft = 1;
  private finSpreadRight = 1;
  /** Hand-traced silhouette for the current species, or undefined to use the analytic shape. */
  private mask: MaskSpec | undefined = undefined;
  /** Hand-traced cephalofoil, used on its own when only hammerhead heads are overridden. */
  private headMask: MaskPoly | undefined = undefined;
  /** Body half-width at the barbel root, so tendrils leave a fixed point at the mouth. */
  private barbelRootW = 0;
  // Scratch outputs of sampleShark(), to avoid allocating per sample.
  private hitFlag = 0;
  private hitShade = 0;
  private hitS = 0;
  private hitV = 0;
  private hitDist = 0;
  /** Phase of the shark being rasterized, for the manta's wing beat. */
  private phase = 0;

  /** Cells holding a fish this frame (frame stamp); dots skip them. */
  private fishStamp = new Uint32Array(0);
  /** Species index of the fish occupying each cell, so each kind gets its own glyph. */
  private fishKind = new Uint8Array(0);
  /** Direction tick per fish cell (0 横 / 1 ↘ / 2 竖 / 3 ↙), see dirIndex(). */
  private fishGlyph = new Uint8Array(0);
  /** 见 setFishDirMode / setFishDirGlyphs：靶场里可以现场改。 */
  private fishDirMode = DEFAULT_FISH_DIR;
  private fishDirGlyphs: string[] = [...FISH_DIR_GLYPHS];
  private frameId = 0;
  /** Fish cells bucketed by brightness; each species gets its own ink. */
  private fishBuckets: number[][] = FISH_ALPHAS.map(() => []);
  /** 按当前 LIGHT 预生成的鱼体墨色，setLight() 时重建。 */
  private fishStylesByKind: string[][] = [];

  /**
   * `alpha: true` gives a see-through canvas with no seabed: only the animals
   * are painted, so the same renderer can put real fish on another page's
   * background without dragging the ocean with it.
   */
  constructor(
    private canvas: HTMLCanvasElement,
    opts: { alpha?: boolean } = {},
  ) {
    this.transparent = opts.alpha === true;
    const ctx = canvas.getContext("2d", { alpha: this.transparent });
    if (!ctx) throw new Error("2D canvas unavailable");
    this.ctx = ctx;
    this.buildPalette();
  }

  /**
   * 按当前 LIGHT 预生成点阵和鱼体的颜色表。这些值以前在构造时算一次就缓存了，
   * 所以运行时切主题只换底色、鱼和点还留着旧配色。切主题要走这里重建。
   */
  private buildPalette() {
    this.dotStyles = [];
    for (let c = 0; c < DOT_RGB.length; c++) {
      const [r, g, b] = DOT_RGB[c];
      for (let l = 0; l < ALPHA_LEVELS; l++) {
        // A click and a drag are the same gesture and must read the same weight: the wake
        // is drawn at exactly the drag trail's alpha (0.55) instead of sinking to black.
        const a = c === WAKE
          ? WAKE_ALPHA
          : LIGHT
            ? ((l + 1) / ALPHA_LEVELS) * 0.5
            : (DOT_BASE_ALPHA[c] * (l + 1)) / ALPHA_LEVELS;
        this.dotStyles.push(
          LIGHT
            ? c === WAKE
              ? LIGHT_WAKE
              : `rgba(26,28,32,${a.toFixed(3)})`
            : `rgba(${r},${g},${b},${a.toFixed(3)})`,
        );
      }
    }
    this.fishStylesByKind = FISH_COLORS.map(([r, g, b]) =>
      FISH_ALPHAS.map((a) =>
        LIGHT
          ? `rgba(${r},${g},${b},${Math.min(1, 0.5 + a * 0.55).toFixed(3)})`
          : `rgba(230,238,255,${a})`,
      ),
    );
  }

  /** 切换明暗调色板并重建所有缓存色表（不碰世界状态）。 */
  setLight(light: boolean) {
    LIGHT = light;
    this.buildPalette();
  }

  get cellWidth() {
    return this.cw;
  }

  get cellHeight() {
    return this.ch;
  }

  setFontFamily(family: string) {
    if (family) this.fontFamily = family;
  }

  /** `cell` pins the grid instead of deriving it from the width (see sidebar fish). */
  resize(width: number, height: number, dpr: number, cell?: number) {
    const prevCols = this.cols;
    const prevRows = this.rows;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    // 3px is the floor: below that the glyph and the block merge into a smear.
    this.cw = clamp(Math.round(cell ?? width / COLS_TARGET), 3, 13);
    this.ch = Math.round(this.cw * 1.45);
    this.cols = Math.ceil(width / this.cw);
    this.rows = Math.ceil(height / this.ch);

    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);

    // alpha:false 的画布初始就是一整块**不透明黑**。这块画布铺满视口，而第一帧
    // render() 还没跑——那段空窗期里用户看到的就是这块黑（跟系统明暗无关）。
    // 这里按当前主题先填一层底色，成本只有一次 fillRect。
    // 透明画布不能填：那会把别人家的背景盖住。
    if (!this.transparent) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.fillStyle = baseFill();
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    const n = this.cols * this.rows;
    if (this.cols !== prevCols || this.rows !== prevRows) {
      this.dotKind = new Uint8Array(n);
      this.dotPhase = new Float32Array(n);
      this.dotFreq = new Float32Array(n);
      this.energy = new Float32Array(n);
      this.energyTmp = new Float32Array(n);
      this.trail = new Float32Array(n);
      this.trailTmp = new Float32Array(n);
      this.heat = new Float32Array(n);
      this.bucketOf = new Uint8Array(n);
      this.bucketOrder = new Int32Array(n);
      this.sharkFlag = new Uint8Array(n);
      this.sharkShade = new Float32Array(n);
      this.sharkKey = new Uint32Array(n);
      this.sharkDepth = new Float32Array(n);
      this.sharkSat = new Float32Array(n);
      this.sharkKind = new Uint8Array(n);
      this.sharkStage = new Uint8Array(n);
      this.sharkShadow = new Uint8Array(n);
      this.sharkRim = new Uint8Array(n);
      this.sharkRimK = new Float32Array(n);
      this.sharkSeam = new Uint8Array(n);
      this.fishStamp = new Uint32Array(n);
      this.fishKind = new Uint8Array(n);
      this.fishGlyph = new Uint8Array(n);
    }

    for (let i = 0; i < n; i++) {
      const col = i % this.cols;
      const row = (i / this.cols) | 0;
      // No ambient dots: the grid stays black. Only the cyan wake lights cells.
      this.dotKind[i] = 0;
      this.dotPhase[i] = hash3(col, row, 23) * Math.PI * 2;
      this.dotFreq[i] = 0.3 + hash3(col, row, 37) * 1.1;
    }
  }

  /** Clear transient wakes/trails after a reseed. */
  clearEffects() {
    this.trail.fill(0);
    this.trailTmp.fill(0);
    this.heat.fill(0);
    this.energy.fill(0);
    this.energyTmp.fill(0);
    this.lastPointer.valid = false;
  }

  render(world: World, dt: number) {
    const { ctx, dpr, cols, ch } = this;
    if (cols === 0) return;
    const t = world.time;

    this.consumeEvents(world);
    this.rasterizeSharks(world.sharks, t);
    this.depositWake(world);
    this.diffuse(dt);

    // 直接铺底色 + 网格，不再维护一张与主画布同尺寸的背景画布：省一块整屏
    // 后备存储（本机约 7–11 MB，4K@2 约 130 MB），也省掉每帧一次整屏 blit。
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!this.transparent) {
      ctx.fillStyle = baseFill();
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      if (GRID) paintGrid(ctx, this.width, this.height, this.cw, this.ch, dpr, LIGHT);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.markFish(world);
    this.drawDots(t);
    this.drawTrail();

    ctx.font = `600 ${Math.round(ch * 0.74)}px ${this.fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    this.drawHeat();
    this.drawFish();
    this.drawSharks(t);
  }

  /**
   * Animals only: same rasteriser, same glyphs, same ink as the new tab — but
   * on a cleared, transparent canvas with no seabed, dots or wake. Used to put
   * real sharks in another page's margins.
   */
  renderSharks(sharks: Shark[], t: number) {
    const { ctx, dpr, cols, ch } = this;
    if (cols === 0) return;
    this.rasterizeSharks(sharks, t);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `600 ${Math.round(ch * 0.74)}px ${this.fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    this.drawSharks(t);
    this.washInk();
  }

  /**
   * A single translucent wash over everything just painted, clipped to the
   * painted pixels by `source-atop`. The alpha channel is untouched, so the
   * glyph texture survives — this re-colours the animal without re-deriving
   * per-cell inks.
   */
  private washInk() {
    if (!this.inkTint || this.inkMix <= 0) return;
    const { ctx } = this;
    const [r, g, b] = this.inkTint;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-atop";
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${this.inkMix})`;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.restore();
  }

  /** Tint the animals toward an RGB colour; 0 = leave the species ink alone. */
  setInkTint(rgb: [number, number, number] | null, mix = 0) {
    this.inkTint = rgb;
    this.inkMix = mix;
  }

  /** 小鱼群的字符模式，见 DEFAULT_FISH_DIR。 */
  setFishDirMode(mode: number) {
    this.fishDirMode = mode | 0;
  }

  /** 四个方向各自用的字符：横 / ↘ / 竖 / ↙。 */
  setFishDirGlyphs(glyphs: string[]) {
    if (glyphs.length === 4 && glyphs.every((g) => g.length > 0)) {
      this.fishDirGlyphs = [...glyphs];
    }
  }

  // ── simulation → field ──────────────────────────────────────────────

  private cellIndex(x: number, y: number) {
    const c = Math.floor(x / this.cw);
    const r = Math.floor(y / this.ch);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  private stamp(field: Float32Array, x: number, y: number, radius: number, amount: number) {
    const c0 = Math.floor(x / this.cw);
    const r0 = Math.floor(y / this.ch);
    for (let r = r0 - radius; r <= r0 + radius; r++) {
      for (let c = c0 - radius; c <= c0 + radius; c++) {
        if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
        const d = Math.hypot(c - c0, (r - r0) * 1.4);
        if (d > radius + 0.5) continue;
        const i = r * this.cols + c;
        field[i] = Math.min(1.6, field[i] + amount * (1 - d / (radius + 1)));
      }
    }
  }

  private consumeEvents(world: World) {
    for (const e of world.events) {
      if (e.kind === "eat") {
        this.stamp(this.heat, e.x, e.y, 2, 1);
        this.stamp(this.energy, e.x, e.y, 3, 0.9);
      } else {
        // Click uses the same small dot mark as the drag trail, not a heavy
        // glyph disc.
        const p = e.power ?? 1;
        this.stamp(this.trail, e.x, e.y, Math.max(2, Math.round(7 * p)), 1.3 * p);
      }
    }
    world.events.length = 0;
  }

  private depositWake(world: World) {
    if (world.chart) return;
    const { energy, trail, cw } = this;
    for (const f of world.fish) {
      if (!f.alive) continue;
      const i = this.cellIndex(f.x, f.y);
      if (i >= 0) energy[i] = Math.min(1.6, energy[i] + 0.012 + f.alarm * 0.03);
    }
    for (const sh of world.sharks) {
      // The tail sweeps the most water.
      for (let k = SHARK_NODES - 6; k < SHARK_NODES; k++) {
        const i = this.cellIndex(sh.nodes[k * 2], sh.nodes[k * 2 + 1]);
        if (i >= 0) energy[i] = Math.min(1.6, energy[i] + 0.05 + sh.speed * 0.0012);
      }
    }
    if (world.pointer.active) {
      const p = world.pointer;
      if (p.down) {
        // Stamp the whole segment travelled since last frame: a continuous tail,
        // not a row of separate rings. Short segments still get one stamp.
        if (!this.lastPointer.valid) {
          this.lastPointer.x = p.x;
          this.lastPointer.y = p.y;
          this.lastPointer.valid = true;
        }
        const dx = p.x - this.lastPointer.x;
        const dy = p.y - this.lastPointer.y;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (cw * 0.7)));
        // Every sampled point must clear the wake threshold (0.45) on its own,
        // otherwise a fast drag lays down energy that never becomes visible.
        const each = 0.9;
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          this.stamp(trail, this.lastPointer.x + dx * t, this.lastPointer.y + dy * t, 1, each);
        }
        this.lastPointer.x = p.x;
        this.lastPointer.y = p.y;
      } else {
        this.lastPointer.valid = false;
        this.stamp(energy, p.x, p.y, 1, 0.08);
      }
    } else {
      this.lastPointer.valid = false;
    }
  }

  /** Blur + decay so wakes spread out like ripples and fade. */
  private diffuse(dt: number) {
    const { cols, rows, energy, energyTmp: tmp, heat, trail, trailTmp: ttmp } = this;
    const decay = Math.exp(-dt * 1.5);
    const trailDecay = Math.exp(-dt * 1.9);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const l = c > 0 ? energy[i - 1] : energy[i];
        const rt = c < cols - 1 ? energy[i + 1] : energy[i];
        const u = r > 0 ? energy[i - cols] : energy[i];
        const d = r < rows - 1 ? energy[i + cols] : energy[i];
        tmp[i] = (energy[i] * 4 + l + rt + u + d) * 0.125 * decay;

        const tl = c > 0 ? trail[i - 1] : trail[i];
        const tr = c < cols - 1 ? trail[i + 1] : trail[i];
        const tu = r > 0 ? trail[i - cols] : trail[i];
        const td = r < rows - 1 ? trail[i + cols] : trail[i];
        ttmp[i] = (trail[i] * 4 + tl + tr + tu + td) * 0.125 * trailDecay;
      }
    }
    this.energy = tmp;
    this.energyTmp = energy;
    this.trail = ttmp;
    this.trailTmp = trail;
    const heatDecay = Math.exp(-dt * 2.2);
    for (let i = 0; i < heat.length; i++) heat[i] *= heatDecay;
  }

  // ── sharks ──────────────────────────────────────────────────────────

  /**
   * Drifters (squid, jellyfish) are drawn in the prototype lab's own frame:
   * a body centre 0.45L behind the snout, one probe for the silhouette, and
   * explicit polylines for the arms — all in a single pass. Body and arms share
   * one coordinate system, so they can never be stitched together from two
   * different ones ("断身").
   */
  private rasterDrifter(
    sh: Shark,
    L: number,
    kindIndex: number,
    sat: number,
    stage: number,
    rimK: number,
    t: number,
  ) {
    const { cols, rows, cw, ch } = this;
    const n = cols * rows;
    if (this.armCov.length !== n) {
      this.armCov = new Float32Array(n);
      this.armShade = new Float32Array(n);
    }
    if (this.armGlyph.length !== n) this.armGlyph = new Uint8Array(n);
    const armCov = this.armCov;
    const armShade = this.armShade;
    const armGlyph = this.armGlyph;
    const touched = this.armTouch;
    touched.length = 0;

    const kind = sh.kind;
    const cos = Math.cos(sh.heading);
    const sin = Math.sin(sh.heading);
    // The snout leads; the body centre sits 0.45L behind it (lab convention).
    const cx = this.spine[0] - cos * 0.45 * L;
    const cy = this.spine[1] - sin * 0.45 * L;
    const uFront = 0.45 * L;
    const pulseSin = Math.sin(sh.phase * (kind === "squid" ? 2.2 : 0.5));
    const bend = clamp(sh.turn * 0.55, -0.7, 0.7);

    let hitFlag = 0;
    let hitShade = 0;
    let hitDist = 0;
    let hitS = 0;
    let hitV = 0;

    // Jellyfish bell: a genuine disc seen from above — a width profile would
    // leave it with a straight trailing edge and read as a slab.
    const BELL_U = 0.15;
    const BELL_RU = 0.22;
    const BELL_RV = 0.235;

    let probe: (px: number, py: number) => boolean;

    if (kind === "jelly") {
      const bu = BELL_U * L;
      const ru = BELL_RU * L * (1 - 0.03 * pulseSin);
      const rv = BELL_RV * L * (1 + 0.09 * pulseSin);
      const rearOf = (vv: number) => -0.18 * ru + 0.16 * ru * (vv / rv) * (vv / rv);
      probe = (px, py) => {
        const dx = px - cx;
        const dy = py - cy;
        const u = dx * cos + dy * sin;
        let v = -dx * sin + dy * cos;
        // Trail the bell into the turn.
        v -= bend * smoothstep(0.2, 0.55, (uFront - u) / L) * L * 0.5;
        const uu = u - bu;
        const rear = rearOf(v);
        const q = Math.hypot(uu / ru, v / rv);
        hitDist = Math.max(q - 1, 0) * Math.min(ru, rv);
        if (q > 1 || uu < rear) return false;
        // Treat the margin as a rim too, so the whole silhouette is closed.
        const cutK = 1 - clamp((uu - rear) / (0.5 * ru), 0, 1);
        const across = Math.max(q, cutK);
        const facing = across * 0.2;
        let shade = 0.58 - across * across * 0.42 + facing;
        let flag = FLAG_BODY;
        if (across > 0.9) {
          // Bell margin: a bright rim, one cell wide.
          flag = FLAG_RIDGE;
          shade = 0.9;
        } else {
          // Radial canals: four spokes from the stomach to the rim.
          const ang = Math.atan2(v / rv, uu / ru);
          if (across > 0.32 && Math.abs(Math.sin(2 * ang)) < 0.13) {
            flag = FLAG_MARK;
            shade = 0.52;
          }
          // Four gonads: the pale clover ringing the stomach.
          for (let sy = -1; sy <= 1; sy += 2) {
            for (let sx = -1; sx <= 1; sx += 2) {
              const gx = (uu - sx * 0.36 * ru) / (0.16 * ru);
              const gy = (v - sy * 0.36 * rv) / (0.16 * rv);
              if (gx * gx + gy * gy < 1) {
                flag = FLAG_MARK;
                shade = 0.46;
              }
            }
          }
          if (Math.hypot(uu / ru, v / rv) < 0.11) {
            flag = FLAG_BODY;
            shade = Math.max(shade, 0.85);
          }
        }
        hitFlag = flag;
        hitShade = clamp(shade, 0.02, 1);
        hitS = (uFront - u) / L;
        hitV = v;
        return true;
      };
    } else {
      // Squid: pointed mantle tip leading, fin lobes, collar, head, arm crown.
      const widthAt = (s: number) => {
        const mantle = smoothstep(0.03, 0.2, s) * (1 - smoothstep(0.42, 0.62, s));
        return squidHalfWidth(s) * L * (1 - 0.09 * mantle * pulseSin);
      };
      probe = (px, py) => {
        const dx = px - cx;
        const dy = py - cy;
        const u = dx * cos + dy * sin;
        let v = -dx * sin + dy * cos;
        const s = (uFront - u) / L;
        v -= bend * smoothstep(0.25, 1, s) * L * 0.5;
        hitDist = 0;
        if (s < 0 || s > 1) return false;
        const w = widthAt(s);
        if (w <= 0) return false;
        const d = Math.abs(v);
        if (d > w) {
          hitDist = d - w;
          return false;
        }
        const across = d / w;
        const facing = across * 0.2;
        let shade = 0.58 - across * across * 0.42 + facing;
        let flag = FLAG_BODY;
        // Mantle midline ridge, then the seam where the fins leave the mantle.
        if (s > 0.06 && s < 0.66 && across < 0.07) shade = Math.max(shade, 0.84);
        if (s > 0.2 && s < 0.235 && across > 0.45) shade *= 0.45;
        if (s > 0.045 && s < 0.375 && d > squidMantle(s) * L) {
          flag = FLAG_FIN;
          shade = 0.36 + across * 0.2;
        } else if (s > 0.695 && s < 0.735 && across > 0.55) {
          flag = FLAG_EYE;
          shade = 0;
        } else if (s < 0.03) {
          shade = Math.max(shade, 0.72);
        }
        hitFlag = flag;
        hitShade = clamp(shade, 0.02, 1);
        hitS = s;
        hitV = v;
        return true;
      };
    }

    // Cull box: the creature's local rect rotated into world space.
    let bx0 = Infinity;
    let bx1 = -Infinity;
    let by0 = Infinity;
    let by1 = -Infinity;
    for (const [uu, vv] of [
      [0.55 * L, -0.4 * L],
      [0.55 * L, 0.4 * L],
      [-1.5 * L, -0.4 * L],
      [-1.5 * L, 0.4 * L],
    ]) {
      const px = cx + cos * uu - sin * vv;
      const py = cy + sin * uu + cos * vv;
      bx0 = Math.min(bx0, px);
      bx1 = Math.max(bx1, px);
      by0 = Math.min(by0, py);
      by1 = Math.max(by1, py);
    }
    const c0 = clamp(Math.floor(bx0 / cw), 0, cols - 1);
    const c1 = clamp(Math.ceil(bx1 / cw), 0, cols - 1);
    const r0 = clamp(Math.floor(by0 / ch), 0, rows - 1);
    const r1 = clamp(Math.ceil(by1 / ch), 0, rows - 1);

    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const x = c * cw;
        const y = r * ch;
        const centerHit = probe(x + cw / 2, y + ch / 2);
        let hits = centerHit ? 1 : 0;
        let sAt = hitS;
        let vAt = hitV;
        for (let k = 0; k < SUBSAMPLES.length; k += 2) {
          if (probe(x + SUBSAMPLES[k] * cw, y + SUBSAMPLES[k + 1] * ch)) hits++;
        }
        if (hits === 0) continue;
        const coverage = hits / 3;
        const i = r * cols + c;
        // Body-anchored key so each glyph rides along with the skin.
        const key =
          (hash3(Math.round(sAt * 52), Math.round(vAt / (cw * 0.9)), sh.id) * 4294967295) >>> 0;
        this.sharkKey[i] = key;
        this.sharkDepth[i] = sh.depth;
        this.sharkSat[i] = sat;
        this.sharkKind[i] = kindIndex;
        this.sharkStage[i] = stage;
        this.sharkRimK[i] = rimK;
        if (centerHit && coverage >= 0.6) {
          this.sharkFlag[i] = hitFlag;
          const flicker = (hash3(c, r, Math.floor(t * 6)) - 0.5) * 0.06;
          this.sharkShade[i] = clamp(hitShade + flicker, 0, 1);
        } else {
          this.sharkFlag[i] = FLAG_EDGE;
          this.sharkShade[i] = coverage;
        }
      }
    }

    // ── arms: explicit polylines, stamped into the same frame ──────────────
    const stamp = (px: number, py: number, rad: number, shade: number, glyph = 0) => {
      const span = Math.max(1.2, rad) + cw * 0.5;
      const ac0 = Math.max(0, Math.floor((px - span) / cw));
      const ac1 = Math.min(cols - 1, Math.ceil((px + span) / cw));
      const ar0 = Math.max(0, Math.floor((py - span) / ch));
      const ar1 = Math.min(rows - 1, Math.ceil((py + span) / ch));
      for (let r = ar0; r <= ar1; r++) {
        for (let c = ac0; c <= ac1; c++) {
          const d = Math.hypot((c + 0.5) * cw - px, (r + 0.5) * ch - py);
          if (d > span) continue;
          // One-cell anti-aliased ramp, so a strand thinner than the grid
          // lands on a glyph instead of a block.
          const v = clamp((span - d) / (cw * 1.1), 0, 1);
          const i = r * cols + c;
          if (v > armCov[i]) {
            if (armCov[i] === 0) touched.push(i);
            armCov[i] = v;
            armShade[i] = shade;
            armGlyph[i] = glyph;
          }
        }
      }
    };
    /** Direction class of a small screen-space step, for the strand's glyph. */
    const dirClass = (dx: number, dy: number) => {
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      if (ay > ax * 1.6) return 0; // |
      if (ay < ax * 0.5) return 2; // -
      return dx * dy > 0 ? 3 : 1; // \ : /
    };
    const strand = (pts: number[][], rad: number, shade: number, club = false) => {
      for (let q = 0; q < pts.length; q += 1) {
        // Look one step ahead (and back at the tip) for the strand's direction.
        const a = pts[Math.max(0, q - 1)];
        const b = pts[Math.min(pts.length - 1, q + 1)];
        const [px, py] = pts[q];
        stamp(px, py, rad, shade, dirClass(b[0] - a[0], b[1] - a[1]));
      }
      if (club) {
        const tip = pts[pts.length - 1];
        const cr = ch * 0.55;
        for (let a = -cr; a <= cr; a += cr * 0.5) {
          for (let b = -cr; b <= cr; b += cr * 0.5) {
            if (Math.hypot(a, b) > cr) continue;
            stamp(tip[0] + a, tip[1] + b, 1.2, 0.62);
          }
        }
      }
    };
    // The appendages hang from the OLD heading for a moment: that lag is what
    // makes a turn read as the animal swinging its arms, not the body rotating.
    // How a strand is drawn depends on how big the animal is ON THE GRID. A
    // 30-cell squid needs a stroke at least one cell wide or the arms vanish;
    // a small one with the same width turns into a smear of blocks.
    const cells = L / cw;
    const dense = cells >= 42;
    const armR = (base: number) => (dense ? ch * base * 1.25 : ch * base * 0.72);
    const lag = clamp(sh.turn * 0.35, -0.55, 0.55);
    const armCos = Math.cos(sh.heading - lag);
    const armSin = Math.sin(sh.heading - lag);
    const line = (
      u0: number,
      len: number,
      v0: (t: number) => number,
      sway: (t: number) => number,
      steps = 22,
    ) => {
      const pts: number[][] = [];
      for (let q = 0; q < steps; q += 1) {
        const t = q / (steps - 1);
        const u = u0 - t * len;
        const v = v0(t) + sway(t);
        pts.push([cx + armCos * u - armSin * v, cy + armSin * u + armCos * v]);
      }
      return pts;
    };

    if (kind === "squid") {
      const jet = clamp(0.5 + 0.5 * Math.sin(sh.phase * 2.2), 0, 1);
      const groups = [
        { n: 7, len: 0.52, rootSpread: 0.028, tipSpread: 0.13, sway: 0.035, r: armR(0.44), base: 0.775, shade: 0.56 },
        { n: 2, len: 0.84, rootSpread: 0.016, tipSpread: 0.03, sway: 0.03, r: armR(0.3), base: 0.76, shade: 0.54, club: true },
      ];
      for (const g of groups) {
        for (let i = 0; i < g.n; i += 1) {
          const spread = g.n === 1 ? 0 : (i / (g.n - 1) - 0.5) * 2;
          const ph = i * 1.7;
          const lenK = (0.86 + 0.28 * hash3(i, g.n, 1)) * L;
          const straight = 1 - 0.62 * jet;
          const pts = line(
            (0.45 - g.base) * L,
            g.len * lenK,
            (t) => spread * (g.rootSpread + (g.tipSpread - g.rootSpread) * t) * L,
            (t) => Math.sin(sh.phase * 1.1 - t * 3.4 + ph) * g.sway * (0.2 + t) * straight * L,
          );
          strand(pts, g.r, g.shade, Boolean(g.club));
        }
      }
    } else {
      const bu = BELL_U * L;
      const ru = BELL_RU * L * (1 - 0.03 * pulseSin);
      const rv = BELL_RV * L * (1 + 0.09 * pulseSin);
      // Four frilly oral arms hanging under the middle of the bell.
      for (let i = 0; i < 4; i += 1) {
        const spread = (i / 3 - 0.5) * 2;
        const len = (0.64 + 0.12 * hash3(i, 3, 2)) * L;
        const pts = line(
          bu - 0.06 * L,
          len,
          (t) => spread * 0.1 * L * (1 + 0.15 * t),
          (t) => Math.sin(sh.phase * 1.3 - t * 3.3 + i * 1.9) * 0.04 * (0.2 + t) * L,
          24,
        );
        strand(pts, armR(0.42), 0.58);
      }
      // Marginal curtain: roots along the flat margin, so the dome keeps a
      // clean round leading edge and the strands hang off the opening.
      const count = 9;
      for (let i = 0; i < count; i += 1) {
        const spread = (i / (count - 1) - 0.5) * 2;
        const v0 = spread * 0.92 * rv;
        const u0 = bu + (-0.18 * ru + 0.16 * ru * (v0 / rv) * (v0 / rv));
        const len = (0.72 + 0.22 * hash3(i, 5, 3)) * L;
        const pts = line(
          u0,
          len,
          (t) => v0 * (1 + 0.1 * t),
          (t) => Math.sin(sh.phase * 1.45 - t * 3.2 + i * 1.1) * 0.022 * (0.25 + t) * L,
          24,
        );
        strand(pts, armR(0.24), 0.56);
      }
    }

    for (const i of touched) {
      const cv = armCov[i];
      // The body always wins: a strand never paints over the mantle or bell.
      if (cv > 0.14 && !this.sharkFlag[i]) {
        // Big animals get solid strokes (a block plus a fin glyph), small ones
        // the directional line characters.
        this.sharkFlag[i] = dense ? FLAG_FIN : FLAG_TENDRIL;
        this.sharkShade[i] = 0.5 + 0.5 * cv;
        this.sharkKey[i] = (hash3(i, 7, sh.id) * 4294967295) >>> 0;
        this.sharkDepth[i] = sh.depth;
        this.sharkSat[i] = sat;
        this.sharkKind[i] = kindIndex;
        this.sharkStage[i] = stage;
        this.sharkRimK[i] = rimK;
      }
      armCov[i] = 0;
    }
  }

  /**
   * Classify one point against the current shark (spine/arc already built).
   * Body coordinates: s along the spine (0 snout → 1 tail), v across it.
   * Writes hit* fields and returns whether the point is on the shark.
   */
  private sampleShark(px: number, py: number, L: number) {
    const { spine, arc } = this;
    const N = SHARK_NODES;
    // Whale sharks have a straight leading edge: nothing in front of the snout.
    // The spine runs snout→tail, so the forward direction is snout minus the next node.
    if (this.kindName === "whaleshark") {
      const hx = spine[0] - spine[2];
      const hy = spine[1] - spine[3];
      if ((px - spine[0]) * hx + (py - spine[1]) * hy > 0) return false;
    }
    let best = Infinity;
    let bestS = 0;
    let bestSign = 1;
    let bestNx = 0;
    let bestNy = 0;
    for (let k = 0; k < N - 1; k++) {
      const ax = spine[k * 2];
      const ay = spine[k * 2 + 1];
      const sx = spine[(k + 1) * 2] - ax;
      const sy = spine[(k + 1) * 2 + 1] - ay;
      const len2 = sx * sx + sy * sy || 1;
      const u = clamp(((px - ax) * sx + (py - ay) * sy) / len2, 0, 1);
      const qx = ax + sx * u;
      const qy = ay + sy * u;
      const d2 = (px - qx) ** 2 + (py - qy) ** 2;
      if (d2 < best) {
        best = d2;
        const len = Math.sqrt(len2);
        bestS = (arc[k] + u * len) / this.arcTotal;
        bestSign = sx * (py - ay) - sy * (px - ax) >= 0 ? 1 : -1;
        bestNx = (-sy / len) * bestSign;
        bestNy = (sx / len) * bestSign;
      }
    }

    const a = Math.sqrt(best);
    const s = bestS;
    // Whale sharks: cut the front of the snout back a little.
    if (this.kindName === "whaleshark" && s < 0.055) return false;
    // Manta: two narrow cephalic fins projecting forward beside the mouth.
    if (this.kindName === "manta") {
      const hx = spine[0] - spine[2];
      const hy = spine[1] - spine[3];
      const hl = Math.hypot(hx, hy) || 1;
      const fx = hx / hl;
      const fy = hy / hl;
      const along = (px - spine[0]) * fx + (py - spine[1]) * fy;
      const lat = Math.abs((px - spine[0]) * -fy + (py - spine[1]) * fx);
      // The lobe runs from slightly BEHIND the snout line (t < 0) so its root
      // merges into the head; otherwise it floats in front of the thin snout.
      const fin = (len: number, c0: number, c1: number, w0: number, w1: number) => {
        const t = along / (L * len);
        if (t < -0.35 || t >= 1) return false;
        const tt = clamp(t, 0, 1);
        const center = L * (c0 + (c1 - c0) * tt * tt);
        const halfW = L * (w0 + (w1 - w0) * tt);
        return lat > center - halfW && lat < center + halfW;
      };
      if (along > -L * 0.06) {
        if (fin(0.18, 0.07, 0.03, 0.04, 0.018)) {
          this.hitFlag = FLAG_FIN;
          this.hitShade = 0.55;
          return true;
        }
        // Straight front margin: the disc stops at the snout line, so the
        // cephalic fins are the only things ahead of it.
        if (along > 0) return false;
      }
    }
    const u = s * L;
    const shape = this.shape;
    const mask = this.mask;
    const mega = this.stage === 5 ? MEGA[this.kindName] : null;
    // Mega animals remap the profile: a longer snout and a heavier mid-body.
    const sW = mega ? Math.pow(s, mega.snout) : s;
    // Streamlined plan: all bodies are slimmer than the original broad profile.
    // A hand-traced mask carries its own outline, so it skips the 0.86 squeeze.
    let w = (mask ? bodyHalfWidth(mask, sW) : shape.halfWidth(sW) * 0.86) * L * this.bulk;
    if (mega) w *= mega.bulk * (0.94 + 0.12 * Math.sin(Math.PI * s));
    if (this.kindName === "manta") {
      // Wing beat in top view: the outer wing loses projected span on the
      // upstroke, and the tip lags the root slightly. The disc itself does not
      // undulate — this is the only motion applied to the wing.
      const wing =
        smoothstep(0.06, 0.29, s) * (1 - smoothstep(0.29, MANTA_DISC_END, s));
      const lag = Math.max(0, (s - 0.06) / 0.23);
      w *= 1 - 0.17 * wing * Math.sin(this.phase - lag * 0.9);
    }
    this.hitDist = a;
    this.hitS = s;
    this.hitV = a * bestSign;

    if (this.headMask) {
      // Hand-traced cephalofoil: one wing polygon mirrored across the spine. The hammer
      // scale still shrinks it for juveniles and grows it for megas.
      const vScale = L * this.hammerScale;
      if (inPoly(this.headMask.pts, u / L, a / vScale)) {
        const r = Math.min(1, a / (L * 0.145 * this.hammerScale));
        this.hitFlag = r > 0.86 ? FLAG_EYE : FLAG_BODY;
        this.hitShade = r > 0.86 ? 0 : 0.64 - 0.2 * r;
        if (this.stage === 5 && this.megaMark(s, a * bestSign, L, r)) {
          this.hitFlag = FLAG_MARK;
          this.hitShade = 0.45;
        }
        return true;
      }
    } else {
      const head = this.shape.head;
      if (head && u < L * (head.sweep + head.depth + head.notch)) {
        // Cephalofoil: a wide wing across the snout, its tips swept back toward the eyes,
        // and on a great hammerhead a shallow notch in the middle of the front edge.
        const span = L * head.span * this.hammerScale;
        const r = a / span;
        const front = L * head.sweep * r * r * this.hammerCurve + L * head.notch * Math.max(0, 1 - r / 0.14);
        // Full depth almost to the tips, so the wing reads as a solid bar rather than a thin line.
        const depth = L * head.depth * (1 - 0.2 * r * r * r * r);
        // Whale sharks need a straight leading edge: exclude cells ahead of the
        // snout, which otherwise fill in as a rounded cap.
        const frontCut = this.kindName === "whaleshark" ? 1e-3 : front;
        if (r <= 1 && u >= frontCut && u <= front + depth) {
          this.hitFlag = r > 0.84 ? FLAG_EYE : FLAG_BODY;
          this.hitShade = r > 0.84 ? 0 : 0.62 - 0.2 * r + (u < front + L * 0.012 ? 0.1 : 0);
          if (this.stage === 5 && this.megaMark(s, a * bestSign, L, r)) {
            this.hitFlag = FLAG_MARK;
            this.hitShade = 0.45;
          }
          return true;
        }
      }
    }

    // Barbels: a straight tendril leaving the mouth corner, pointing outward and aft.
    // The root is a fixed point beside the mouth, so moving it never drags it along the
    // flank, and the direction is independent of how the head happens to widen.
    // A mega mako keeps a clean snout — the crown tendrils read as extra
    // whiskers rather than a bigger fish.
    if (this.kindName === "nurse" || (this.stage === 5 && this.kindName !== "mako")) {
      const st = BARBELS[this.kindName];
      const du = u - L * st.root;
      const dv = a - this.barbelRootW;
      const tendril = (tilt: number, lenF: number, thickF: number) => {
        const dirU = Math.cos(tilt);
        const dirV = Math.sin(tilt);
        const proj = du * dirU + dv * dirV;
        const len = L * st.len * lenF;
        if (proj < 0 || proj > len) return false;
        const perp = Math.abs(du * dirV - dv * dirU);
        const t = proj / len;
        const half = L * st.thick * thickF * (1 - 0.75 * t) + L * 0.0015;
        return perp <= half;
      };
      // Mega crown spurs are parked for now: every stage keeps the single
      // tendril pair, so no species grows extra spikes at mega size.
      const crown = tendril(st.tilt, 1, 1);
      if (crown) {
        this.hitFlag = FLAG_FIN;
        this.hitShade = 0.52;
        return true;
      }
    }

    if (a <= w) {
      const across = a / (w || 1);
      // Rounded back lit from the top-left; flanks fall off into shadow.
      const facing = (bestNx * -0.6 + bestNy * -0.8) * across;
      let shade = 0.58 - across * across * 0.42 + facing * 0.26;
      let flag = FLAG_BODY;
      const dMid = (shape.dorsal[0] + shape.dorsal[1]) / 2;
      const dHalf = ((shape.dorsal[1] - shape.dorsal[0]) / 2) * this.dorsalScale;
      const young = this.stage <= 1;
      const dT = (s - (dMid - dHalf)) / (2 * dHalf);
      const acrossMax = 0.3 * this.dorsalScale * (1 - 0.38 * smoothstep(0.45, 1, dT));
      if (dT >= 0 && dT <= 1 && across < acrossMax) {
        // First dorsal fin: swept leading edge, tapered trailing edge, fin rays.
        flag = FLAG_RIDGE;
        const rays = 0.5 + 0.5 * Math.sin(dT * 24);
        shade = 0.96 - 0.08 * rays * this.fine;
      } else if (s > shape.secondDorsal[0] && s < shape.secondDorsal[1] && across < 0.4 * this.dorsalScale) {
        shade = Math.max(shade, 0.82);
      } else if (
        (this.kindName === "manta" && s > 0.005 && s < 0.03 && across > 0.3 && across < 0.55) ||
        (this.kindName === "stingray" && s > 0.065 && s < 0.095 && across > 0.3 && across < 0.5)
      ) {
        // Rays: a small eye each side near the front, just off the centre line.
        flag = FLAG_EYE;
        shade = 0;
      } else if (
        shape.eye && s > shape.eye[0] - (young ? 0.02 : 0) && s < shape.eye[1] + (young ? 0.01 : 0) &&
        across > (young ? 0.55 : 0.6)
      ) {
        flag = FLAG_EYE;
        shade = 0;
      } else if (shape === SHAPES.mako && this.stage === 0 && s < 0.05) {
        // Juvenile mako: a conspicuous blackish stain on the snout tip.
        flag = FLAG_MARK;
        shade = 0.2;
      } else if (s > shape.gills[0] && s < shape.gills[1] && across > 0.58) {
        // Five gill slits.
        if (Math.floor(((s - shape.gills[0]) / (shape.gills[1] - shape.gills[0])) * 5) % 2 === 0) shade *= 0.45;
      } else if (s < 0.05) {
        // Pale snout tip.
        shade = Math.max(shade, 0.7);
      } else if (shape === SHAPES.zebra && this.stage <= 1) {
        // Juvenile zebra sharks: light vertical bars on a dark brown back, no ridges yet.
        const stripe = Math.sin(s * Math.PI * 2 * 11 + 0.25 * Math.sin((a / L) * 12));
        if (stripe > -0.2) shade = Math.max(shade, 0.96);
      } else if (
        shape === SHAPES.zebra && this.stage >= 2 && s > 0.06 && s < 0.62 &&
        // Five longitudinal ridges: one on the spine, two each side. Mega adds two more.
        (across < 0.06 || Math.abs(across - 0.45) < 0.05 || Math.abs(across - 0.8) < 0.05 ||
          (this.stage === 5 && (Math.abs(across - 0.25) < 0.04 || Math.abs(across - 0.62) < 0.04)))
      ) {
        shade = Math.max(shade, 0.82);
      } else if (this.marked(s, a * bestSign, L, across)) {
        flag = FLAG_MARK;
      }
      if (mega) {
        // Heavier, darker back. Each species carries its own mega markings — the old
        // shared bright keel is gone, because at this cell size any common dorsal band
        // read as a painted stripe, and a thin one read as a single line.
        shade *= 0.94;
        if (this.megaMark(s, a * bestSign, L, across)) {
          flag = FLAG_MARK;
          shade = 0.45;
        }
      }
      if (this.fine > 0.3) {
        // Lateral line just above the flank midline.
        if (Math.abs(across - 0.72) < 0.025 && s > 0.12 && s < 0.82) shade *= 0.92;
        // Mouth line under the snout.
        if (s < 0.035 && across < 0.55) shade *= 0.8;
      }
      this.hitFlag = flag;
      this.hitShade = shade;
      return true;
    }

    if (mask) {
      // Hand-traced fins: three polygons that replace the parametric pectoral, pelvic
      // and caudal tests below. All of them are mirrored across the spine.
      const spread = bestSign > 0 ? this.finSpreadRight : this.finSpreadLeft;
      if (this.maskFin(mask.pectoral, u, a, L, spread, bestSign, true)) return true;
      if (this.maskFin(mask.pelvic, u, a, L, 1, bestSign, false)) return true;
      return this.maskFin(mask.caudal, u, a, L, 1, bestSign, false);
    }

    const tip = bestSign > 0 ? this.finTipRight : this.finTipLeft;
    const [p0, p1, p2] = shape.pectoral;
    // Curved pectoral fin: convex leading edge, concave trailing edge — not a plain triangle.
    const x0 = L * p0, x1 = L * p1, x2 = L * p2;
    if (u >= x0 && u <= x2) {
      const tLead = (u - x0) / (x2 - x0 || 1);
      // Nearly straight leading edge, deeply concave trailing edge: a swept wing,
      // not a triangle.
      const lead = tip * Math.pow(tLead, 0.98);
      const trail = u <= x1 || x2 <= x1
        ? 0
        : tip * Math.pow((u - x1) / (x2 - x1), shape.falcate ? 2.1 : 1.65);
      if (a >= trail && a <= lead && lead > 0) {
        const q = (a - trail) / (lead - trail || 1); // 0 trailing edge → 1 leading edge
        // Serrated trailing margin, only where the grid can resolve it.
        if (this.fine > 0.35 && q < 0.07 && Math.sin(u * 0.55 + a * 0.04) > 0.45) return false;
        let shade = 0.4 + 0.2 * q;
        // Thin fin rays radiating from the root.
        const ray = 0.5 + 0.5 * Math.sin(q * Math.PI * 9 + u * 0.01);
        shade += (ray - 0.5) * 0.2 * this.fine;
        // Darker trailing margin.
        shade -= 0.1 * this.fine * (1 - smoothstep(0, 0.12, q));
        this.hitFlag = this.marked(s, a * bestSign, L, 0) ? FLAG_MARK : FLAG_FIN;
        this.hitShade = clamp(shade, 0.18, 0.95);
        return true;
      }
    }
    const [v0, v1, v2, vrRaw] = shape.pelvic;
    const vr = vrRaw * this.finScale;
    if (inTriangle(u, a, L * v0, 0, L * v1, 0, L * v2, L * vr)) {
      this.hitFlag = FLAG_FIN;
      this.hitShade = 0.36;
      return true;
    }
    // Species-specific caudal fin, written separately per tail type.
    if (this.tailHit(u, a, L, bestSign, mega ? mega.tail : 1)) return true;
    return false;
  }

  /** Body half-width at an arbitrary station, with the stage and mega morphs applied. */
  private halfWidthAt(s: number, L: number) {
    const mega = this.stage === 5 ? MEGA[this.kindName] : null;
    const sW = mega ? Math.pow(Math.min(1, s), mega.snout) : Math.min(1, s);
    let w = (this.mask ? bodyHalfWidth(this.mask, sW) : this.shape.halfWidth(sW) * 0.86) * L * this.bulk;
    if (mega) w *= mega.bulk * (0.94 + 0.12 * Math.sin(Math.PI * Math.min(1, s)));
    return w;
  }

  /** Dispatch to the species' own caudal geometry. */
  private tailHit(u: number, a: number, L: number, sign: number, megaTail: number) {
    switch (this.kindName) {
      case "mako":
        return this.crescentTail(u, a, L, sign, megaTail);
      case "zebra":
        return this.ribbonTail(u, a, L, sign, 0.035, megaTail);
      case "nurse":
        return this.ribbonTail(u, a, L, sign, 0.06, megaTail);
      case "thresher":
        return this.scytheTail(u, a, L, sign, megaTail);
      case "manta":
      case "stingray":
        return this.ribbonTail(u, a, L, sign, 0.02, megaTail);
      default:
        return this.lunateTail(u, a, L, sign, megaTail);
    }
  }

  /** Point-in-polygon test against one hand-traced fin, with a root→tip shade ramp. */
  private maskFin(
    poly: MaskPoly,
    u: number,
    a: number,
    L: number,
    spread: number,
    sign: number,
    markable: boolean,
  ) {
    const mirror = sign > 0 ? 1 : (poly.lower ?? 1);
    if (!inPoly(poly.pts, u / L, a / (L * mirror * spread))) return false;
    let vMax = 0;
    for (const p of poly.pts) vMax = Math.max(vMax, p[1]);
    const q = vMax > 0 ? clamp(a / (L * vMax * spread), 0, 1) : 0;
    let shade = 0.36 + q * 0.3;
    if (this.fine > 0.35) {
      // Fin rays radiating from the root, only where the grid can resolve them.
      const ray = 0.5 + 0.5 * Math.sin((a / L) * 300 + u * 0.02);
      shade += (ray - 0.5) * 0.16 * this.fine;
    }
    this.hitFlag = markable && this.marked(this.hitS, a * sign, L, 0) ? FLAG_MARK : FLAG_FIN;
    this.hitShade = clamp(shade, 0.16, 0.95);
    return true;
  }

  /** Great white / tiger / hammerheads: crescent upper lobe, short lower lobe, notch. */
  private lunateTail(u: number, a: number, L: number, sign: number, megaTail: number) {
    const c0 = L * 0.84, c1 = L * 0.945, c2 = L;
    if (u < c0 || u > c2) return false;
    const reach = L * 0.118 * this.finScale * (sign > 0 ? 1 : 0.66) * megaTail;
    const t = (u - c0) / (c2 - c0);
    const lead = reach * Math.pow(t, 0.78);
    const trail = u <= c1 ? 0 : reach * Math.pow((u - c1) / (c2 - c1), 1.9);
    const notch = reach * 0.18 * Math.exp(-(((u - c1) / (L * 0.02)) ** 2));
    if (a < trail || a > lead || a < notch) return false;
    const q = (a - trail) / ((lead - trail) || 1);
    let shade = 0.36;
    if (this.fine > 0.2) shade += (0.5 - 0.5 * Math.cos(q * Math.PI * 7)) * 0.14 * this.fine;
    this.hitFlag = FLAG_FIN;
    this.hitShade = clamp(shade, 0.18, 0.9);
    return true;
  }

  /** Mako: tall, narrow, nearly symmetrical crescent with a deep fork. */
  private crescentTail(u: number, a: number, L: number, sign: number, megaTail: number) {
    const c0 = L * 0.82, c1 = L * 0.93, c2 = L;
    if (u < c0 || u > c2) return false;
    const reach = L * 0.158 * this.finScale * (sign > 0 ? 1 : 0.92) * megaTail;
    const t = (u - c0) / (c2 - c0);
    const lead = reach * Math.pow(t, 0.55);
    const trail = u <= c1 ? 0 : reach * Math.pow((u - c1) / (c2 - c1), 2.7);
    const notch = reach * 0.26 * Math.exp(-(((u - c1) / (L * 0.022)) ** 2));
    if (a < trail || a > lead || a < notch) return false;
    const q = (a - trail) / ((lead - trail) || 1);
    let shade = 0.34;
    if (this.fine > 0.2) shade += (0.5 - 0.5 * Math.cos(q * Math.PI * 9)) * 0.16 * this.fine;
    this.hitFlag = FLAG_FIN;
    this.hitShade = clamp(shade, 0.16, 0.9);
    return true;
  }

  /** Zebra and nurse sharks: a low rounded ribbon end, no true fork. */
  private ribbonTail(u: number, a: number, L: number, sign: number, reachF: number, megaTail: number) {
    const c0 = L * 0.9, c2 = L;
    if (u < c0 || u > c2) return false;
    const reach = L * reachF * this.finScale * megaTail * (sign > 0 ? 1 : 0.55);
    const t = (u - c0) / (c2 - c0);
    // Low lobe that swells then fades into the tip: a paddle, not a fork.
    const edge = reach * Math.pow(Math.sin(t * Math.PI * 0.5), 0.85) * (1 - 0.45 * t);
    if (a > edge) return false;
    let shade = 0.34;
    if (this.fine > 0.2) shade += (0.5 - 0.5 * Math.cos(t * Math.PI * 5)) * 0.1 * this.fine;
    this.hitFlag = FLAG_FIN;
    this.hitShade = clamp(shade, 0.2, 0.86);
    return true;
  }

  /** Thresher: one enormous delayed scythe blade on the upper lobe. */
  private scytheTail(u: number, a: number, L: number, sign: number, megaTail: number) {
    const c0 = L * 0.84, c1 = L * 0.955, c2 = L;
    if (u < c0 || u > c2) return false;
    const reach = L * 0.17 * this.finScale * megaTail * (sign > 0 ? 1 : 0.22);
    const t = (u - c0) / (c2 - c0);
    const lead = reach * Math.pow(t, 1.2);
    const trail = u <= c1 ? 0 : reach * Math.pow((u - c1) / (c2 - c1), 2.2);
    const notch = reach * 0.1 * Math.exp(-(((u - c1) / (L * 0.016)) ** 2));
    if (a < trail || a > lead || a < notch) return false;
    const q = (a - trail) / ((lead - trail) || 1);
    let shade = 0.38;
    if (this.fine > 0.2) shade += (0.5 - 0.5 * Math.cos(q * Math.PI * 6)) * 0.12 * this.fine;
    this.hitFlag = FLAG_FIN;
    this.hitShade = clamp(shade, 0.2, 0.92);
    return true;
  }

  /** Whether a body point (s along, v across) falls on a dark marking. */
  private marked(s: number, v: number, L: number, across: number) {
    if (this.shape === SHAPES.tiger) {
      // Wavy vertical bars over the back and flanks. Drift and pinch make them
      // irregular: no two bars run parallel, and each narrows as it crosses the flank.
      if (s < 0.14 || s > 0.94 || across > 0.92) return false;
      const wobble = 0.55 * Math.sin((v / L) * 26 + s * 5.5) + 0.25 * Math.sin((v / L) * 9 - s * 11);
      const bar = Math.sin(s * Math.PI * 2 * 11 + wobble);
      // Boldest in the young, but a large adult still carries them faintly.
      const fade = [1.2, 1.12, 0.98, 0.84, 0.66, 0.52][this.stage];
      const threshold = 0.6 + (1.25 - fade) * 0.4
        - 0.5 * smoothstep(0.14, 0.38, s) + 0.4 * smoothstep(0.84, 0.94, s);
      if (bar > threshold) return true;
      // A scatter of dark speckles between the bars, densest where the bars are bold.
      if (across < 0.3) return false;
      return this.spots(s, v, L, 0.052, 0.036, 0.02, 0.02 + 0.03 * fade);
    }
    if (this.shape === SHAPES.nurse) {
      // Newborn nurse sharks are spotted; the spots fade and adults are plain brown.
      if (this.stage > 1 || s < 0.05) return false;
      return this.spots(s, v, L, 0.062, 0.046, 0.024, 0.05);
    }
    if (this.shape === SHAPES.zebra) {
      // Adults: leopard spots on a jittered grid, sizes varying cell to cell so the
      // hide reads as a patterned animal rather than a printed dot screen.
      if (this.stage < 2 || s < 0.06) return false;
      return this.spots(s, v, L, 0.048, 0.036, 0.026, 0.078);
    }
    if (this.shape === SHAPES.whaleshark) {
      // Pale checkerboard: spots on a jittered grid, crossed by thin transverse bars.
      if (s < 0.06 || s > 0.96) return false;
      if (this.spots(s, v, L, 0.05, 0.036, 0.012, 0.032)) return true;
      return Math.sin(s * Math.PI * 2 * 22) > 0.94;
    }
    return false;
  }

  /**
   * Species-specific mega markings. The megas should not all wear the same ornament:
   * a scarred white shark, a banded hammer, a ringed whip and a plated nurse shark are
   * different animals, and the marking is now the main thing that says so.
   */
  private megaMark(s: number, v: number, L: number, across: number): boolean {
    const ar = Math.abs(v) / L;
    switch (this.kindName) {
      case "classic":
        // Battle scars: sparse diagonal slashes raked across the back.
        return s > 0.12 && s < 0.9 && across < 0.78 &&
          Math.sin((s * 2.0 + ar * 1.5) * Math.PI * 6 + 0.9 * Math.sin(s * 21)) > 0.78;
      case "hammerhead":
        // Dark bands running out along the cephalofoil.
        return s < 0.115 && Math.sin(s * Math.PI * 2 * 26 + ar * 11) > 0.34;
      case "mako":
        // Long speed streaks along the flank.
        return s > 0.16 && s < 0.88 && across > 0.3 &&
          Math.sin(ar * 95 + 0.7 * Math.sin(s * 7)) > 0.7;
      case "thresher":
        // Dark rings banding the whip.
        return s > 0.5 && s < 0.96 && Math.sin(s * Math.PI * 2 * 15) > 0.55;
      case "nurse":
        // Heavy scute blotches over a plated hide.
        return s > 0.14 && across < 0.88 && this.spots(s, v, L, 0.056, 0.046, 0.036, 0.115);
      default:
        // Tiger and zebra already carry their own markings through marked().
        return false;
    }
  }

  /** Jittered grid of round spots with a per-cell radius, in body coordinates. */
  private spots(s: number, v: number, L: number, cellU: number, cellV: number, minR: number, maxR: number) {
    const gu = s / cellU;
    const gv = v / (L * cellV);
    const cu = Math.floor(gu);
    const cv = Math.floor(gv);
    const jx = hash3(cu, cv, this.sharkId) * 0.5 + 0.25;
    const jy = hash3(cu, cv, this.sharkId + 11) * 0.5 + 0.25;
    const r = minR + hash3(cu, cv, this.sharkId + 23) * (maxR - minR);
    return (gu - cu - jx) ** 2 + (gv - cv - jy) ** 2 < r;
  }

  /**
   * Build a smooth, undulating render spine from the sim spine, then
   * supersample every cell in the shark's bounding box against the shape.
   * Fully covered cells become solid skin; partial cells become edge glyphs.
   */
  private rasterizeSharks(sharks: Shark[], t: number) {
    const { sharkFlag, sharkShade, sharkKey, sharkDepth, sharkSat, sharkKind, sharkStage, sharkShadow, spine, arc, cw, ch, cols, rows } = this;
    sharkFlag.fill(0);
    sharkShadow.fill(0);
    // Per-shark saturation is random, but the band narrows and drops as the animal
    // grows: small sharks get a wide, more colourful range; megas stay muted.
    const maxLen = sharks.reduce((m, s) => Math.max(m, s.length), 1);
    const minLen = sharks.reduce((m, s) => Math.min(m, s.length), Infinity);
    const lenSpan = Math.max(1e-6, maxLen - minLen);

    for (const sh of sharks) {
      const L = sh.length;
      const N = SHARK_NODES;
      const n = sh.nodes;
      const swim = sh.still ? 0 : clamp(sh.speed / 60, 0.4, 1.4) * (sh.swimScale ?? 1);
      this.shape = SHAPES[sh.kind];
      this.kindName = sh.kind;
      this.phase = sh.phase;
      this.mask = SHAPE_MASK ? MASKS[sh.kind] : undefined;
      this.headMask = SHAPE_MASK || SHAPE_HEAD ? HEADS[sh.kind] : undefined;
      this.heading = sh.heading;
      // Stage-driven morphology: juveniles slimmer with smaller fins and hammers,
      // old/mega animals heavier with larger fins.
      const stage = sh.stage ?? 3;
      this.stage = stage;
      this.bulk = [0.9, 0.95, 1.0, 1.0, 1.06, 1.1][stage];
      this.finScale = [0.93, 0.96, 1.0, 1.0, 1.04, 1.07][stage];
      this.hammerScale = [0.8, 0.88, 0.95, 1.0, 1.03, 1.06][stage];
      // Florida Museum: the cephalofoil's front margin is strongly recurved in
      // juveniles and becomes nearly straight in adults.
      this.hammerCurve = [2.4, 1.8, 1.3, 1.0, 1.0, 1.0][stage];
      this.dorsalScale = [0.85, 0.92, 1.0, 1.0, 1.06, 1.1][stage];
      // Fine geometry (serrated fin edges, fin rays, lateral line) only above ~45 cells.
      this.fine = clamp((L / cw - 45) / 60, 0, 1);
      // One cell of contour is a large fraction of a juvenile, so the outline fades in
      // over 30–70 cells rather than ringing every small fish like a sticker.
      const rimK = clamp((L / cw - 30) / 40, 0, 1);
      // Where the barbels leave the body: a fixed point beside the mouth, not the flank
      // width at every station (which would drag them along the head as it widens).
      const bRoot = Math.min(1, BARBELS[sh.kind].root);
      const bRootS = stage === 5 ? Math.pow(bRoot, MEGA[sh.kind].snout) : bRoot;
      this.barbelRootW = (this.mask ? bodyHalfWidth(this.mask, bRootS) : SHAPES[sh.kind].halfWidth(bRootS) * 0.86) *
        L * this.bulk *
        (stage === 5 ? MEGA[sh.kind].bulk * (0.94 + 0.12 * Math.sin(Math.PI * bRootS)) : 1);
      if (stage === 5) {
        // Mega bodies grow beyond the modern plan: bigger fins and hammers.
        this.finScale *= MEGA[sh.kind].fin;
        this.hammerScale *= MEGA[sh.kind].hammer;
      }
      this.sharkId = sh.id;
      const kindIndex = KINDS.indexOf(sh.kind);
      // Stable per-shark jitter (no frame-to-frame flicker).
      const rnd = Math.abs(Math.sin(sh.id * 78.233) * 43758.5453) % 1;
      const sizeT = clamp((sh.length - minLen) / lenSpan, 0, 1);
      const hi = 0.78 - 0.3 * sizeT;
      const band = 0.2 - 0.1 * sizeT;
      const sat = hi - band + rnd * band;

      // Travelling body wave, growing toward the tail. A whale shark is far
      // longer and stiffer than the rest: its beat is slower and shallower,
      // otherwise the tail whips at a tempo that reads as trembling.
      const lazy = sh.kind === "whaleshark";
      // A long body beating at a fixed per-node frequency shivers: one glyph then
      // covers most of a wave crest, so neighbouring cells jump between phases.
      // Long animals get a slower, shallower beat — the treatment the whale shark
      // needed, generalised by how many cells the body spans.
      const lenCells = L / cw;
      const slow = clamp((lenCells - 50) / 60, 0, 1);
      const beatAmp = lazy ? 0.7 : 1 - 0.32 * slow;
      const beatHz = lazy ? 0.55 : 1 - 0.45 * slow;
      for (let k = 0; k < N; k++) {
        const s = k / (N - 1);
        const a = Math.max(0, k - 1);
        const b = Math.min(N - 1, k + 1);
        let tx = n[a * 2] - n[b * 2];
        let ty = n[a * 2 + 1] - n[b * 2 + 1];
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl;
        ty /= tl;
        let amp = L * 0.05 * beatAmp * (0.1 + 0.9 * Math.pow(s, 1.8)) * swim;
        let off = amp * Math.sin(sh.phase * beatHz - s * 5.2);
        // Drifters have no travelling body wave: the mantle contracts on the jet
        // stroke and the bell pulses, both already in the silhouette.
        if (this.kindName === "squid" || this.kindName === "jelly") off = 0;
        if (this.kindName === "manta") {
          // Rigid disc, articulated tail. Waves across the disc were the source
          // of the body "deforming" as it swam: a 2px centreline offset still
          // tilts the local tangent, and the wing is ~1L wide.
          const k = Math.max(0, (s - MANTA_DISC_END) / (1 - MANTA_DISC_END));
          amp = L * 0.085 * Math.pow(k, 1.55) * swim;
          off = amp * Math.sin(sh.phase * 1.35 - s * 9.5);
        } else if (this.kindName === "stingray") {
          // Same plate, smaller span: kill the swim wave across the disc, keep
          // it on the whip tail.
          off *= smoothstep(0.55, 0.68, s);
        } else if (this.kindName === "sawshark") {
          // The saw is stiff: world.ts already keeps the front nodes on the
          // heading, and the render wave has to stay off the blade too, or a
          // 2px ripple still makes it look like a swimming joint.
          off *= smoothstep(0.34, 0.46, s);
        }
        spine[k * 2] = n[k * 2] - ty * off;
        spine[k * 2 + 1] = n[k * 2 + 1] + tx * off;
      }
      arc[0] = 0;
      for (let k = 1; k < N; k++) {
        arc[k] =
          arc[k - 1] +
          Math.hypot(spine[k * 2] - spine[(k - 1) * 2], spine[k * 2 + 1] - spine[(k - 1) * 2 + 1]);
      }
      this.arcTotal = arc[N - 1] || 1;

      // Bank into turns: the inside fin foreshortens, the outside one spreads.
      const bank = clamp(sh.turn * 0.45, -0.35, 0.35);
      const flex = 1 + 0.06 * Math.sin(sh.phase * 0.5);
      const reachFin = this.shape.pectoral[3];
      this.finTipRight = L * reachFin * flex * this.finScale * (1 - bank);
      this.finTipLeft = L * reachFin * flex * this.finScale * (1 + bank);
      // The hand-traced pectorals need the same spread, expressed as a scale factor.
      this.finSpreadRight = flex * this.finScale * (1 - bank);
      this.finSpreadLeft = flex * this.finScale * (1 + bank);

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let k = 0; k < N; k++) {
        minX = Math.min(minX, spine[k * 2]);
        maxX = Math.max(maxX, spine[k * 2]);
        minY = Math.min(minY, spine[k * 2 + 1]);
        maxY = Math.max(maxY, spine[k * 2 + 1]);
      }
      // Drifters paint themselves: one lab-faithful probe plus their strands,
      // in a frame of their own, so nothing has to be stitched afterwards.
      const kindIndexCur = KINDS.indexOf(sh.kind);
      if (sh.kind === "squid" || sh.kind === "jelly") {
        this.rasterDrifter(sh, L, kindIndexCur, sat, stage, rimK, t);
        continue;
      }
      const reach =
        this.kindName === "manta" ? L * 0.9 :
        this.kindName === "stingray" ? L * 0.55 :
        L * 0.36;
      const c0 = Math.max(0, Math.floor((minX - reach) / cw));
      const c1 = Math.min(cols - 1, Math.floor((maxX + reach) / cw));
      const r0 = Math.max(0, Math.floor((minY - reach) / ch));
      const r1 = Math.min(rows - 1, Math.floor((maxY + reach) / ch));
      if (c0 > c1 || r0 > r1) continue;

      const skipBeyond = reach + Math.hypot(cw, ch);
      const shadowDc = Math.round((L * 0.035) / cw) + 1;
      const shadowDr = Math.round((L * 0.02) / ch) + 1;

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = c * cw;
          const y = r * ch;
          const centerHit = this.sampleShark(x + cw / 2, y + ch / 2, L);
          if (!centerHit && this.hitDist > skipBeyond) continue;
          const flag = this.hitFlag;
          const shade = this.hitShade;
          const s = this.hitS;
          const v = this.hitV;

          let hits = centerHit ? 1 : 0;
          let coverage = 0;
          if (centerHit) {
            // Deep inside the body every corner is inside too: skip the
            // sub-samples entirely. Fins start at the flank, so a cell well
            // inside the half-width can never be a fin-only cell.
            const bodyW = this.halfWidthAt(s, L);
            if (this.hitDist < bodyW * 0.6) coverage = 1;
          }
          if (coverage === 0) {
            for (let k = 0; k < SUBSAMPLES.length; k += 2) {
              if (this.sampleShark(x + SUBSAMPLES[k] * cw, y + SUBSAMPLES[k + 1] * ch, L)) hits++;
            }
            if (hits === 0) continue;
            coverage = hits / 3;
          }

          const i = r * cols + c;
          // Body-anchored key so each glyph rides along with the skin.
          const key = (hash3(Math.round(s * 52), Math.round(v / (cw * 0.9)), sh.id) * 4294967295) >>> 0;
          sharkKey[i] = key;
          sharkDepth[i] = sh.depth;
          sharkSat[i] = sat;
          sharkKind[i] = kindIndex;
          sharkStage[i] = stage;
          this.sharkRimK[i] = rimK;

          if (centerHit && coverage >= 0.6) {
            sharkFlag[i] = flag;
            const flicker = (hash3(c, r, Math.floor(t * 6)) - 0.5) * 0.06;
            sharkShade[i] = clamp(shade + flicker, 0, 1);
            const sc = c + shadowDc;
            const sr = r + shadowDr;
            if (sc < cols && sr < rows) sharkShadow[sr * cols + sc] = 1;
          } else {
            sharkFlag[i] = FLAG_EDGE;
            sharkShade[i] = coverage;
          }
        }
      }
    }
    this.markRims();
  }

  /**
   * Outline pass. A filled cell next to open water sits on the silhouette, and a filled
   * cell next to a different part sits on an internal boundary. Without these the map
   * reads as a flat grey blob with a soft vapour edge; with them the animal looks inked.
   */
  private markRims() {
    const { sharkFlag, sharkRim, sharkRimK, sharkSeam, cols, rows } = this;
    sharkRim.fill(0);
    sharkSeam.fill(0);
    if (!RIM) return;
    const partOf = (f: number) => (f === FLAG_FIN || f === FLAG_CREST ? 2 : f === FLAG_EDGE ? 0 : 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const f = sharkFlag[i];
        if (!f || f === FLAG_EDGE || f === FLAG_TENDRIL) continue;
        const up = r > 0 ? sharkFlag[i - cols] : 0;
        const dn = r < rows - 1 ? sharkFlag[i + cols] : 0;
        const lf = c > 0 ? sharkFlag[i - 1] : 0;
        const rt = c < cols - 1 ? sharkFlag[i + 1] : 0;
        if (!up || !dn || !lf || !rt) sharkRim[i] = Math.round(255 * sharkRimK[i]);
        const part = partOf(f);
        if (part === 1) {
          for (const nb of [up, dn, lf, rt]) {
            if (nb && partOf(nb) === 2) {
              sharkSeam[i] = 1;
              break;
            }
          }
        }
      }
    }
  }

  private drawSharks(t: number) {
    const { ctx, cols, rows, cw, ch, sharkFlag, sharkShade, sharkKey, sharkDepth, sharkSat, sharkKind, sharkStage, sharkRim, sharkSeam } = this;
    const n = cols * rows;
    // Edge fade: the outer band dissolves the animals into the frame. The smooth
    // ramp keeps the transition continuous across a large body crossing the edge.
    const fadeW = cols * cw;
    const fadeH = rows * ch;
    const fadePx = clamp(Math.min(fadeW, fadeH) * 0.1, 40, 100);
    for (let i = 0; i < n; i++) {
      const flag = sharkFlag[i];
      if (!flag) continue;
      const col = i % cols;
      const row = (i / cols) | 0;
      const x = col * cw;
      const y = row * ch;
      const key = sharkKey[i];
      const shade = sharkShade[i];
      const dim = 0.7 + 0.3 * sharkDepth[i];
      // Distance to the nearest viewport edge, in CSS px. Alpha rises from
      // EDGE_ALPHA at the edge to 1 at fadePx inward.
      const cellX = x + cw / 2;
      const cellY = y + ch / 2;
      const edgeDist = Math.min(cellX, cellY, fadeW - cellX, fadeH - cellY);
      const edgeK = smoothstep(0, fadePx, edgeDist);
      ctx.globalAlpha = EDGE_ALPHA + (1 - EDGE_ALPHA) * edgeK;
      const kindName = KINDS[sharkKind[i]];
      // Cool species get a small chroma lift; "a little, not a lot".
      const cool = kindName === "hammerhead" || kindName === "mako" ||
        kindName === "whaleshark" || kindName === "manta";
      const sat = sharkSat[i] * (cool ? 1.3 : 1);
      let [tr, tg, tb] = SHAPES[kindName].tint;
      // Juvenile zebra sharks are dark brown with pale bars, not cream with spots.
      if (kindName === "zebra" && sharkStage[i] <= 1) [tr, tg, tb] = [0.55, 0.44, 0.33];

      if (flag === FLAG_TENDRIL) {
        // Tentacles: one glyph, never a block. Dark enough to read against the
        // paper, light enough that a thin curtain does not smear into a band.
        const g = (78 + shade * 88) * dim;
        ctx.fillStyle = desaturate(g * tr, g * tg, Math.min(255, g * tb + 6), sat);
        ctx.fillText(TENDRIL_GLYPHS[this.armGlyph[i] & 3] ?? "|", x + cw / 2, y + ch / 2 + 1);
        continue;
      }

      if (flag === FLAG_EDGE) {
        // Soft, anti-aliased silhouette: no block, just a light glyph.
        const set = shade >= 0.5 ? EDGE_HEAVY : EDGE_LIGHT;
        const g = (70 + shade * 80) * dim;
        // Real species colour only; the old rainbow accents read as noise against a white page.
        ctx.fillStyle = desaturate(g * tr, g * tg, Math.min(255, g * tb + 6), sat);
        ctx.fillText(set[(key >>> 8) % set.length], x + cw / 2, y + ch / 2 + 1);
        continue;
      }

      let level: number;
      let glyph: string;
      if (flag === FLAG_CREST) {
        // Respect the shade, so plates have a lit crest and darker roots.
        level = (LIGHT ? 198 : 150) + 57 * shade;
        glyph = "^";
      } else if (flag === FLAG_RIDGE) {
        level = 226;
        glyph = RIDGE_GLYPHS[(key >>> 8) % RIDGE_GLYPHS.length];
      } else if (flag === FLAG_EYE) {
        level = 12;
        glyph = "o";
      } else if (flag === FLAG_MARK) {
        if (kindName === "whaleshark") {
          // Whale sharks wear pale spots, not dark bars.
          level = 236;
          glyph = "o";
        } else {
          // Stripes/spots are a darker band of the same skin, never near-black, so they
          // inherit the species hue and the size-based colour treatment.
          level = (LIGHT ? 120 + shade * 105 : 46 + shade * 160) *
            (kindName === "tiger" ? 0.46 : 0.54);
          glyph = MARK_GLYPHS[(key >>> 8) % MARK_GLYPHS.length];
        }
      } else if (flag === FLAG_FIN) {
        level = 40 + shade * 120;
        glyph = FIN_GLYPHS[(key >>> 8) % FIN_GLYPHS.length];
      } else {
        level = 46 + shade * 160;
        const jitter = ((key >>> 4) % 3) - 1;
        glyph = SKIN_RAMP[clamp(Math.floor((1 - shade) * 8.99) + jitter, 0, SKIN_RAMP.length - 1)];
      }
      if (LIGHT && (flag === FLAG_BODY || flag === FLAG_FIN)) {
        // White page: lift the hide into mid-tones so dark markings and glyphs still read.
        level = 120 + shade * 105;
      }
      // Outline the silhouette, then a softer seam where fins meet the body. On the white
      // sheet the contour is inked darker; on black it has to catch the light instead,
      // otherwise the edge dissolves into the background.
      const rimK = sharkRim[i] / 255;
      if (flag === FLAG_BODY || flag === FLAG_FIN || flag === FLAG_RIDGE) {
        if (rimK > 0) {
          level = LIGHT
            ? level * (1 - 0.28 * rimK)
            : Math.min(255, level * (1 + 0.2 * rimK));
        } else if (sharkSeam[i]) level *= 0.86;
      }
      level *= dim;
      const whaleMark = kindName === "whaleshark" && flag === FLAG_MARK;
      // Body fill is the species' real tint shaded by the light; no random accent colours.
      ctx.fillStyle = whaleMark
        ? desaturate(158, 168, 180, 1)
        : desaturate(
            Math.min(255, level * tr),
            Math.min(255, level * tg),
            Math.min(255, level * tb + 4),
            sat,
          );
      ctx.fillRect(x + 1, y + 1, cw - 1, ch - 1);

      let color: string;
      if (flag === FLAG_EYE) color = LIGHT ? "#6f747d" : "#9aa0ad";
      else if (whaleMark) color = desaturate(172, 182, 194, 1);
      else if (flag === FLAG_MARK) color = desaturate(level * tr * 0.72, level * tg * 0.72, level * tb * 0.72, sat);
      // On the white page even the ink is softened, so the school reads as a faint pencil sketch.
      else if (LIGHT)
        color = WASH_OFF
          ? shade > 0.55 ? "#0e0f13" : "#1b1d24"
          : shade > 0.55 ? "#8a8f98" : "#7c818a";
      else if (rimK > 0) {
        // Lerp the ink toward the rim highlight, so the fade is continuous.
        color = `rgb(${Math.round(27 + 180 * rimK)},${Math.round(29 + 188 * rimK)},${Math.round(36 + 196 * rimK)})`;
      } else color = shade > 0.55 ? "#0e0f13" : "#1b1d24";
      ctx.fillStyle = color;
      ctx.fillText(glyph, x + cw / 2, y + ch / 2 + 1);
    }
    ctx.globalAlpha = 1;
  }

  // ── fish, dots, heat ────────────────────────────────────────────────

  /**
   * Snap each fish to a cell and bucket it by brightness: far fish are dim,
   * near fish brighter, and turning or panicking fish glint. Nearer fish
   * claim a cell first when two land in the same one.
   */
  private markFish(world: World) {
    const { fishStamp, fishKind, fishGlyph, fishBuckets, sharkFlag } = this;
    const frame = ++this.frameId;
    for (const bucket of fishBuckets) bucket.length = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (const f of world.fish) {
        if (!f.alive || (f.depth > 0.78 ? 0 : 1) !== pass) continue;
        const i = this.cellIndex(f.x, f.y);
        if (i < 0 || fishStamp[i] === frame || sharkFlag[i]) continue;
        fishStamp[i] = frame;
        fishKind[i] = f.species;
        fishGlyph[i] = dirIndex(f.vx, f.vy);
        const glint = clamp(Math.abs(f.turn) / 3.5, 0, 1);
        const v = 0.3 + (0.4 * (f.depth - 0.55)) / 0.45 + 0.3 * Math.max(glint, f.alarm);
        fishBuckets[clamp(Math.floor(v * FISH_ALPHAS.length), 0, FISH_ALPHAS.length - 1)].push(i);
      }
    }
  }

  private drawFish() {
    const { ctx, cw, ch, cols, fishBuckets, fishKind } = this;
    for (let b = 0; b < fishBuckets.length; b++) {
      const bucket = fishBuckets[b];
      if (!bucket.length) continue;
      for (const i of bucket) {
        const kind = fishKind[i];
        ctx.fillStyle = this.fishStylesByKind[kind]?.[b] ?? this.fishStylesByKind[0][b];
        const tick = this.fishDirGlyphs[this.fishGlyph[i]] ?? "-";
        const glyph =
          this.fishDirMode === 1
            ? tick
            : this.fishDirMode === 2 && this.fishGlyph[i] !== 0
              ? tick
              : (FISH_GLYPHS[kind] ?? "-");
        ctx.fillText(glyph, (i % cols) * cw + cw / 2, ((i / cols) | 0) * ch + ch / 2 + 1);
      }
    }
  }

  /** The drag trail: fish-sized dots, just a touch heavier than the school. */
  private drawTrail() {
    const { ctx, trail, cols, cw, ch } = this;
    const size = Math.max(2, Math.round(cw * 0.19));
    ctx.fillStyle = LIGHT
      ? LIGHT_WAKE
      : `rgba(110,230,255,${WAKE_ALPHA})`;
    for (let i = 0; i < trail.length; i++) {
      if (trail[i] < 0.5) continue;
      const col = i % cols;
      const row = (i / cols) | 0;
      ctx.fillRect(
        Math.round(col * cw + cw * 0.66 - size / 2),
        Math.round(row * ch + ch * 0.64 - size / 2),
        size,
        size,
      );
    }
  }

  private drawHeat() {
    const { ctx, heat, cols, cw, ch } = this;
    for (let i = 0; i < heat.length; i++) {
      const h = heat[i];
      if (h < 0.08) continue;
      const col = i % cols;
      const row = (i / cols) | 0;
      ctx.fillStyle = LIGHT
        ? `rgba(0,0,0,${Math.min(0.7, h).toFixed(2)})`
        : h > 0.5 ? `rgba(255,120,60,${h.toFixed(2)})` : `rgba(220,40,40,${(h * 1.6).toFixed(2)})`;
      ctx.fillText(h > 0.6 ? "*" : "·", col * cw + cw / 2, row * ch + ch / 2 + 1);
    }
  }

  /**
   * Every cell's dot twinkles on its own clock, is modulated by slow
   * caustic light bands, and flares cyan where the wake field is strong.
   * Dots are bucketed by colour/alpha so each bucket is one fillStyle.
   */
  private drawDots(t: number) {
    const { ctx, cols, rows, cw, ch, dotKind, dotPhase, dotFreq, energy, sharkFlag, sharkShadow, fishStamp, frameId } = this;
    const { bucketOf, bucketOrder, bucketCounts } = this;
    const n = cols * rows;
    const SKIP = bucketCounts.length - 1;
    bucketCounts.fill(0);

    for (let i = 0; i < n; i++) {
      const e = energy[i];
      const kind = dotKind[i];
      if (sharkFlag[i] || fishStamp[i] === frameId || (kind === 0 && e < 0.45)) {
        bucketOf[i] = SKIP;
        continue;
      }
      let bucket: number;
      if (e > 0.45) {
        const level = clamp(Math.floor((e - 0.45) * 5), 0, ALPHA_LEVELS - 1);
        bucket = WAKE * ALPHA_LEVELS + level;
      } else {
        const col = i % cols;
        const row = (i / cols) | 0;
        // Dots stay bright and crisp; the twinkle is a gentle breathe, not a fade.
        const twinkle = 0.5 + 0.5 * Math.sin(t * dotFreq[i] + dotPhase[i]);
        const caustic = 0.85 + 0.15 * Math.sin(col * 0.11 + t * 0.35) * Math.sin(row * 0.17 - t * 0.27);
        let v = clamp((0.55 + 0.45 * twinkle) * caustic + e * 2, 0, 1);
        if (sharkShadow[i]) v *= 0.2;
        bucket = (kind - 1) * ALPHA_LEVELS + clamp(Math.floor(v * ALPHA_LEVELS), 0, ALPHA_LEVELS - 1);
      }
      bucketOf[i] = bucket;
      bucketCounts[bucket]++;
    }

    // Counting sort cells by bucket.
    const starts = this.bucketStarts;
    const cursor = this.bucketCursor;
    starts.fill(0);
    for (let b = 1; b < bucketCounts.length; b++) starts[b] = starts[b - 1] + bucketCounts[b - 1];
    cursor.set(starts);
    for (let i = 0; i < n; i++) {
      const b = bucketOf[i];
      if (b !== SKIP) bucketOrder[cursor[b]++] = i;
    }

    const small = Math.max(2, Math.round(cw * 0.19));
    const large = small + 1;
    for (let b = 0; b < SKIP; b++) {
      const count = bucketCounts[b];
      if (!count) continue;
      ctx.fillStyle = this.dotStyles[b];
      const size = b >= WAKE * ALPHA_LEVELS ? (LIGHT ? large + 1 : large) : small;
      const start = starts[b];
      for (let k = start; k < start + count; k++) {
        const i = bucketOrder[k];
        const col = i % cols;
        const row = (i / cols) | 0;
        // Sit the dot low-right in its cell, as in the reference.
        ctx.fillRect(Math.round(col * cw + cw * 0.66 - size / 2), Math.round(row * ch + ch * 0.64 - size / 2), size, size);
      }
    }
  }
}
