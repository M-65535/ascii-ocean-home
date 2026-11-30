// 鱼群一览：11 种鱼的成体，四列排布，用真实渲染器画成参考图。
import { AsciiRenderer } from "../../src/renderer";
import { SHARK_NODES, type Shark, type SharkKind } from "../../src/world";

const KINDS: SharkKind[] = [
  "classic", "hammerhead", "tiger", "zebra", "mako", "thresher", "nurse", "whaleshark",
  "manta", "stingray", "sawshark",
];
// 中文名统一用学名（正式名），括号里是常见叫法
const LABELS = [
  "噬人鲨", "双髻鲨", "鼬鲨", "豹纹鲨", "尖吻鲭鲨", "狐形长尾鲨", "铰口鲨", "鲸鲨",
  "蝠鲼", "魟鱼", "锯鲨",
];

/** 与 src/world.ts 的 KIND_DRAW 一致：成体各物种的实际体长倍数。 */
const KIND_DRAW: Partial<Record<SharkKind, number>> = {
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
};


/** 英文名，用 5×7 点阵画成艺术字（与整页的字符点阵同一套风格）。 */
const LATIN = [
  "GREAT WHITE", "HAMMERHEAD", "TIGER", "ZEBRA", "MAKO", "THRESHER", "NURSE",
  "WHALE SHARK", "MANTA", "STINGRAY", "SAWSHARK",
];
const GLYPHS: Record<string, string[]> = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "?": [".###.", "#...#", "....#", "..#..", "..#..", ".....", "..#.."],
  " ": ["...", "...", "...", "...", "...", "...", "..."],
};

function drawWord(ctx: CanvasRenderingContext2D, word: string, cx: number, top: number, unit: number, ink: string) {
  const cols = [...word].reduce((n, ch, i) => n + (GLYPHS[ch]?.[0].length ?? 5) + (i ? 1 : 0), 0);
  let x = cx - (cols * unit) / 2;
  ctx.fillStyle = ink;
  for (const ch of word) {
    const g = GLYPHS[ch] ?? GLYPHS[" "];
    for (let r = 0; r < g.length; r++) {
      for (let c = 0; c < g[r].length; c++) {
        if (g[r][c] === "#") ctx.fillRect(x + c * unit, top + r * unit, unit * 0.86, unit * 0.86);
      }
    }
    x += (g[0].length + 1) * unit;
  }
}

const UNIT = 250; // 1.0 体长对应的像素
const squash = (f: number) => Math.sqrt(f);
const CELL_W = 420;
const CELL_H = 340;
const GLYPH = 5;

function makeShark(kind: SharkKind, length: number, cx: number, cy: number): Shark {
  const nodes = new Float32Array(SHARK_NODES * 2);
  const x0 = cx - length / 2;
  for (let k = 0; k < SHARK_NODES; k++) {
    const s = k / (SHARK_NODES - 1);
    nodes[k * 2] = x0 + s * length;
    nodes[k * 2 + 1] = cy;
  }
  return {
    id: 1,
    kind,
    length,
    nodes,
    heading: 0,
    speed: 60,
    phase: 0.2,
    still: true,
    turn: 0,
    hunger: 0,
    wander: 0,
    orbitDir: 1,
    orbitRadius: 0,
    target: null,
    retargetAt: Number.POSITIVE_INFINITY,
    depth: 1,
    stage: 3,
    stageSpeed: 1,
    exitRolled: false,
  };
}

function drawAdult(kind: SharkKind): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.style.width = `${CELL_W}px`;
  canvas.style.height = `${CELL_H}px`;
  const renderer = new AsciiRenderer(canvas, { alpha: true });
  renderer.resize(CELL_W, CELL_H, Math.min(2, window.devicePixelRatio || 1), GLYPH);
  const length = UNIT * squash(KIND_DRAW[kind] ?? 1);
  // 魔鬼鱼、鳐鱼是俯视盘面，纵向占位比鲨鱼大：往下让一点，别顶到格子上沿
  const cy = CELL_H / 2 + (kind === "manta" || kind === "stingray" ? 10 : 0);
  renderer.renderSharks([makeShark(kind, length, CELL_W / 2, cy)], 0);
  return canvas;
}

const grid = document.getElementById("grid")!;
function makeLabel(latinText: string, cnText: string): HTMLElement {
  const label = document.createElement("div");
  label.className = "label";
  const cn = document.createElement("div");
  cn.className = "name-cn";
  cn.textContent = cnText;
  const en = document.createElement("div");
  en.className = "name-en";
  en.textContent = latinText;
  const rule = document.createElement("div");
  rule.className = "rule";
  label.append(cn, en, rule);
  return label;
}

KINDS.forEach((kind, i) => {
  const tile = document.createElement("div");
  tile.className = "tile";
  tile.append(makeLabel(LATIN[i], LABELS[i]), drawAdult(kind));
  grid.append(tile);
});

// 最后一格：留个悬念（画布留空，标签写「??? / 即将上线」）
function drawMystery(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.style.width = `${CELL_W}px`;
  canvas.style.height = `${CELL_H}px`;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(CELL_W * dpr);
  canvas.height = Math.round(CELL_H * dpr);
  return canvas;
}

const mystery = document.createElement("div");
mystery.className = "tile";
mystery.append(makeLabel("???", "？？？"), drawMystery());
grid.append(mystery);

