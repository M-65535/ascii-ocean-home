/**
 * 设置页两侧的鲨鱼。
 *
 * 直接拿新标签页那套 `AsciiRenderer`：同一个光栅器、同一套字形和墨色，
 * 只是画布是透明的、不铺海底。鱼按真实引擎的规则游，但节点位置钉死：
 * 头朝上，原地摆尾，"游而不走"。
 *
 * 点一下某一侧：
 *   1. 停摆尾，把身体缓动摆正（swimScale 1→0）；
 *   2. 定格采样，按字符格切开；
 *   3. 每个二维码模块按 (u, v) 反查源格子（纵坐标选行、横坐标选该行第几个），
 *      行错峰起飞，带小弧线，落位时补实心模块；
 *   4. 成型后颜色从鲨鱼墨色渐变到强调色。
 * 再点二维码：颜色收回墨色 → 粒子原路飞回 → 变回鲨鱼 → 恢复摆尾。
 */
import qrcode from "qrcode-generator";
import { AsciiRenderer } from "../src/renderer";
import { SHARK_NODES, type Shark, type SharkKind } from "../src/world";

/**
 * 右侧二维码的内容（只有右侧用）。竖着排，一条一项，每项带一行说明文字。
 * 目前是占位文本：扫出来就是这行字，不会指向任何失联的网址。
 * 等 B 站合集 / 小红书主页建好，把 text 换成链接、发一次更新即可。
 */
/**
 * 注意：二维码内容只能放 ASCII。`qrcode-generator` 默认的 stringToBytes 只取
 * 每个字符的低 8 位，中文会被截成乱码；说明文字走 canvas 绘制，不受这个限制。
 */
/**
 * 一键开关：上架版只放第一块（占位码），其余的等更新时把这里改成 true。
 * 打开后按 QR_ITEMS 的顺序全部竖排出来，排版和编号都会自动重算。
 */
const QR_ALL_READY = false;

const QR_ITEMS: { text: string; caption: string }[] = [
  // 上架版这块是纯测试码：扫出来就是项目名，不指向任何网址。
  // 真链接出来以后，把这一条的 text / caption 换成 B 站合集，再把下面两项放出来。
  { text: "ASCII Ocean Home", caption: "测试码" },
  // 下面两项先写好不画：等小红书 / 打赏开通，改 text 再把 QR_ALL_READY 打开。
  { text: "ASCII Ocean Home - xiaohongshu (coming soon)", caption: "小红书" },
  { text: "ASCII Ocean Home - tip jar (coming soon)", caption: "打赏" },
];

/** 当前实际画出来的那几块。 */
function activeQrItems() {
  return QR_ALL_READY ? QR_ITEMS : QR_ITEMS.slice(0, 1);
}

/** 左侧彩蛋轮换的物种。蝠鲼 / 鳐的翼展比同体长的鲨鱼宽得多，buildShark 会按 EGG_WIDTH 缩短它。 */
const EGG_KINDS: SharkKind[] = [
  "classic", "hammerhead", "tiger", "zebra", "mako", "thresher", "nurse",
  "whaleshark", "manta", "stingray", "sawshark",
];

/**
 * 各物种「画出来的最大宽度 / 体长」。1920×1440 侧栏里逐条量出来的，
 * 留了一点余量：蝠鲼 0.763、鳐 0.584、鲸鲨 0.436，比普通鲨鱼宽出一倍，
 * 按同一个体长画会顶到设置卡片上。
 */
const EGG_WIDTH: Record<string, number> = {
  classic: 0.33,
  hammerhead: 0.28,
  tiger: 0.30,
  zebra: 0.21,
  mako: 0.34,
  thresher: 0.29,
  nurse: 0.22,
  whaleshark: 0.45,
  manta: 0.90,
  stingray: 0.60,
  sawshark: 0.24,
};

interface PlaceSpec {
  kind: SharkKind;
  size: number;
  lane: number;
  center: number;
  phase: number;
}

const LEFT: PlaceSpec = { kind: "classic", size: 0.40, lane: 0.50, center: 0.5, phase: 0.0 };
const RIGHT: PlaceSpec = { kind: "hammerhead", size: 0.36, lane: 0.50, center: 0.5, phase: 1.6 };

const SIDE_CELL = 6;
const BEAT = 3.6;
const INK_MIX = Number(new URLSearchParams(location.search).get("ink") ?? 0.3) || 0;
const FRAME_MS = 1000 / 30;

/** 变形节奏。 */
const MORPH_SEC = 1.8;
const STAGGER = 0.3;
const ARC_CELLS = 3;
const TILE_FROM = 0.72;
const STRAIGHTEN_MS = 420;
const HOLD_MS = 120;
const COLOR_MS = 600;
const BACK_COLOR_MS = 500;
/** 二维码墨色的亮度上限：鲨鱼平均色太白会扫不出来。 */
const INK_CAP = 140;

function accentRgb(): [number, number, number] {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  const hex = raw.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = raw.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : [47, 99, 208];
}

function standingShark(spec: PlaceSpec, id: number, x: number, length: number, centerY: number): Shark {
  const nodes = new Float32Array(SHARK_NODES * 2);
  const headY = centerY - length / 2;
  for (let k = 0; k < SHARK_NODES; k++) {
    const s = k / (SHARK_NODES - 1);
    nodes[k * 2] = x;
    nodes[k * 2 + 1] = headY + s * length;
  }
  return {
    id,
    kind: spec.kind,
    length,
    nodes,
    heading: -Math.PI / 2,
    speed: 60,
    phase: spec.phase,
    turn: 0,
    hunger: 0,
    wander: 0,
    orbitDir: 1,
    orbitRadius: 0,
    target: null,
    retargetAt: Number.POSITIVE_INFINITY,
    depth: 0.62,
    stage: 3,
    stageSpeed: 1,
    exitRolled: false,
    swimScale: 1,
  };
}

export interface SideSharks {
  setLight(light: boolean): void;
  syncInk(): void;
  destroy(): void;
}

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
const BASE_DPR = window.devicePixelRatio || 1;

let qrMatrices: boolean[][][] | null = null;
/** 每一项一个矩阵；模块数按各自的内容定，画的时候按最大的对齐。 */
function qrModules(): boolean[][][] {
  if (qrMatrices) return qrMatrices;
  qrMatrices = activeQrItems().map((item) => {
    const qr = qrcode(0, "M");
    qr.addData(item.text);
    qr.make();
    const n = qr.getModuleCount();
    const rows: boolean[][] = [];
    for (let y = 0; y < n; y++) {
      const row: boolean[] = [];
      for (let x = 0; x < n; x++) row.push(qr.isDark(y, x));
      rows.push(row);
    }
    return rows;
  });
  return qrMatrices;
}

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  g: number;
  b: number;
}

interface Target {
  src: Cell;
  x: number;
  y: number;
  s: number;
  delay: number;
}

interface Fade {
  src: Cell;
  delay: number;
}

interface QrGeo {
  cell: number;
  side: number;
  left: number;
  top: number;
  capH: number;
  caption: string;
}

interface Built {
  targets: Target[];
  fade: Fade[];
  geos: QrGeo[];
  cell: number;
  ink: [number, number, number];
}

interface SideState {
  mode: "shark" | "qr";
  m: number;
  dir: -1 | 0 | 1;
  colorMix: number;
  built: Built | null;
  raf: number;
  colorRaf: number;
  busy: boolean;
  last: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a: number, b: number, t: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};

export function mountSideSharks(left: HTMLCanvasElement, right: HTMLCanvasElement): SideSharks {
  const renderers = [
    new AsciiRenderer(left, { alpha: true }),
    new AsciiRenderer(right, { alpha: true }),
  ];
  const canvases = [left, right];
  const qrCanvases = canvases.map((canvas) => {
    const qrCanvas = document.createElement("canvas");
    qrCanvas.className = `side-qr ${canvas.classList.contains("is-left") ? "is-left" : "is-right"}`;
    qrCanvas.setAttribute("aria-hidden", "true");
    canvas.after(qrCanvas);
    return qrCanvas;
  });
  const ctxs = qrCanvases.map((c) => c.getContext("2d"));
  const specs = [LEFT, RIGHT];
  const dark = () => document.documentElement.classList.contains("dark");
  for (const r of renderers) r.setLight(!dark());

  const sides: SideState[] = [0, 1].map(() => ({
    mode: "shark",
    m: 0,
    dir: 0,
    colorMix: 0,
    built: null,
    raf: 0,
    colorRaf: 0,
    busy: false,
    last: 0,
  }));

  /** 每一侧当前的物种：左侧是彩蛋轮换的对象，右侧固定锤头鲨。 */
  const kinds: SharkKind[] = [LEFT.kind, RIGHT.kind];
  let eggBusy = false;
  let sharks: Shark[][] = [[], []];
  let raf = 0;
  let lastPaint = 0;
  let lastTime = 0;
  let clock = 0;
  let dpr = Math.min(2, BASE_DPR);
  /** 每个侧鲨鱼的基础节点位置（入场位移以它为基准）。 */
  const baseNodes: (Float32Array | null)[] = [null, null];
  /** 入场：从画面下方按真实游速游进来（不再用缓动「划上去」）。 */
  const entrance = [
    { t0: 0, delay: 0, done: false, offset: -1, last: 0, exit: false },
    { t0: 0, delay: 260, done: false, offset: -1, last: 0, exit: false },
  ];
  let entranceStarted = false;
  let LW = 1;
  let LH = 1;

  const margin = () => Math.max(0, (window.innerWidth - 1180) / 2);

  /** 按当前物种重建一侧的鲨鱼（入场、换物种、窗口变化都走这里）。 */
  function buildShark(i: number) {
    const spec = specs[i];
    const x = i === 0 ? LW * spec.lane : LW * (1 - spec.lane);
    // 宽度上限按物种自己的比例算：蝠鲼按普通鲨鱼的体长画会横向撑爆侧栏
    const maxLen = Math.floor(((LW - 10) / (EGG_WIDTH[kinds[i]] ?? 0.33)) * 0.92);
    const length = Math.max(60, Math.min(Math.round(LH * spec.size), maxLen));
    sharks[i] = [standingShark({ ...spec, kind: kinds[i] }, i + 1, x, length, LH * spec.center)];
    baseNodes[i] = Float32Array.from(sharks[i][0].nodes);
  }

  function layout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const m = Math.floor(margin());
    dpr = Math.min(2, BASE_DPR);
    const zoom = Math.min(4, Math.max(0.25, (window.devicePixelRatio || 1) / BASE_DPR));
    LW = m * zoom;
    LH = h * zoom;
    const wide = m >= 88 && w >= 1100;

    canvases.forEach((canvas, i) => {
      const qrCanvas = qrCanvases[i];
      const visible = wide && sides[i].mode === "shark";
      canvas.style.display = visible ? "block" : "none";
      canvas.style.pointerEvents = wide ? "auto" : "none";
      qrCanvas.style.display = wide && sides[i].mode === "qr" ? "block" : "none";
      if (!wide) return;

      canvas.style.width = `${m}px`;
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(LW * dpr);
      canvas.height = Math.round(LH * dpr);
      qrCanvas.style.width = `${m}px`;
      qrCanvas.style.height = `${h}px`;
      qrCanvas.width = canvas.width;
      qrCanvas.height = canvas.height;
      const ctx = ctxs[i];
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      buildShark(i);
      renderers[i].resize(LW, LH, dpr, SIDE_CELL);
    });

    // 二维码那一侧重画：已经成型就直接画最终态
    sides.forEach((s, i) => {
      if (s.mode === "qr" && s.built) drawSide(i);
    });

    if (!wide) {
      sharks = [[], []];
      canvases.forEach((canvas) => {
        canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      });
    }
  }

  /**
   * 入场起点：让鲨鱼的**吻端**刚好在视口下缘外一点——头先露出来，再整条游进来。
   * 用最小 y（吻端）反推偏移；之前用最大 y，结果一开机整条鱼已经露在画面里了。
   */
  function startOffsetFor(base: Float32Array): number {
    let minY = Infinity;
    for (let n = 0; n < SHARK_NODES; n++) minY = Math.min(minY, base[n * 2 + 1]);
    return Math.max(40, LH + 26 - minY);
  }

  /** 出场终点：让尾端彻底移出视口上缘——往它头朝的方向游走，而不是缩回下面。 */
  function endOffsetFor(base: Float32Array): number {
    let maxY = -Infinity;
    for (let n = 0; n < SHARK_NODES; n++) maxY = Math.max(maxY, base[n * 2 + 1]);
    return Math.max(40, maxY + 26);
  }

  /** 每帧把入场位移写进节点：匀速上浮 + 极轻的横向漂移，看起来是「游」上来的。 */
  function updateEntrance(now: number) {
    for (let i = 0; i < 2; i++) {
      const e = entrance[i];
      const base = baseNodes[i];
      const shark = sharks[i][0];
      if (!base || !shark) continue;

      // 彩蛋：头朝上、朝着自己前进的方向游出画面（不是往回缩），出画那一刻换物种，
      // 再从下方游进来。换完必须立刻按新起点摆好节点，否则会有一帧停在原位闪一下。
      if (e.exit) {
        const dt = Math.min(0.05, Math.max(0, (now - e.last) / 1000));
        e.last = now;
        const end = -endOffsetFor(base);
        e.offset = Math.max(end, e.offset - shark.length * 0.5 * dt);
        const sway = Math.sin(clock * 0.9 + i * 1.7) * (shark.length * 0.012);
        for (let n = 0; n < SHARK_NODES; n++) {
          shark.nodes[n * 2] = base[n * 2] + sway;
          shark.nodes[n * 2 + 1] = base[n * 2 + 1] + e.offset;
        }
        if (e.offset <= end) {
          const at = EGG_KINDS.indexOf(kinds[i]);
          kinds[i] = EGG_KINDS[(at + 1) % EGG_KINDS.length];
          buildShark(i);
          const fresh = baseNodes[i];
          const next = sharks[i][0];
          e.exit = false;
          e.done = false;
          e.offset = fresh ? startOffsetFor(fresh) : 0;
          e.last = now;
          if (fresh && next) {
            for (let n = 0; n < SHARK_NODES; n++) {
              next.nodes[n * 2] = fresh[n * 2];
              next.nodes[n * 2 + 1] = fresh[n * 2 + 1] + e.offset;
            }
          }
          eggBusy = false;
        }
        continue;
      }

      if (e.done || reduced.matches) {
        if (!e.done) {
          e.done = true;
          shark.nodes.set(base);
        }
        continue;
      }
      // 还没轮到出发
      if (now < e.t0 + e.delay) {
        e.offset = startOffsetFor(base);
        e.last = now;
      } else {
        if (e.offset < 0) {
          e.offset = startOffsetFor(base);
          e.last = now;
        }
        const dt = Math.min(0.05, Math.max(0, (now - e.last) / 1000));
        e.last = now;
        // 巡航速度按体长算：约 0.5 个体长/秒，和刚进设置时一样；
        // 最后 170px 逐渐减速，停下不留顿挫
        const speed = shark.length * 0.5;
        const ease = Math.min(1, e.offset / 170);
        e.offset = Math.max(0, e.offset - speed * (0.12 + 0.88 * ease) * dt);
        if (e.offset < 1) e.offset = 0;
      }
      const offset = e.offset;
      // 尾巴在摆（phase 在涨），这里只给整条鱼一点横向漂移
      const sway = offset > 0 ? Math.sin(clock * 0.9 + i * 1.7) * (shark.length * 0.012) : 0;
      for (let n = 0; n < SHARK_NODES; n++) {
        shark.nodes[n * 2] = base[n * 2] + sway;
        shark.nodes[n * 2 + 1] = base[n * 2 + 1] + offset;
      }
      if (offset <= 0) {
        e.done = true;
        shark.nodes.set(base);
      }
    }
  }

  function finishEntrance() {
    for (let i = 0; i < 2; i++) {
      const e = entrance[i];
      if (e.done || e.exit) continue;
      e.done = true;
      const base = baseNodes[i];
      if (base && sharks[i][0]) sharks[i][0].nodes.set(base);
    }
  }

  function paint(t: number) {
    for (let i = 0; i < renderers.length; i++) {
      if (sides[i].mode !== "shark" || !sharks[i].length) continue;
      renderers[i].renderSharks(sharks[i], t);
    }
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = lastTime ? Math.min(0.06, (now - lastTime) / 1000) : 0;
    lastTime = now;
    if (now - lastPaint < FRAME_MS - 1) return;
    lastPaint = now;
    clock += dt;
    for (const side of sharks) for (const s of side) s.phase += dt * BEAT;
    updateEntrance(now);
    paint(clock);
  }

  function start() {
    stop();
    if (!sides.some((s, i) => s.mode === "shark" && sharks[i].length)) return;
    if (reduced.matches) {
      paint(0);
      return;
    }
    lastTime = 0;
    lastPaint = 0;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  /** 摆尾幅度缓动（只改数值，画由主循环 / 手动渲染负责）。 */
  function animateSwim(i: number, target: number, ms: number, done?: () => void) {
    const shark = sharks[i][0];
    if (!shark) {
      done?.();
      return;
    }
    const from = shark.swimScale ?? 1;
    const t0 = performance.now();
    const step = () => {
      const p = Math.min(1, (performance.now() - t0) / ms);
      shark.swimScale = from + (target - from) * easeInOut(p);
      if (sides[i].mode === "shark") renderers[i].renderSharks(sharks[i], clock);
      if (p < 1) requestAnimationFrame(step);
      else done?.();
    };
    step();
  }

  /**
   * 竖向排列：每一项 = 一块白底 + 一行说明文字，整组上下居中。
   * 面板按最大的模块数算，内容短的那几个居中放在面板里。
   */
  function qrGeometries(): QrGeo[] {
    const mats = qrModules();
    const n = Math.max(...mats.map((m) => m.length));
    const count = Math.max(1, mats.length);
    const pad = 14;
    const gap = 18;
    const capH = Math.round(Math.min(24, Math.max(16, LH * 0.024)));
    const maxItemH = (LH - pad * 2 - gap * (count - 1)) / count;
    const cell = Math.max(1, Math.floor(Math.min((LW - 24) / (n + 8), (maxItemH - capH) / (n + 8))));
    const side = cell * (n + 8);
    const totalH = count * (side + capH) + gap * (count - 1);
    const top0 = Math.round((LH - totalH) / 2);
    const left = Math.round((LW - side) / 2);
    return mats.map((_, k) => ({
      cell,
      side,
      left,
      top: top0 + k * (side + capH + gap),
      capH,
      caption: activeQrItems()[k]?.caption ?? "",
    }));
  }

  function sampleCells(i: number): Cell[] {
    const canvas = canvases[i];
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return [];
    const W = canvas.width;
    const H = canvas.height;
    if (!W || !H) return [];
    const data = ctx.getImageData(0, 0, W, H).data;
    const cw = renderers[i].cellWidth;
    const ch = renderers[i].cellHeight;
    const cells: Cell[] = [];
    for (let y = 0; y < LH; y += ch) {
      for (let x = 0; x < LW; x += cw) {
        const px0 = Math.round(x * dpr);
        const py0 = Math.round(y * dpr);
        const pw = Math.round(cw * dpr);
        const ph = Math.round(ch * dpr);
        let a = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let yy = py0; yy < Math.min(py0 + ph, H); yy += 2) {
          for (let xx = px0; xx < Math.min(px0 + pw, W); xx += 2) {
            const k = (yy * W + xx) * 4;
            const al = data[k + 3];
            if (!al) continue;
            a += al;
            r += data[k] * al;
            g += data[k + 1] * al;
            b += data[k + 2] * al;
          }
        }
        if (a < 120) continue;
        cells.push({ x, y, w: cw, h: ch, r: r / a, g: g / a, b: b / a });
      }
    }
    return cells;
  }

  function build(i: number): Built | null {
    const cells = sampleCells(i);
    if (!cells.length) return null;
    const geos = qrGeometries();
    const mats = qrModules();
    const maxN = Math.max(...mats.map((m) => m.length));

    // 按字符行分组：同一个 y 的格子放一起
    const rowMap: Cell[][] = [];
    for (const c of cells) {
      const idx = Math.floor(c.y / (renderers[i].cellHeight || SIDE_CELL));
      (rowMap[idx] ||= []).push(c);
    }
    for (const row of rowMap) if (row) row.sort((a, b) => a.x - b.x);
    const rowList = rowMap.filter(Boolean);

    const used = new Set<string>();
    const targets: Target[] = [];
    // 整条鱼按纵向切成 mats.length 段：上面那段拼上面那个码，下面那段拼下面那个
    mats.forEach((rows, g) => {
      const geo = geos[g];
      // 内容短的矩阵模块数少，在面板里居中
      const inset = (maxN - rows.length) / 2;
      for (let my = 0; my < rows.length; my++) {
        for (let mx = 0; mx < rows.length; mx++) {
          if (!rows[my][mx]) continue;
          const u = (mx + 0.5) / rows.length;
          const v = (my + 0.5) / rows.length;
          const vv = (g + v) / mats.length;
          const rIdx = Math.min(rowList.length - 1, Math.floor(vv * rowList.length));
          const row = rowList[rIdx];
          const src = row[Math.min(row.length - 1, Math.floor(u * row.length))];
          used.add(`${src.x},${src.y}`);
          targets.push({
            src,
            x: geo.left + (mx + inset + 4) * geo.cell,
            y: geo.top + (my + inset + 4) * geo.cell,
            s: geo.cell,
            delay: 0.07 + STAGGER * ((rIdx + Math.random() * 0.4) / rowList.length),
          });
        }
      }
    });

    const fade: Fade[] = cells
      .filter((c) => !used.has(`${c.x},${c.y}`))
      .map((src) => ({ src, delay: Math.random() * 0.3 }));

    const sum = cells.reduce((a, c) => [a[0] + c.r, a[1] + c.g, a[2] + c.b], [0, 0, 0]);
    const ink: [number, number, number] = [sum[0] / cells.length, sum[1] / cells.length, sum[2] / cells.length];
    const lum = 0.299 * ink[0] + 0.587 * ink[1] + 0.114 * ink[2];
    const k = lum > INK_CAP ? INK_CAP / lum : 1;

    return {
      targets,
      fade,
      geos,
      cell: geos[0]?.cell ?? SIDE_CELL,
      ink: [Math.round(ink[0] * k), Math.round(ink[1] * k), Math.round(ink[2] * k)],
    };
  }

  function titleColor(s: SideState): string {
    const b = s.built;
    if (!b) return "#333";
    const acc = accentRgb();
    const r = b.ink[0] + (acc[0] - b.ink[0]) * s.colorMix;
    const g = b.ink[1] + (acc[1] - b.ink[1]) * s.colorMix;
    const bl = b.ink[2] + (acc[2] - b.ink[2]) * s.colorMix;
    return `rgb(${r | 0}, ${g | 0}, ${bl | 0})`;
  }

  /**
   * 二维码白底的颜色。浅色主题下直接用页面底色，这样整块底和页面融在一起、
   * 不会在二维码外面显出一个白方块；暗色主题仍然用白底，否则扫不出来。
   */
  function qrPanelColor(): string {
    if (document.documentElement.classList.contains("dark")) return "#fbfdff";
    const bg = getComputedStyle(document.body).backgroundColor;
    if (!bg || bg === "transparent" || /rgba\(0, 0, 0, 0\)/.test(bg)) return "#fbfdff";
    return bg;
  }

  function drawSide(i: number) {
    const s = sides[i];
    const ctx = ctxs[i];
    const b = s.built;
    if (!ctx || !b) return;
    ctx.clearRect(0, 0, LW, LH);
    const sea = canvases[i];
    const tileColor = titleColor(s);
    const p0 = s.m;

    // 白底
    const panel = smooth(0.25, 0.55, p0);
    if (panel > 0) {
      ctx.globalAlpha = panel;
      ctx.fillStyle = qrPanelColor();
      for (const g of b.geos) ctx.fillRect(g.left, g.top, g.side, g.side);
      ctx.globalAlpha = 1;
    }

    for (const t of b.targets) {
      const p = clamp01((p0 - t.delay) / (1 - STAGGER));
      const e = easeInOut(p);
      const dx = t.x - t.src.x;
      const dy = t.y - t.src.y;
      const px = t.src.x + dx * e;
      const py = t.src.y + dy * e;
      const len = Math.hypot(dx, dy) || 1;
      const arc = Math.sin(Math.PI * e) * ARC_CELLS * b.cell;
      const ox = (-dy / len) * arc;
      const oy = (dx / len) * arc;
      const sq = smooth(0.7, 1, e);
      const pw = t.src.w + (t.s - t.src.w) * sq;
      const ph = t.src.h + (t.s - t.src.h) * sq;
      ctx.drawImage(sea, t.src.x * dpr, t.src.y * dpr, t.src.w * dpr, t.src.h * dpr, px + ox, py + oy, pw, ph);

      const tile = smooth(TILE_FROM, 0.98, e);
      if (tile > 0) {
        ctx.globalAlpha = tile;
        ctx.fillStyle = tileColor;
        ctx.fillRect(t.x, t.y, Math.max(1, t.s - 1), Math.max(1, t.s - 1));
        ctx.globalAlpha = 1;
      }
    }

    const cxq = LW / 2;
    const cyq = LH / 2;
    for (const f of b.fade) {
      const p = clamp01((p0 - f.delay) / (1 - STAGGER));
      if (p >= 1) continue;
      const e = easeInOut(p);
      const x = f.src.x + (cxq - f.src.x) * e * 0.35;
      const y = f.src.y + (cyq - f.src.y) * e * 0.35;
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(sea, f.src.x * dpr, f.src.y * dpr, f.src.w * dpr, f.src.h * dpr, x, y, f.src.w, f.src.h);
    }
    ctx.globalAlpha = 1;
  }

  function drawFinal(i: number) {
    const s = sides[i];
    const ctx = ctxs[i];
    const b = s.built;
    if (!ctx || !b) return;
    const geos = qrGeometries();
    const mats = qrModules();
    const maxN = Math.max(...mats.map((m) => m.length));
    ctx.clearRect(0, 0, LW, LH);
    ctx.fillStyle = qrPanelColor();
    for (const g of geos) ctx.fillRect(g.left, g.top, g.side, g.side);
    ctx.fillStyle = titleColor(s);
    // 成型这一帧必须是能扫的实心模块：
    // 变形时保留的 1px 格线会打断定位图案和定时图案，实测任何格子尺寸都解不出来。
    // 相邻的深色模块合成一条水平 run，并按设备像素取整，避免 DPR 非整数时出现接缝。
    const k = ctx.getTransform().a || 1;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    mats.forEach((rows, gi) => {
      const g = geos[gi];
      if (!g) return;
      const inset = (maxN - rows.length) / 2;
      const ox = g.left + (inset + 4) * g.cell;
      const oy = g.top + (inset + 4) * g.cell;
      const c = g.cell;
      for (let y = 0; y < rows.length; y++) {
        const row = rows[y];
        const y0 = Math.round((oy + y * c) * k);
        const y1 = Math.round((oy + (y + 1) * c) * k);
        for (let x = 0; x < row.length; ) {
          if (!row[x]) {
            x++;
            continue;
          }
          let run = 1;
          while (x + run < row.length && row[x + run]) run++;
          const x0 = Math.round((ox + x * c) * k);
          const x1 = Math.round((ox + (x + run) * c) * k);
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
          x += run;
        }
      }
    });
    ctx.restore();

    // 每块码下面一行说明
    ctx.save();
    ctx.font = `${Math.max(10, Math.round(b.cell * 1.25))}px system-ui, "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = titleColor(s);
    for (const g of geos) {
      ctx.fillText(g.caption, g.left + g.side / 2, g.top + g.side + g.capH / 2);
    }
    ctx.restore();
  }

  function animateColor(i: number, target: number, ms: number, done?: () => void) {
    const s = sides[i];
    const from = s.colorMix;
    const t0 = performance.now();
    cancelAnimationFrame(s.colorRaf);
    const step = () => {
      const p = Math.min(1, (performance.now() - t0) / ms);
      s.colorMix = from + (target - from) * easeInOut(p);
      if (s.m >= 1) drawFinal(i);
      else drawSide(i);
      if (p < 1) s.colorRaf = requestAnimationFrame(step);
      else {
        s.colorRaf = 0;
        done?.();
      }
    };
    step();
  }

  function tickMorph(i: number, now: number) {
    const s = sides[i];
    if (!s.last) s.last = now;
    const dt = Math.min(0.05, (now - s.last) / 1000);
    s.last = now;
    if (s.dir !== 0) {
      s.m = clamp01(s.m + (s.dir * dt) / MORPH_SEC);
      if (s.dir > 0 && s.m >= 1) {
        s.dir = 0;
        qrCanvases[i].classList.add("is-solid");
        animateColor(i, 1, COLOR_MS);
      } else if (s.dir < 0 && s.m <= 0) {
        s.dir = 0;
        finishReturn(i);
      } else {
        drawSide(i);
      }
    }
    if (s.dir === 0 && s.colorRaf === 0) {
      s.raf = 0;
      return;
    }
    s.raf = requestAnimationFrame((t) => tickMorph(i, t));
  }

  function startMorph(i: number) {
    cancelAnimationFrame(sides[i].raf);
    sides[i].last = 0;
    sides[i].raf = requestAnimationFrame((t) => tickMorph(i, t));
  }

  function finishReturn(i: number) {
    const s = sides[i];
    const sharkCanvas = canvases[i];
    s.mode = "shark";
    s.built = null;
    s.colorMix = 0;
    s.m = 0;
    qrCanvases[i].classList.remove("is-on");
    qrCanvases[i].classList.remove("is-solid");
    qrCanvases[i].style.display = "none";
    ctxs[i]?.clearRect(0, 0, LW, LH);
    sharkCanvas.style.display = "block";
    renderers[i].renderSharks(sharks[i], clock);
    updateAria(i);
    start();
    animateSwim(i, 1, STRAIGHTEN_MS);
  }

  function beginMorph(i: number) {
    const s = sides[i];
    if (s.mode === "qr" || s.busy) return;
    finishEntrance();
    s.busy = true;
    animateSwim(i, 0, STRAIGHTEN_MS, () => {
      window.setTimeout(() => {
        if (s.mode === "qr") {
          s.busy = false;
          return;
        }
        renderers[i].renderSharks(sharks[i], clock);
        const built = build(i);
        if (!built) {
          s.busy = false;
          animateSwim(i, 1, STRAIGHTEN_MS);
          return;
        }
        s.built = built;
        s.mode = "qr";
        s.m = 0;
        s.colorMix = 0;
        drawSide(i);
        qrCanvases[i].style.display = "block";
        qrCanvases[i].classList.add("is-on");
        canvases[i].style.display = "none";
        updateAria(i);
        s.busy = false;
        s.dir = 1;
        startMorph(i);
      }, HOLD_MS);
    });
  }

  function backToShark(i: number) {
    const s = sides[i];
    if (s.busy || s.dir !== 0 || s.m < 1) return;
    qrCanvases[i].classList.remove("is-solid");
    animateColor(i, 0, BACK_COLOR_MS, () => {
      s.dir = -1;
      startMorph(i);
    });
  }

  function toggleQr(i: number) {
    const s = sides[i];
    if (s.busy || s.colorRaf) return;
    if (s.mode === "qr") {
      if (s.dir !== 0) s.dir = s.dir === 1 ? -1 : 1;
      else backToShark(i);
      return;
    }
    beginMorph(i);
  }

  /** 左侧彩蛋：点一下换一种鲨鱼，游出去再游回来。 */
  function cycleEgg(i: number) {
    if (i !== 0 || eggBusy) return;
    const e = entrance[i];
    if (!sharks[i][0] || e.exit || e.offset > 0) return;
    const next = () => {
      const at = EGG_KINDS.indexOf(kinds[i]);
      kinds[i] = EGG_KINDS[(at + 1) % EGG_KINDS.length];
      buildShark(i);
    };
    if (reduced.matches) {
      next();
      // 减少动态效果时没有动画循环，换完必须当场重绘一次，否则画面停在上一条鲨鱼。
      paint(clock);
      return;
    }
    eggBusy = true;
    e.done = false;
    e.exit = true;
    e.offset = 0;
    e.last = performance.now();
  }

  function updateAria(i: number) {
    if (i === 0) {
      canvases[0].setAttribute("role", "button");
      canvases[0].setAttribute("tabindex", "0");
      canvases[0].setAttribute("aria-label", "换一种鲨鱼");
      canvases[0].setAttribute("aria-pressed", "false");
      return;
    }
    const on = sides[i].mode === "qr";
    const label = on ? "隐藏二维码" : "显示二维码";
    for (const canvas of [canvases[i], qrCanvases[i]]) {
      canvas.setAttribute("role", "button");
      canvas.setAttribute("tabindex", "0");
      canvas.setAttribute("aria-label", label);
      canvas.setAttribute("aria-pressed", String(on));
    }
  }

  const bindSide = (canvas: HTMLCanvasElement, i: number) => {
    canvas.removeAttribute("aria-hidden");
    updateAria(i);
    const act = () => (i === 0 ? cycleEgg(i) : toggleQr(i));
    canvas.addEventListener("click", act);
    canvas.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      act();
    });
  };
  bindSide(canvases[0], 0);
  bindSide(canvases[1], 1);
  bindSide(qrCanvases[1], 1);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else start();
  });
  window.addEventListener("resize", () => {
    layout();
    start();
  });

  layout();
  if (!entranceStarted) {
    entranceStarted = true;
    const t0 = performance.now();
    for (const e of entrance) e.t0 = t0;
  }
  start();

  function syncInk() {
    const rgb = INK_MIX > 0 ? accentRgb() : null;
    for (const r of renderers) r.setInkTint(rgb, INK_MIX);
  }
  syncInk();

  return {
    setLight(light: boolean) {
      for (const r of renderers) r.setLight(light);
      paint(clock);
    },
    syncInk() {
      syncInk();
      paint(clock);
    },
    destroy() {
      stop();
      for (const s of sides) {
        cancelAnimationFrame(s.raf);
        cancelAnimationFrame(s.colorRaf);
      }
    },
  };
}
