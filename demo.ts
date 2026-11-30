import {
  OceanEngine,
  CHART,
  CHART_ROW_KINDS,
  CHART_SIZES,
  CHART_LABELS,
  CHART_W,
  CHART_H,
  CHART_MARGIN,
  CHART_GAP,
  CHART_BASE,
  type SharkKind,
  type SharkSpec,
} from "./src";

// ?sharks=thresher,hammerhead,mako,nurse — first is biggest, the rest step down. No param: four classics.
// ?sizes=1,0.8,... — explicit relative sizes, one per shark.
const params = new URLSearchParams(location.search);
const kinds = params.get("sharks")?.split(",").filter(Boolean) as SharkKind[] | undefined;
const sizes = params.get("sizes")?.split(",").map(Number);
const sharks: SharkSpec[] | undefined = kinds?.map((kind, i) => ({
  kind,
  size: sizes?.[i] ?? 1 - i * 0.1,
}));

const canvas = document.querySelector("canvas")!;

// ?zoom=1.3 — enlarge the canvas past the viewport and centre the crop.
const zoom = Number(params.get("zoom")) || 1;
if (zoom !== 1) {
  canvas.style.position = "absolute";
  canvas.style.width = `${innerWidth * zoom}px`;
  canvas.style.height = `${innerHeight * zoom}px`;
  canvas.style.left = `${-(innerWidth * (zoom - 1)) / 2}px`;
  canvas.style.top = `${-(innerHeight * (zoom - 1)) / 2}px`;
  document.body.style.overflow = "hidden";
}

if (CHART) {
  // Fixed-size sheet: the canvas no longer follows the window, so the layout is stable.
  canvas.style.position = "absolute";
  canvas.style.left = "0";
  canvas.style.top = "0";
  canvas.style.width = `${CHART_W}px`;
  canvas.style.height = `${CHART_H}px`;
  document.body.style.overflow = "hidden";
  document.body.style.background = "#f2efe9";

  // Reference sheet: row = species, column = relative size.
  const NAMES: Record<string, string> = {
    classic: "大白鲨",
    hammerhead: "锤头鲨",
    tiger: "虎鲨",
    zebra: "斑马鲨",
    mako: "灰鲭鲨",
    thresher: "长尾鲨",
    nurse: "护士鲨",
    whaleshark: "鲸鲨",
    manta: "魔鬼鱼",
    stingray: "鳐鱼",
    sawshark: "锯鲨",
  };
  const layer = document.createElement("div");
  // Absolute to the sheet, not the viewport, so labels stay aligned at any window size.
  layer.style.cssText =
    `position:absolute;left:0;top:0;width:${CHART_W}px;height:${CHART_H}px;pointer-events:none;font:24px "Microsoft YaHei",system-ui,sans-serif;color:#6f6a63`;
  const rows = CHART_ROW_KINDS.length;
  CHART_ROW_KINDS.forEach((kind, i) => {
    const el = document.createElement("div");
    el.textContent = `${NAMES[kind] ?? kind}`;
    el.style.cssText = `position:absolute;left:24px;top:${((i + 0.5) * 100) / rows}%;transform:translateY(-50%)`;
    layer.appendChild(el);
  });
  let x = CHART_MARGIN;
  CHART_LABELS.forEach((label, j) => {
    const colW = CHART_BASE * CHART_SIZES[j] + CHART_GAP;
    const el = document.createElement("div");
    el.textContent = label;
    el.style.cssText = `position:absolute;top:62px;left:${x}px;width:${colW}px;text-align:center`;
    layer.appendChild(el);
    x += colW;
  });
  const title = document.createElement("div");
  title.textContent = "鲨鱼参考图 · 每行一个物种，每列一个相对体型";
  title.style.cssText = "position:absolute;left:24px;top:16px;font-size:20px;color:#a0988c";
  layer.appendChild(title);
  document.body.appendChild(layer);
}

new OceanEngine(canvas, sharks);
