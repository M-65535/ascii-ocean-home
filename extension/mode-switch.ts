/**
 * 新标签页右下角的明暗开关。
 *
 * 外形和左上角的玻璃按键完全一致：36×36、11px 圆角、同一套边框 / 填色 /
 * 投影 / 背滤（CSS 直接复用 `.corner button` 的规则）。画布只画两样东西：
 *
 *   · 点阵图标：白天是一枚太阳，夜里是一轮月亮 + 星点；
 *   · 沿按键轮廓游走的边缘光：夜里停在左下，白天走到右上。
 *
 * 切换时点阵逐点错峰、旋转、回弹地互相变形，太阳末端跟随当前色系的
 * `--switch-sun`，中间由白向主体色过渡。滑块轨道和磨砂层已去掉——外形交给
 * CSS 玻璃按键，画布只保留动效。
 *
 * 页面是 MV3 扩展页，CSP 禁止内联脚本；本模块由 newtab.ts import 打包，
 * 不额外注入 script。主题应用交给 theme.js 暴露的 asciiSharksTheme。
 */

type RGB = [number, number, number];
type Lab = [number, number, number];
type Stop = [number, Lab];
type Palette = Stop[];

type Seg =
  | { kind: "line"; len: number; x0: number; y0: number; x1: number; y1: number }
  | { kind: "arc"; len: number; cx: number; cy: number; a0: number; a1: number };

/** 按键尺寸，与 `.corner button` 一致；画布同样铺满这个盒子。 */
const SIZE = 36;
/** 点阵图标期望的视觉直径（CSS px）。 */
const ICON = 24;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (t: number) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};

/* ---------- OKLab ---------- */

function srgbToLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(c: number) {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
function rgbToOklab(rgb: RGB): Lab {
  const r = srgbToLinear(rgb[0] / 255);
  const g = srgbToLinear(rgb[1] / 255);
  const b = srgbToLinear(rgb[2] / 255);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function hexToOklab(hex: string): Lab {
  const h = hex.replace("#", "");
  return rgbToOklab([
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ]);
}
function oklabToRgb([L, a, b]: Lab): RGB {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return [
    Math.round(clamp(linearToSrgb(r), 0, 1) * 255),
    Math.round(clamp(linearToSrgb(g), 0, 1) * 255),
    Math.round(clamp(linearToSrgb(bb), 0, 1) * 255),
  ];
}
const css = (lab: Lab) => {
  const [r, g, b] = oklabToRgb(lab);
  return `rgb(${r}, ${g}, ${b})`;
};
const rgba = (lab: Lab, alpha: number) => {
  const [r, g, b] = oklabToRgb(lab);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};
const mixLab = (a: Lab, b: Lab, f: number): Lab => [
  lerp(a[0], b[0], f),
  lerp(a[1], b[1], f),
  lerp(a[2], b[2], f),
];

function sample(stops: Palette, t: number): Lab {
  t = clamp(t, 0, 1);
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [p0, c0] = stops[i - 1];
      const [p1, c1] = stops[i];
      const f = p1 === p0 ? 0 : (t - p0) / (p1 - p0);
      return mixLab(c0, c1, f);
    }
  }
  return [...stops[stops.length - 1][1]];
}

const NIGHT_DOT = hexToOklab("#e9f1ff");
const WHITE_DOT = hexToOklab("#f5faff");
const EDGE_BLUE = hexToOklab("#8fb8ff");
const EDGE_VIOLET = hexToOklab("#b8a9ff");
const EDGE_WHITE = hexToOklab("#f4f9ff");

/** 白天这一半由白过渡到页面主体色，避免中间混进橙色。 */
function makeDotPalette(accent: Lab): Palette {
  return [
    [0, NIGHT_DOT],
    [0.42, WHITE_DOT],
    [0.64, mixLab(WHITE_DOT, accent, 0.32)],
    [0.82, mixLab(WHITE_DOT, accent, 0.7)],
    [1, accent],
  ];
}

/** 边缘光的后半程同样走主体色：冷月蓝 → 淡紫 → 白 → 主体色。 */
function makeEdgePalette(accent: Lab): Palette {
  return [
    [0, EDGE_BLUE],
    [0.28, EDGE_VIOLET],
    [0.5, EDGE_WHITE],
    [0.72, mixLab(EDGE_WHITE, accent, 0.32)],
    [1, accent],
  ];
}

function parseColor(raw: string): RGB | null {
  const s = raw.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) {
    const h = m[1];
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) {
    const h = m[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (m) {
    return [clamp(parseFloat(m[1]), 0, 255), clamp(parseFloat(m[2]), 0, 255), clamp(parseFloat(m[3]), 0, 255)];
  }
  return null;
}

function readAccent(container: HTMLElement): Lab {
  const cs = getComputedStyle(container);
  const raw = (cs.getPropertyValue("--switch-sun") || cs.getPropertyValue("--sel") || "").trim();
  return rgbToOklab(parseColor(raw) ?? [47, 99, 208]);
}

/* ---------- 点阵：月亮与太阳 ---------- */

/** 点阵密度：19×19（原来 15×15）。D 把设计坐标（按 15 格写）换算到新格数。 */
const N = 15;
const D = N / 15;
const GRID = 84 / N; // 15 × 5.6 = 84，保持图标总尺寸不变
const DOT = GRID * (4.3 / 5.6);
const GRID_CENTER = N / 2;
/** 点阵原始坐标里的最大跨度（太阳四向光芒 + 半个点）。 */
const SPAN = (12.2 * D + DOT / GRID) * GRID;
const UNIT = ICON / SPAN; // CSS px / 原始单位
const DOT_PX = DOT * UNIT;

interface Dot {
  x: number;
  y: number;
  a: number;
  star: boolean;
  /** 单点尺寸系数（细网格用，默认 1）。 */
  s?: number;
  /** 坐标已是 CSS px（相对按钮中心），不再乘 UNIT。 */
  px?: boolean;
}
interface Slot {
  ax: number;
  ay: number;
  aa: number;
  star: boolean;
  sa: number;
  pxa: boolean;
  bx: number;
  by: number;
  ba: number;
  sb: number;
  pxb: boolean;
  delay: number;
  spin: number;
  ox: number;
  oy: number;
  phase: number;
}

function buildMoon(): Dot[] {
  const pts: Dot[] = [];
  const cx = 6.6 * D;
  const cy = 7.4 * D;
  const r = 5.6 * D;
  const bx = 9.2 * D;
  const by = 5.0 * D;
  const rb = 4.9 * D;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (Math.hypot(i - cx, j - cy) > r) continue;
      const dCut = Math.hypot(i - bx, j - by);
      pts.push({
        x: (i - GRID_CENTER) * GRID,
        y: (j - GRID_CENTER) * GRID,
        a: dCut < rb ? 0.16 : 1,
        star: false,
      });
    }
  }
  const star: Array<[number, number, number]> = [
    [0, 0, 1], [1, 0, 0.6], [-1, 0, 0.6], [0, 1, 0.6], [0, -1, 0.6],
  ];
  for (const [dx, dy, a] of star) {
    pts.push({
      x: (12.5 * D + dx * D - GRID_CENTER) * GRID,
      y: (1.5 * D + dy * D - GRID_CENTER) * GRID,
      a,
      star: true,
    });
  }
  return pts;
}

function buildSun(): Dot[] {
  const pts: Dot[] = [];
  const c = 7 * D;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (Math.hypot(i - c, j - c) <= 3.3 * D) {
        pts.push({ x: (i - GRID_CENTER) * GRID, y: (j - GRID_CENTER) * GRID, a: 1, star: false });
      }
    }
  }
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    for (const rr of [4.9, 6.1]) {
      pts.push({
        x: (c + dx * rr * D - GRID_CENTER) * GRID,
        y: (c + dy * rr * D - GRID_CENTER) * GRID,
        a: 1,
        star: false,
      });
    }
  }
  const d = Math.SQRT1_2;
  for (const [dx, dy] of [[d, d], [d, -d], [-d, d], [-d, -d]]) {
    pts.push({
      x: (c + dx * 4.6 * D - GRID_CENTER) * GRID,
      y: (c + dy * 4.6 * D - GRID_CENTER) * GRID,
      a: 1,
      star: false,
    });
  }
  return pts;
}

function byAngle(pts: Dot[]): Dot[] {
  return pts.slice().sort((p, q) => Math.atan2(p.y, p.x) - Math.atan2(q.y, q.x));
}

function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildMorph(from: Dot[], to: Dot[]): Slot[] {
  const moon = byAngle(from);
  const sun = byAngle(to);
  const n = Math.max(moon.length, sun.length);
  const usedA = new Array<number>(moon.length).fill(0);
  const usedB = new Array<number>(sun.length).fill(0);
  const rnd = mulberry32(0x51f15eed);
  const slots: Slot[] = [];

  for (let k = 0; k < n; k++) {
    const ia = Math.min(moon.length - 1, Math.floor((k * moon.length) / n));
    const ib = Math.min(sun.length - 1, Math.floor((k * sun.length) / n));
    const hasA = usedA[ia]++ === 0;
    const hasB = usedB[ib]++ === 0;
    const A = moon[ia];
    const B = sun[ib];

    slots.push({
      ax: hasA ? A.x : B.x,
      ay: hasA ? A.y : B.y,
      aa: hasA ? A.a : 0,
      star: hasA ? A.star : false,
      sa: hasA ? (A.s ?? 1) : (B.s ?? 1),
      pxa: (hasA ? A.px : B.px) === true,
      bx: hasB ? B.x : A.x,
      by: hasB ? B.y : A.y,
      ba: hasB ? B.a : 0,
      sb: hasB ? (B.s ?? 1) : (A.s ?? 1),
      pxb: (hasB ? B.px : A.px) === true,
      delay: rnd() * 0.25,
      spin: 1.1 * (0.6 + rnd() * 0.8),
      ox: (rnd() * 2 - 1) * 2.2,
      oy: (rnd() * 2 - 1) * 2.2,
      phase: rnd() * Math.PI * 2,
    });
  }
  return slots;
}

/** 夜里的「Gemini 式」四芒星：r = R·|cos2θ|^p，四个角细长、边线内凹。 */
function buildStar(): Dot[] {
  const pts: Dot[] = [];
  const R = 5.6 * D;
  const p = 0.5;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const dx = i - GRID_CENTER;
      const dy = j - GRID_CENTER;
      const r = Math.hypot(dx, dy);
      if (r < 0.001) {
        pts.push({ x: 0, y: 0, a: 1, star: false });
        continue;
      }
      const th = Math.atan2(dy, dx);
      const edge = R * Math.pow(Math.abs(Math.cos(2 * th)), p);
      if (r <= edge) {
        pts.push({
          x: dx * GRID,
          y: dy * GRID,
          a: 1,
          star: false,
        });
      }
    }
  }
  return pts;
}

/** 白天：河豚（圆身 + 一圈小刺 + 小尾）。 */
/* ---- 鱼形（白天河豚 / 夜里魔鬼鱼）：沿用定稿轮廓，按 px 直接采样 ---- */
/**
 * 定稿的鱼画在 260×140、52×28 的点阵上（点距 5，格心落在 2.5 / 7.5 …）。
 * 头角、刺、眼睛都是照着这套格心调的，所以这里必须用同一个步长、同一个相位
 * 去采样——换成「按按钮 px 均匀取样」时，2.6px 的点距会把两只头角并成一根
 * 前吻，1.9px 时仍有半个格的相位差。
 */
const FISH_CELL = 5;        // 设计空间里的点距
const FISH_CELL_PHASE = 2.5; // 第一个格心
const FISH_PAD_PX = 3;      // 距离按钮边的最小留白

function fishTestAt(kind: "puffer" | "manta", X: number, Y: number): boolean {
  if (kind === "manta") {
    const L = 132, x0 = 64, cy = 70;
    const v = Math.abs(Y - cy) / L;
    const sp = (X - x0) / L;
    if (sp >= 0.075 && sp <= 1.02) {
      const sEff = sp - 0.16 * v * v;
      if (sEff >= 0.02) {
        const halfWidth = (() => {
          const q = Math.min(sEff, 1);
          if (q < 0.07) return 0.055 + 0.02 * Math.sin(Math.PI * (q / 0.07));
          if (q < 0.29) { const t = (q - 0.07) / 0.22; return 0.075 + 0.425 * Math.pow(t, 0.52); }
          if (q < 0.62) { const t = (q - 0.29) / 0.33; return 0.025 + 0.475 * Math.pow(1 - t, 1.5); }
          const k = (q - 0.62) / 0.38;
          return 0.016 * (1 - k) + 0.004 * Math.sin(Math.PI * k);
        })();
        if (Math.abs(Y - cy) <= halfWidth * L * 0.86) return true;
      }
    }
    const front = x0 + 0.10 * L;
    const dy = Math.abs(Y - cy);
    const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
    if (X > front - 6 && X <= front + 10 && (near(dy, 2.5, 2.6) || near(dy, 7.5, 2.6))) return true;
    if (X > front - 20 && X <= front - 6 && near(dy, 7.5, 2.6)) return true;
    // 尾根从身体内部起笔（130 起），出体那一小段被身体盖住，露出时就已连着，
    // 不会在缩小后留一道缝。
    for (let t = 0; t <= 1; t += 0.02) {
      const tx = 130 + 84 * t;
      const ty = 70 - 22 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 26 * Math.pow(t, 3);
      // 尾巴比点格略粗一点（3 → 3.6），放大后也保证每一行都能采到点
      if (Math.hypot(X - tx, Y - ty) < 3.6) return true;
    }
    return false;
  }
  // 河豚
  const cx = 118, cy = 72, rx = 40, ry = 37;
  const nx = (X - cx) / rx, ny = (Y - cy) / ry;
  if (nx * nx + ny * ny <= 1) {
    if (Math.hypot(X - (cx + 22), Y - (cy - 12)) < 3.6) return false;
    if (Math.hypot(X - (cx + 22), Y - (cy + 12)) < 3.6) return false;
    return true;
  }
  if (X < cx - 36 && X > cx - 60) {
    const t = (cx - 36 - X) / 24;
    if (Math.abs(Y - cy) <= 3 + t * 12) return true;
  }
  if (X > cx - 14 && X < cx + 8) {
    const t = (X - (cx - 14)) / 22;
    const h = Math.sin(Math.PI * t) * 9;
    if (Y < cy - ry + 6 && Y > cy - ry + 6 - h) return true;
    if (Y > cy + ry - 6 && Y < cy + ry - 6 + h * 0.8) return true;
  }
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    for (const r of [1.12, 1.26]) {
      const sx = cx + Math.cos(a) * rx * r;
      const sy = cy + Math.sin(a) * ry * r;
      if (Math.hypot(X - sx, Y - sy) < 3.1) return true;
    }
  }
  return false;
}

interface FishBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

const FISH_BOXES = new Map<"puffer" | "manta", FishBox>();

/** 轮廓在设计空间里的包围盒（含刺、鳍、尾）。 */
function fishBox(kind: "puffer" | "manta"): FishBox {
  const hit = FISH_BOXES.get(kind);
  if (hit) return hit;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let Y = 6; Y <= 138; Y += 0.6) {
    for (let X = 24; X <= 240; X += 0.6) {
      if (!fishTestAt(kind, X, Y)) continue;
      if (X < minX) minX = X;
      if (X > maxX) maxX = X;
      if (Y < minY) minY = Y;
      if (Y > maxY) maxY = Y;
    }
  }
  const box = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
  FISH_BOXES.set(kind, box);
  return box;
}

/**
 * 把定稿的鱼装进按钮：在设计空间的原始格心上采样，再等比缩放、居中。
 * 点和点距都由 k 决定，所以换个按钮宽高，鱼只是整体变大变小，轮廓不走样。
 */
function sampleFish(kind: "puffer" | "manta", boxW: number, boxH: number): Dot[] {
  const box = fishBox(kind);
  const k = Math.min(
    (boxW - FISH_PAD_PX * 2) / box.w,
    (boxH - FISH_PAD_PX * 2) / box.h,
  );
  const out: Dot[] = [];
  // 点径按定稿比例（点 4 : 点距 5）跟着缩放，按钮加大时鱼不会越画越稀。
  const dotScale = clamp((FISH_CELL * 0.8 * k) / DOT_PX, 0.7, 2.4);
  const i0 = Math.floor((box.cx - box.w / 2 - FISH_CELL_PHASE) / FISH_CELL);
  const i1 = Math.ceil((box.cx + box.w / 2 - FISH_CELL_PHASE) / FISH_CELL);
  const j0 = Math.floor((box.cy - box.h / 2 - FISH_CELL_PHASE) / FISH_CELL);
  const j1 = Math.ceil((box.cy + box.h / 2 - FISH_CELL_PHASE) / FISH_CELL);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const X = FISH_CELL_PHASE + i * FISH_CELL;
      const Y = FISH_CELL_PHASE + j * FISH_CELL;
      if (!fishTestAt(kind, X, Y)) continue;
      out.push({
        x: (X - box.cx) * k,
        y: (Y - box.cy) * k,
        a: 1,
        star: false,
        px: true,
        s: dotScale,
      });
    }
  }
  return out;
}

export type ModeSwitchMotif = "sun-moon" | "sun-star" | "puffer-manta";

const MORPH_CACHE = new Map<string, Slot[]>();
function morphFor(motif: ModeSwitchMotif, boxW: number, boxH: number): Slot[] {
  // 鱼按按钮尺寸采样，缓存键要带上宽高；格子图标尺寸无关。
  const key = motif === "puffer-manta" ? `${motif}@${boxW}x${boxH}` : motif;
  const hit = MORPH_CACHE.get(key);
  if (hit) return hit;
  const sun = buildSun();
  const built =
    motif === "sun-star"
      ? buildMorph(buildStar(), sun)
      : motif === "puffer-manta"
        ? buildMorph(sampleFish("manta", boxW, boxH), sampleFish("puffer", boxW, boxH))
        : buildMorph(buildMoon(), sun);
  MORPH_CACHE.set(key, built);
  return built;
}

/* ---------- 按键轮廓（圆角矩形） ---------- */

/**
 * 按宽高生成圆角矩形周长采样：同一套分段逻辑，方形/长方形通用。
 * 半径必须跟 CSS 的 border-radius 一致，否则按钮一拉长，光会从圆角里切出去。
 */
function buildEdge(w: number, h: number, radius: number) {
  // 光路走在描边内侧：1px 边框 + 1.2px 余量
  const inset = 2.2;
  const sw = w - inset * 2;
  const sh = h - inset * 2;
  const r = Math.max(0, Math.min(radius, Math.min(sw, sh) / 2));
  const lineX = sw - r * 2;
  const lineY = sh - r * 2;
  const arc = (Math.PI * r) / 2;
  const len = 2 * lineX + 2 * lineY + 4 * arc;
  const segs = [
    { kind: "line", len: lineX, x0: inset + r, y0: inset, x1: inset + sw - r, y1: inset },
    { kind: "arc", len: arc, cx: inset + sw - r, cy: inset + r, a0: -Math.PI / 2, a1: 0 },
    { kind: "line", len: lineY, x0: inset + sw, y0: inset + r, x1: inset + sw, y1: inset + sh - r },
    { kind: "arc", len: arc, cx: inset + sw - r, cy: inset + sh - r, a0: 0, a1: Math.PI / 2 },
    { kind: "line", len: lineX, x0: inset + sw - r, y0: inset + sh, x1: inset + r, y1: inset + sh },
    { kind: "arc", len: arc, cx: inset + r, cy: inset + sh - r, a0: Math.PI / 2, a1: Math.PI },
    { kind: "line", len: lineY, x0: inset, y0: inset + sh - r, x1: inset, y1: inset + r },
    { kind: "arc", len: arc, cx: inset + r, cy: inset + r, a0: Math.PI, a1: Math.PI * 1.5 },
  ] as const;
  const pointAt = (input: number): [number, number] => {
    let u = ((input % 1) + 1) % 1;
    let d = u * len;
    for (const sg of segs) {
      if (d <= sg.len) {
        const f = sg.len === 0 ? 0 : d / sg.len;
        if (sg.kind === "line") {
          return [sg.x0 + (sg.x1 - sg.x0) * f, sg.y0 + (sg.y1 - sg.y0) * f];
        }
        const a = sg.a0 + (sg.a1 - sg.a0) * f;
        return [sg.cx + Math.cos(a) * r, sg.cy + Math.sin(a) * r];
      }
      d -= sg.len;
    }
    return [inset + r, inset];
  };
  // 右上角、左下角圆弧的中点（u 值）：流光停在这两个转角上，不随按钮长宽漂移。
  const arcCenterU = (index: number) => {
    let acc = 0;
    for (let i = 0; i < index; i++) acc += segs[i].len;
    return (acc + segs[index].len / 2) / len;
  };
  return { pointAt, r, len, trU: arcCenterU(1), blU: arcCenterU(5) };
}

export interface ModeSwitchTuning {
  /** 点阵整体缩放（1 = 原始大小） */
  iconScale?: number;
  /** 单个点的大小 */
  dotScale?: number;
  /** 变形时的旋转幅度 */
  spin?: number;
  /** 点阵发光强度 */
  glow?: number;
  /** 边缘光长度 */
  edgeLen?: number;
  /** 边缘光强度 */
  edgeAlpha?: number;
  /** 边缘光模糊 */
  edgeBlur?: number;
}

export interface ModeSwitchOptions {
  dark: boolean;
  /** 设置页主题不是 auto 时，按钮只显示当前主题，不允许覆盖。 */
  enabled?: boolean;
  onChange: (dark: boolean) => void;
  tuning?: ModeSwitchTuning;
  /** 题材：默认日⇄月；sun-star 是日⇄四芒星。 */
  motif?: ModeSwitchMotif;
  /** 按钮尺寸；默认 36×36。 */
  width?: number;
  height?: number;
  /** 圆角半径，要和 CSS 的 border-radius 一致；默认 11。 */
  radius?: number;
}

export interface ModeSwitchHandle {
  setDark(dark: boolean, animate?: boolean): void;
  refreshAccent(): void;
  setEnabled(enabled: boolean): void;
  setTuning(tuning: ModeSwitchTuning): void;
}

export function initModeSwitch(
  container: HTMLElement,
  options: ModeSwitchOptions,
): ModeSwitchHandle | null {
  const canvas = container.querySelector<HTMLCanvasElement>(".mode-switch-canvas");
  const btn = container.querySelector<HTMLButtonElement>(".mode-switch-btn");
  if (!canvas || !btn) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const c2d: CanvasRenderingContext2D = ctx;
  const canvasEl: HTMLCanvasElement = canvas;
  const btnEl: HTMLButtonElement = btn;
  const sr = container.querySelector<HTMLElement>(".mode-switch-sr");

  const W = options.width ?? SIZE;
  const H = options.height ?? SIZE;
  const edge = buildEdge(W, H, options.radius ?? 11);
  /** 流光按按钮高度等比放大；36×36 的线上按钮是基准（1）。 */
  const lightScale = clamp(Math.min(W, H) / SIZE, 0.8, 2.4);
  const morph = morphFor(options.motif ?? "sun-moon", W, H);
  let enabled = options.enabled !== false;
  let tune: Required<ModeSwitchTuning> = {
    iconScale: 1,
    dotScale: 1,
    spin: 1,
    glow: 1,
    edgeLen: 1,
    edgeAlpha: 1,
    edgeBlur: 1,
    ...options.tuning,
  };
  let dpr = 1;
  let accentLab = readAccent(container);
  let dotPalette = makeDotPalette(accentLab);
  let edgePalette = makeEdgePalette(accentLab);

  const state = {
    t: options.dark ? 0 : 1,
    target: options.dark ? 0 : 1,
    checked: !options.dark,
    springing: false,
    velocity: 0,
  };
  btnEl.setAttribute("aria-checked", String(state.checked));

  function applyEnabled() {
    btnEl.disabled = !enabled;
    btnEl.setAttribute("aria-disabled", String(!enabled));
    btnEl.setAttribute("aria-label", enabled ? "切换明暗模式" : "主题由设置页固定");
  }
  applyEnabled();

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = reducedQuery.matches;
  const onReduceChange = (e: MediaQueryListEvent) => {
    reduced = e.matches;
    if (!reduced) startLoop();
    else draw(performance.now() / 1000);
  };
  if (reducedQuery.addEventListener) reducedQuery.addEventListener("change", onReduceChange);

  function setupCanvas() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvasEl.width = Math.round(W * dpr);
    canvasEl.height = Math.round(H * dpr);
    canvasEl.style.width = `${W}px`;
    canvasEl.style.height = `${H}px`;
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** 对齐到设备像素，点阵在高分屏上不会糊成一团。 */
  function snapPx(v: number) {
    return Math.round(v * dpr) / dpr;
  }

  function drawDots(t: number, time: number) {
    const dotLab = sample(dotPalette, t);
    const [dr, dg, db] = oklabToRgb(dotLab);
    const env = Math.sin(Math.PI * clamp(t, 0, 1));
    const glowA = (1 - smoothstep((t - 0.35) / 0.25)) * 0.46 * tune.glow;
    const sizeBase = Math.max(
      1 / dpr,
      Math.round(DOT_PX * (1 - 0.15 * env) * tune.dotScale * dpr) / dpr,
    );
    const half = sizeBase / 2;
    const cx = W / 2;
    const cy = H / 2;
    const glowPath = new Path2D();
    const pts: Array<[number, number, number, number]> = [];

    for (const s of morph) {
      const local = clamp((t - s.delay) / (1 - s.delay), 0, 1);
      const e = smoothstep(local);
      let x = lerp(s.ax, s.bx, e);
      let y = lerp(s.ay, s.by, e);

      // 变形途中绕中心轻轻旋转，结束后回到正位。
      const ang = s.spin * tune.spin * env;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      const rx = x * cs - y * sn;
      const ry = x * sn + y * cs;
      x = rx + s.ox * GRID * env;
      y = ry + s.oy * GRID * env;

      let alpha = lerp(s.aa, s.ba, e);
      if (s.star && alpha > 0.001) {
        const tw = reduced ? 1 : 0.72 + 0.28 * Math.sin(time * 2.6 + s.phase);
        alpha *= lerp(tw, 1, e);
      }
      if (alpha <= 0.005) continue;

      const sScale = lerp(s.sa ?? 1, s.sb ?? 1, e);
      const dotSize = Math.max(1 / dpr, Math.round(sizeBase * sScale * dpr) / dpr);
      const dotHalf = dotSize / 2;
      // 鱼的点坐标已经是按钮 px，只有格子图标才要乘 UNIT 换算。
      const raw = s.pxa && s.pxb;
      const k = raw ? 1 : UNIT * tune.iconScale;
      const px = cx + x * k;
      const py = cy + y * k;
      const sx = snapPx(px - dotHalf);
      const sy = snapPx(py - dotHalf);
      pts.push([sx, sy, alpha, dotSize]);
      if (glowA > 0.01 && alpha > 0.5) {
        glowPath.rect(sx - dotHalf * 0.08, sy - dotHalf * 0.08, dotSize * 1.16, dotSize * 1.16);
      }
    }

    if (glowA > 0.01) {
      c2d.save();
      c2d.shadowColor = `rgba(212, 231, 255, ${glowA})`;
      c2d.shadowBlur = 3;
      c2d.fillStyle = `rgba(212, 231, 255, ${glowA})`;
      c2d.fill(glowPath);
      c2d.restore();
    }

    for (const [px, py, alpha, size] of pts) {
      c2d.fillStyle = `rgba(${dr}, ${dg}, ${db}, ${alpha})`;
      c2d.fillRect(px, py, size, size);
    }
  }

  function drawEdgeLight(t: number, edgeLab: Lab) {
    // 夜里停在左下角，白天走到右上角（与旧版滑块的方向一致）。
    const u0 = lerp(edge.blU, edge.trU + 1, smoothstep(t));
    // 光带长度按像素定（36×36 时约 32 / 28px），不按周长比例：按钮拉长后
    // 仍然是一小段掠过转角的光，而不是沿整条边摊开一条长线。
    const halfPx = lerp(16.5, 14, t);
    const half = halfPx / edge.len;
    // 采样段和描边组都按光带的实际像素长度算：36×36 时仍是原来的 48 / 16，
    // 线上外观不变；按钮放大后组距保持在 2px 左右，不会因为组太少而把一道
    // 连续的光画成一串珠子。
    const bandPx = halfPx * 2;
    const steps = clamp(Math.round(bandPx / 0.9), 48, 360);
    const groups = clamp(Math.round(bandPx / 2.1), 16, 96);
    const step = (half * 2) / steps;
    const edgeCss = css(edgeLab);
    const night = t < 0.6;
    // 明暗共用一套形状：一条薄晕 + 一根细芯，位置、走向、宽度都一样，只有
    // 颜色和强度分两套。夜里是白芯 + 冷色晕，靠 "lighter" 叠出亮边；白天
    // 玻璃是浅色，白芯会融进背景，所以细芯换成主体色、晕换成更淡的主体色，
    // 白底上细芯才立得出来。不再额外加宽模糊——那会把边缘光摊成一团雾。
    const halo = night
      ? { width: 2.0, blur: 6, color: edgeCss, alpha: 0.2 }
      : { width: 2.1, blur: 5.5, color: css(mixLab(edgeLab, EDGE_WHITE, 0.55)), alpha: 0.3 };
    const core = night
      ? { width: 0.9, blur: 3, color: "#ffffff", alpha: lerp(0.9, 0.55, t) * 0.34 }
      : { width: 1.0, blur: 2, color: edgeCss, alpha: lerp(0.6, 0.78, smoothstep(t)) };
    // 上面的宽度和模糊是照 36×36 调的绝对值；按钮放大后按比例跟上，
    // 否则同一道流光摊在更大的面上会细得像根头发丝。
    // 线宽跟着放大，模糊只放大开方倍：否则大按钮上的光会摊成一团雾，
    // 失去原来那根细芯。
    halo.width *= lightScale;
    core.width *= lightScale;
    const blurK = Math.sqrt(lightScale);
    halo.blur *= blurK;
    core.blur *= blurK;

    // 白天的光比夜里显眼，两端要收得更急，否则弧线两头会看出硬切口。
    const falloff = night ? 2.6 : 4.2;
    const slices: Array<{ ax: number; ay: number; bx: number; by: number; g: number }> = [];
    for (let i = 0; i < steps; i++) {
      const f = ((i + 0.5) / steps) * 2 - 1;
      const g = Math.exp(-falloff * f * f);
      const u = u0 - half + (i + 0.5) * step;
      const a = edge.pointAt(u - step * 0.55);
      const b = edge.pointAt(u + step * 0.55);
      slices.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], g });
    }

    c2d.save();
    // 光只在按键内侧走：不压住 1px 描边，光晕也不会被画布边缘硬切成一块色斑。
    c2d.beginPath();
    c2d.roundRect(1.2, 1.2, W - 2.4, H - 2.4, Math.max(1, edge.r - 0.6));
    c2d.clip();
    c2d.lineCap = "round";
    if (night) c2d.globalCompositeOperation = "lighter";

    const strokeBand = (
      width: number,
      blur: number,
      color: string,
      factor: number,
      groupCount: number,
    ) => {
      const per = steps / groupCount;
      c2d.shadowColor = color;
      c2d.shadowBlur = blur;
      c2d.lineWidth = width;
      c2d.strokeStyle = color;
      for (let g = 0; g < groupCount; g++) {
        const start = Math.round(g * per);
        const end = Math.min(steps - 1, Math.round((g + 1) * per) - 1);
        let weight = 0;
        for (let k = start; k <= end; k++) weight += slices[k].g;
        c2d.globalAlpha = (weight / per) * factor;
        const a = slices[start];
        const b = slices[end];
        c2d.beginPath();
        c2d.moveTo(a.ax, a.ay);
        c2d.lineTo(b.bx, b.by);
        c2d.stroke();
      }
    };

    // 下标用 Math.round 裁到范围内，组距不必整除 steps。
    strokeBand(halo.width, halo.blur, halo.color, halo.alpha, groups);
    strokeBand(core.width, core.blur, core.color, core.alpha, groups);
    c2d.restore();
  }

  function draw(time: number) {
    const t = clamp(state.t, 0, 1);
    const edgeLab = sample(edgePalette, t);
    c2d.clearRect(0, 0, W, H);
    drawDots(t, time);
    drawEdgeLight(t, edgeLab);
  }

  function setChecked(dark: boolean) {
    state.checked = !dark;
    btnEl.setAttribute("aria-checked", String(state.checked));
  }

  function userCommit(dark: boolean, announce = true) {
    if (!enabled) return;
    const changed = state.checked !== !dark;
    setChecked(dark);
    state.target = dark ? 0 : 1;
    if (changed) {
      btnEl.dispatchEvent(new Event("change", { bubbles: true }));
      if (announce && sr) sr.textContent = dark ? "深色" : "浅色";
      options.onChange(dark);
    }
    state.springing = Math.abs(state.t - state.target) > 0.0005;
    if (!state.springing) state.velocity = 0;
    startLoop();
  }

  function setEnabled(next: boolean) {
    if (enabled === next) return;
    enabled = next;
    applyEnabled();
  }

  function setDark(dark: boolean, animate = true) {
    const target = dark ? 0 : 1;
    if (state.checked === !dark) return;
    setChecked(dark);
    state.target = target;
    state.velocity = 0;
    if (!animate) {
      state.t = target;
      state.springing = false;
      draw(performance.now() / 1000);
      return;
    }
    state.springing = Math.abs(state.t - target) > 0.0005;
    startLoop();
  }

  function refreshAccent() {
    const next = readAccent(container);
    const close = (a: Lab, b: Lab) =>
      Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-6;
    if (close(next, accentLab)) return;
    accentLab = next;
    dotPalette = makeDotPalette(accentLab);
    edgePalette = makeEdgePalette(accentLab);
    draw(performance.now() / 1000);
  }

  btnEl.addEventListener("click", () => {
    state.velocity = 0;
    userCommit(state.checked, true);
  });

  btnEl.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      state.velocity = 0;
      userCommit(state.checked, true);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      state.velocity = 0;
      userCommit(false, true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.velocity = 0;
      userCommit(true, true);
    }
  });

  function stepSpring(dt: number) {
    if (!state.springing) return;
    const omega = reduced ? 30 : 10;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = -omega * omega * (state.t - state.target) - 2 * omega * state.velocity;
      state.velocity += a * h;
      state.t += state.velocity * h;
    }
    if (Math.abs(state.t - state.target) < 0.0005 && Math.abs(state.velocity) < 0.005) {
      state.t = state.target;
      state.velocity = 0;
      state.springing = false;
    }
  }

  function starTwinkleActive() {
    return !reduced && state.t < 0.18 && !state.springing;
  }

  let raf: number | null = null;
  let lastFrame = 0;
  let lastPaint = 0;

  function frame(now: number) {
    raf = null;
    const dt = lastFrame ? Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000)) : 1 / 60;
    lastFrame = now;
    stepSpring(dt);

    // 回弹用满帧；只剩星星闪烁时降到 30fps，夜间待机少画一半。
    if (state.springing || now - lastPaint >= 1000 / 30) {
      draw(now / 1000);
      lastPaint = now;
    }

    if (state.springing || (starTwinkleActive() && !document.hidden)) {
      raf = requestAnimationFrame(frame);
    } else {
      lastFrame = 0;
    }
  }

  function startLoop() {
    if (document.hidden || raf !== null) return;
    lastFrame = 0;
    raf = requestAnimationFrame(frame);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (raf !== null) {
        cancelAnimationFrame(raf);
        raf = null;
      }
      lastFrame = 0;
    } else {
      draw(performance.now() / 1000);
      if (state.springing || starTwinkleActive()) startLoop();
    }
  });

  window.addEventListener("resize", () => {
    setupCanvas();
    draw(performance.now() / 1000);
  });

  setupCanvas();
  draw(performance.now() / 1000);
  if (starTwinkleActive()) startLoop();

  return {
    setDark,
    refreshAccent,
    setEnabled,
    setTuning(next: ModeSwitchTuning) {
      tune = { ...tune, ...next };
      draw(performance.now() / 1000);
    },
  };
}
