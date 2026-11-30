// 鱼名样式对比：同一张鱼、三种名字处理
import { AsciiRenderer } from "../../src/renderer";
import { SHARK_NODES, type Shark } from "../../src/world";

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
  " ": ["...", "...", "...", "...", "...", "...", "..."],
};

function drawWord(word: string, unit: number, ink: string, bold = false): HTMLCanvasElement {
  const cols = [...word].reduce((n, ch, i) => n + (GLYPHS[ch]?.[0].length ?? 5) + (i ? 1 : 0), 0);
  const canvas = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.className = "art";
  canvas.style.width = `${cols * unit}px`;
  canvas.style.height = `${7 * unit}px`;
  canvas.width = cols * unit * dpr;
  canvas.height = 7 * unit * dpr;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = ink;
  let x = 0;
  const dot = bold ? unit * 0.96 : unit * 0.86;
  for (const ch of word) {
    const g = GLYPHS[ch] ?? GLYPHS[" "];
    for (let r = 0; r < g.length; r++)
      for (let c = 0; c < g[r].length; c++)
        if (g[r][c] === "#") ctx.fillRect(x + c * unit, r * unit, dot, dot);
    x += (g[0].length + 1) * unit;
  }
  return canvas;
}

function fish(): HTMLCanvasElement {
  const W = 340, H = 150;
  const canvas = document.createElement("canvas");
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const r = new AsciiRenderer(canvas, { alpha: true });
  r.resize(W, H, Math.min(2, window.devicePixelRatio || 1), 5);
  const nodes = new Float32Array(SHARK_NODES * 2);
  const len = 200, x0 = W / 2 - len / 2;
  for (let k = 0; k < SHARK_NODES; k++) {
    nodes[k * 2] = x0 + (k / (SHARK_NODES - 1)) * len;
    nodes[k * 2 + 1] = H / 2;
  }
  const shark: Shark = {
    id: 1, kind: "classic", length: len, nodes, heading: 0, speed: 60, phase: 0.2,
    still: true, turn: 0, hunger: 0, wander: 0, orbitDir: 1, orbitRadius: 0,
    target: null, retargetAt: Number.POSITIVE_INFINITY, depth: 1, stage: 3,
    stageSpeed: 1, exitRolled: false,
  };
  r.renderSharks([shark], 0);
  return canvas;
}

const row = document.getElementById("row")!;

function tile(tag: string, ...nodes: (HTMLElement | HTMLCanvasElement)[]) {
  const t = document.createElement("div");
  t.className = "tile";
  for (const n of nodes) t.append(n);
  const g = document.createElement("div");
  g.className = "tag";
  g.textContent = tag;
  t.append(g, fish());
  row.append(t);
  return t;
}

// A：现在的点阵小号
tile("A · 点阵 4px", drawWord("GREAT WHITE", 4, "rgba(29,28,26,0.62)"));
// B：点阵加大加粗
tile("B · 点阵 5px 加粗", drawWord("GREAT WHITE", 5, "rgba(29,28,26,0.8)", true));
// C：衬线大字 + 小号字母间距
const serif = document.createElement("div");
serif.className = "serif";
serif.textContent = "大白鲨";
const latin = document.createElement("div");
latin.className = "latin-small";
latin.textContent = "GREAT WHITE";
const rule = document.createElement("div");
rule.className = "rule";
tile("C · 衬线大字", serif, latin, rule);
