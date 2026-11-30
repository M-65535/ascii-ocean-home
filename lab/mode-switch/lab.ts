// 明暗开关候选靶场：原版是真实组件；其余三个是不同设计方向，同尺寸 36×36 便于对比。
import { initModeSwitch } from "../../extension/mode-switch";

/* ---------- 原版 ---------- */
function mountOriginal(host: HTMLElement, dark: boolean) {
  host.classList.add("mode-switch");
  host.innerHTML = `
    <button class="mode-switch-btn" type="button" role="switch" aria-label="浅色模式" aria-checked="true">
      <canvas class="mode-switch-canvas" width="72" height="72" aria-hidden="true"></canvas>
    </button>
    <span class="mode-switch-sr" aria-live="polite"></span>`;
  return initModeSwitch(host, { dark, enabled: true, onChange: () => {} });
}
mountOriginal(document.getElementById("orig")!, false);
mountOriginal(document.getElementById("orig2")!, false);

/* ---------- 通用 ---------- */
const W = 36;
const H = 36;
const R = 11;

const mix = (a: string, b: string, k: number) => {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - k) + ((pb >> 16) & 255) * k);
  const g = Math.round(((pa >> 8) & 255) * (1 - k) + ((pb >> 8) & 255) * k);
  const bl = Math.round((pa & 255) * (1 - k) + (pb & 255) * k);
  return `rgb(${r} ${g} ${bl})`;
};

function face(ctx: CanvasRenderingContext2D, t: number) {
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, W - 1, H - 1, R);
  ctx.fillStyle = mix("#12161c", "#f8fbff", t);
  ctx.fill();
  ctx.strokeStyle = t < 0.5 ? "rgba(255,255,255,0.10)" : "rgba(40,70,120,0.14)";
  ctx.lineWidth = 1;
  ctx.stroke();
}

type Draw = (ctx: CanvasRenderingContext2D, t: number) => void;

function makeInteractive(canvas: HTMLCanvasElement, draw: Draw) {
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  let t = 1; // 和页面一样从浅色开始
  let target = 1;
  let dragging = false;
  let startX = 0;
  let startT = 0;
  let moved = 0;
  let raf = 0;
  const paint = () => draw(ctx, t);
  const animate = () => {
    cancelAnimationFrame(raf);
    const step = () => {
      t += (target - t) * 0.22;
      if (Math.abs(target - t) < 0.002) { t = target; paint(); return; }
      paint();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  const host = canvas.parentElement!;
  host.addEventListener("pointerdown", (e) => {
    dragging = true; moved = 0; startX = e.clientX; startT = t;
  });
  host.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    moved = Math.max(moved, Math.abs(dx));
    t = Math.min(1, Math.max(0, startT + dx / 48));
    target = t;
    paint();
  });
  host.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    target = moved < 4 ? (t > 0.5 ? 0 : 1) : t >= 0.5 ? 1 : 0;
    animate();
  });
  paint();
}

/* ---------- 候选 1：汉字像素「日 / 月」 ---------- */
const GLYPH_MOON = ["11110", "10001", "11111", "10001", "11110"];
const GLYPH_SUN = ["11111", "10001", "11111", "10001", "11111"];

function drawBitmap(
  ctx: CanvasRenderingContext2D, rows: string[], ox: number, oy: number,
  cell: number, color: string, alpha: number,
) {
  if (alpha <= 0.01) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      if (rows[y][x] !== "1") continue;
      ctx.beginPath();
      ctx.roundRect(ox + x * cell, oy + y * cell, cell - 0.6, cell - 0.6, 0.8);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

const drawGlyph: Draw = (ctx, t) => {
  ctx.clearRect(0, 0, W, H);
  face(ctx, t);
  const cell = 4.4;
  const size = 5 * cell;
  const ox = (W - size) / 2;
  const oy = (H - size) / 2;
  drawBitmap(ctx, GLYPH_MOON, ox, oy, cell, "#dbe6ff", Math.max(0, 1 - t * 1.5));
  drawBitmap(ctx, GLYPH_SUN, ox, oy, cell, "#c8952f", Math.max(0, t * 1.5 - 0.5));
};

/* ---------- 候选 2：9×9 像素日 / 月（重做算法） ---------- */
const inMoon9 = (x: number, y: number) => {
  const dx = x - 4.2, dy = y - 4.2;
  const disk = dx * dx + dy * dy < 3.2 * 3.2;
  const bx = x - 5.4, by = y - 3.4;
  return disk && !(bx * bx + by * by < 2.6 * 2.6);
};
const inSun9 = (x: number, y: number) => {
  const dx = x - 4.2, dy = y - 4.2;
  if (dx * dx + dy * dy < 2.4 * 2.4) return true;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax < 0.7 && ay > 3 && ay < 4.2) return true;
  if (ay < 0.7 && ax > 3 && ax < 4.2) return true;
  return false;
};

const drawPixelSunMoon: Draw = (ctx, t) => {
  ctx.clearRect(0, 0, W, H);
  face(ctx, t);
  const n = 9;
  const cell = 2.8;
  const ox = (W - n * cell) / 2;
  const oy = (H - n * cell) / 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const px = x + 0.5, py = y + 0.5;
      if (inMoon9(px, py)) {
        ctx.globalAlpha = Math.max(0, 1 - t * 1.4);
        ctx.fillStyle = "#dbe6ff";
        ctx.beginPath();
        ctx.roundRect(ox + x * cell, oy + y * cell, cell - 0.5, cell - 0.5, 0.6);
        ctx.fill();
      }
      if (inSun9(px, py)) {
        ctx.globalAlpha = Math.max(0, t * 1.4 - 0.4);
        ctx.fillStyle = "#c8952f";
        ctx.beginPath();
        ctx.roundRect(ox + x * cell, oy + y * cell, cell - 0.5, cell - 0.5, 0.6);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
};

/* ---------- 候选 3：像素海平线 ---------- */
const STARS = [
  [6, 6], [12, 9], [20, 5], [27, 10], [9, 13], [24, 15], [15, 4],
];

const drawHorizon: Draw = (ctx, t) => {
  ctx.clearRect(0, 0, W, H);
  face(ctx, t);
  const lineY = 24;
  ctx.fillStyle = mix("#7f8ea6", "#8aa4c8", t);
  for (let x = 6; x < W - 6; x += 3) {
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x, lineY, 2, 1.2);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#dbe6ff";
  for (const [sx, sy] of STARS) {
    ctx.globalAlpha = Math.max(0, 1 - t * 1.6) * 0.9;
    ctx.fillRect(sx, sy, 1.2, 1.2);
  }
  ctx.globalAlpha = 1;
  const cy = lineY + 7 - 15 * t;
  ctx.fillStyle = mix("#dbe6ff", "#e6a83a", t);
  ctx.beginPath();
  ctx.arc(W / 2, cy, 4.4, 0, Math.PI * 2);
  ctx.fill();
  if (t > 0.4) {
    const g = ctx.createRadialGradient(W / 2, cy, 2, W / 2, cy, 12);
    g.addColorStop(0, `rgba(230,168,58,${0.35 * t})`);
    g.addColorStop(1, "rgba(230,168,58,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
};

makeInteractive(document.getElementById("v2") as HTMLCanvasElement, drawGlyph);
makeInteractive(document.getElementById("v3") as HTMLCanvasElement, drawPixelSunMoon);
makeInteractive(document.getElementById("v4") as HTMLCanvasElement, drawHorizon);

document.getElementById("page-theme")?.addEventListener("click", () => {
  document.documentElement.classList.toggle("dark");
});
