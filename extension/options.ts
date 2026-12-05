import {
  BUILTIN_HINTS,
  BUILTIN_QUICK_HINTS,
  CUSTOM_PREFIX,
  type ChineseFontId,
  type CustomEngine,
  DEFAULT_SETTINGS,
  ENGINE_LABELS,
  FRAME_RATES,
  HISTORY_KEY,
  LEVELS,
  SPECIES_LABELS,
  STAGE_LABELS,
  SWITCH_ANIMS,
  SWITCH_ANIM_LABELS,
  TEXT_FX,
  TEXT_FX_LABELS,
  type FontPairId,
  type LangId,
  type SwitchAnim,
  type SwitchAnimId,
  type TextFx,
  type TextFxId,
  fontStacks,
  loadSettings,
  nearestStop,
  orderedEngineIds,
  saveSettings,
  SETTINGS_KEY,
  type SharkSettings,
} from "./settings";
import { mountSideSharks, type SideSharks } from "./side-sharks";
import { translateOptionsElement, translateOptionsPage } from "./options-i18n";
import { AsciiRenderer } from "../src/renderer";
import { CHART_KINDS, SHARK_NODES, type Shark, type SharkKind } from "../src/world";

/** How many <option> rows are the presets; everything after them is custom. */
const PRESET_COUNT = Object.keys(ENGINE_LABELS).length;

type ChromeLike = {
  runtime?: { getURL(path: string): string };
  tabs?: { create(details: { url: string }): void };
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("settings");
const status = $<HTMLSpanElement>("status");

const theme = $<HTMLSelectElement>("theme");
const palette = $<HTMLSelectElement>("palette");
const customColor = $<HTMLInputElement>("custom-color");
const fontPair = $<HTMLSelectElement>("font-pair");
const fontChinese = $<HTMLSelectElement>("font-chinese");
const langHome = $<HTMLSelectElement>("lang-home");
const langSwitch = document.querySelector<HTMLElement>(".lang-switch");
const showSeed = $<HTMLInputElement>("show-seed");
const seedFixedInput = $<HTMLInputElement>("seed-fixed");
const seedSavedEl = document.getElementById("seed-saved");
const seedNewInput = document.getElementById("seed-new") as HTMLInputElement | null;
const engine = $<HTMLSelectElement>("engine");
const cell = $<HTMLInputElement>("cell");
const grid = $<HTMLInputElement>("grid");
const weatherCity = $<HTMLInputElement>("weather-city");
const weatherLang = $<HTMLSelectElement>("weather-lang");
const showWeather = $<HTMLInputElement>("show-weather");
const showThemeToggle = $<HTMLInputElement>("show-theme-toggle");
const iconTint = $<HTMLSelectElement>("icon-tint");
const showAiSearch = $<HTMLInputElement>("show-ai-search");
const imageSogou = $<HTMLInputElement>("image-sogou");
const imageYandex = $<HTMLInputElement>("image-yandex");
const glassAlpha = $<HTMLInputElement>("glass-alpha");
const lensGain = $<HTMLInputElement>("lens-gain");
const historyLimit = $<HTMLInputElement>("history-limit");
const frameGlow = $<HTMLInputElement>("frame-glow");
const fps = $<HTMLInputElement>("fps");
const speed = $<HTMLInputElement>("speed");
const avoid = $<HTMLSelectElement>("avoid");
const alpha = $<HTMLInputElement>("alpha");
const volume = $<HTMLInputElement>("volume");
const shark = $<HTMLInputElement>("shark");
const leave = $<HTMLInputElement>("leave");
const same = $<HTMLInputElement>("same");

const stagesBox = $<HTMLDivElement>("stages");
const speciesBox = $<HTMLDivElement>("species");

const THUMB_W = 132;
const THUMB_H = 58;

/** 物种行的小预览：成年体的一条横游姿态。length 只在首帧量一次，之后复用。 */
const speciesThumbs: {
  canvas: HTMLCanvasElement;
  thumb: HTMLElement;
  kind: SharkKind;
  vertical: boolean;
  renderer?: AsciiRenderer;
  length?: number;
  bound?: boolean;
}[] = [];

function thumbShark(
  kind: SharkKind,
  length: number,
  vertical = false,
  phase = 0.6,
  offsetX = 0,
): Shark {
  const nodes = new Float32Array(SHARK_NODES * 2);
  const heading = vertical ? -Math.PI / 2 : 0;
  for (let k = 0; k < SHARK_NODES; k++) {
    const s = k / (SHARK_NODES - 1);
    if (vertical) {
      // 头朝上：水母/鱿鱼按竖姿画，横放会只剩一坨侧影
      nodes[k * 2] = THUMB_W / 2;
      nodes[k * 2 + 1] = THUMB_H / 2 - length / 2 + s * length;
    } else {
      nodes[k * 2] = THUMB_W / 2 + offsetX + length / 2 - s * length;
      nodes[k * 2 + 1] = THUMB_H / 2;
    }
  }
  return {
    id: 1,
    kind,
    length,
    nodes,
    heading,
    speed: 60,
    phase,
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
  };
}

/** 当前画面里已绘制像素的包围盒；空画布返回 null。 */
function thumbBounds(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, maxX = -1, minY = height, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] <= 10) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { minX, maxX, minY, maxY };
}

/** 画面是否贴着画布边缘（贴边说明被裁了）。 */
function thumbFits(canvas: HTMLCanvasElement): boolean {
  const box = thumbBounds(canvas);
  if (!box) return true;
  return (
    box.minX > 1 &&
    box.minY > 1 &&
    box.maxX < canvas.width - 2 &&
    box.maxY < canvas.height - 2
  );
}

/**
 * 蝠鲼的翼展约是体长的 0.9 倍、鳐鱼也偏高，按满宽画会顶到磁贴上下边。
 * 被裁时包围盒本身也被画布截断，算不出真实比例，所以按固定比例逐步收体长，
 * 直到不再贴边。
 */
function fittedThumbLength(
  renderer: AsciiRenderer,
  canvas: HTMLCanvasElement,
  kind: SharkKind,
  vertical: boolean,
  baseLength: number,
) {
  let length = baseLength;
  for (let round = 0; round < 10; round++) {
    renderer.renderSharks([thumbShark(kind, length, vertical)], 0.6);
    if (thumbFits(canvas)) break;
    length = Math.max(22, Math.round(length * 0.86));
  }
  return length;
}

const THUMB_BEAT = 3.6;
/** 悬停时的直线游动速度（CSS px/s）。 */
const THUMB_SWIM = 64;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let thumbRaf = 0;
let thumbActive: (typeof speciesThumbs)[number] | null = null;

function paintThumb(item: (typeof speciesThumbs)[number], phase = 0.6, offsetX = 0) {
  if (!item.renderer || item.length === undefined) return;
  item.renderer.renderSharks(
    [thumbShark(item.kind, item.length, item.vertical, phase, offsetX)],
    phase,
  );
}

function stopThumbSwim() {
  if (thumbRaf) cancelAnimationFrame(thumbRaf);
  thumbRaf = 0;
  const item = thumbActive;
  thumbActive = null;
  if (item) paintThumb(item);
}

/** 悬停：从左边游进来、穿出右边再循环（原地摆尾 + 直线平移）。 */
function startThumbSwim(item: (typeof speciesThumbs)[number]) {
  if (reducedMotion.matches || !item.renderer || item.length === undefined) return;
  stopThumbSwim();
  thumbActive = item;
  const started = performance.now();
  let last = started;
  const frame = (now: number) => {
    if (thumbActive !== item) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = (now - started) / 1000;
    const span = THUMB_W + item.length!;
    const travel = (t * THUMB_SWIM) % span;
    const offsetX = -THUMB_W / 2 - item.length! / 2 + travel;
    const phase = 0.6 + t * THUMB_BEAT;
    paintThumb(item, phase, offsetX);
    thumbRaf = requestAnimationFrame(frame);
  };
  thumbRaf = requestAnimationFrame(frame);
}

/** 用新标签页同一套光栅器画静态缩略图；换明暗时重画。 */
function renderSpeciesThumbs() {
  if (speciesThumbs.length === 0) return;
  stopThumbSwim();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const dark = document.documentElement.classList.contains("dark");
  for (const item of speciesThumbs) {
    if (!item.renderer) {
      const renderer = new AsciiRenderer(item.canvas, { alpha: true });
      renderer.resize(THUMB_W, THUMB_H, dpr, 3);
      item.renderer = renderer;
    }
    item.renderer.setLight(!dark);
    if (item.length === undefined) {
      item.length = fittedThumbLength(
        item.renderer,
        item.canvas,
        item.kind,
        item.vertical,
        item.vertical ? THUMB_H - 10 : THUMB_W - 14,
      );
    } else {
      paintThumb(item);
    }
    if (!item.bound) {
      item.bound = true;
      item.thumb.addEventListener("pointerenter", () => startThumbSwim(item));
      item.thumb.addEventListener("pointerleave", () => {
        if (thumbActive === item) stopThumbSwim();
      });
    }
  }
}

function weightRow(group: "stages" | "species", label: string, index: number) {
  const row = document.createElement("label");
  row.className = group === "species" ? "weight with-thumb" : "weight";
  const name = document.createElement("span");
  name.textContent = label;
  const input = document.createElement("input");
  input.type = "number";
  input.min = "0";
  input.max = group === "stages" ? "5" : "10";
  input.step = "0.1";
  input.dataset.group = group;
  input.dataset.index = String(index);
  if (group === "species") {
    const thumb = document.createElement("span");
    thumb.className = "weight-thumb";
    const canvas = document.createElement("canvas");
    thumb.append(canvas);
    row.append(name, thumb, input);
    const kind = CHART_KINDS[index] ?? "classic";
    speciesThumbs.push({
      canvas,
      thumb,
      kind,
      vertical: kind === "squid" || kind === "jelly",
    });
  } else {
    row.append(name, input);
  }
  return row;
}

STAGE_LABELS.forEach((label, i) => stagesBox.append(weightRow("stages", label, i)));

/** 暂不上场的物种：列表里不展示，但权重值保留，恢复时不用重配。 */
const PENDING_KINDS = new Set<SharkKind>(["squid", "jelly"]);

SPECIES_LABELS.forEach((label, i) => {
  const kind = CHART_KINDS[i] ?? "classic";
  if (PENDING_KINDS.has(kind)) {
    const hidden = document.createElement("input");
    hidden.type = "hidden";
    hidden.dataset.group = "species";
    hidden.dataset.index = String(i);
    speciesBox.append(hidden);
    return;
  }
  speciesBox.append(weightRow("species", label, i));
});
renderSpeciesThumbs();

/**
 * Repaint hooks for the custom pickers, so `populate` can refresh their labels.
 * Keyed by the <select>: rebuilding the picker replaces its hook instead of
 * appending another one, and the resize listener is registered exactly once.
 */
const pickPaints = new Map<HTMLSelectElement, () => void>();
window.addEventListener("resize", () => {
  for (const paint of pickPaints.values()) paint();
});

/**
 * 折成档位的参数：控件里的值是「档位序号」，这里存真实值。
 * 滑轨和高级输入共同维护它，readForm 只认它。
 */
const levelValues: Record<string, number> = {};
const railInputs = new Map<string, HTMLInputElement>();
const advInputs = new Map<string, HTMLInputElement>();
const fmtLevel = (key: string, digits = 2) => () => levelValues[key].toFixed(digits);

const weightInputs = (group: "stages" | "species") =>
  [...document.querySelectorAll<HTMLInputElement>(`input[data-group="${group}"]`)];

const outputs: [HTMLInputElement, HTMLOutputElement, (v: number) => string][] = [
  [cell, $<HTMLOutputElement>("cell-out"), (v) => `${Math.round(v)} px`],
  [fps, $<HTMLOutputElement>("fps-out"), () => `${Math.round(levelValues.fps)} fps`],
  [glassAlpha, $<HTMLOutputElement>("glass-alpha-out"), fmtLevel("glassAlpha")],
  [lensGain, $<HTMLOutputElement>("lens-gain-out"), () => `${Math.round(levelValues.lensGain * 100)}%`],
  [historyLimit, $<HTMLOutputElement>("history-limit-out"), (v) => pick(`${Math.round(v)} 条`, `${Math.round(v)} entries`)],
  [speed, $<HTMLOutputElement>("speed-out"), () => `${levelValues.speed.toFixed(2)}×`],
  [alpha, $<HTMLOutputElement>("alpha-out"), fmtLevel("alpha")],
  [volume, $<HTMLOutputElement>("volume-out"), (v) => `${Math.round(v)}`],
  [shark, $<HTMLOutputElement>("shark-out"), fmtLevel("shark")],
  [leave, $<HTMLOutputElement>("leave-out"), fmtLevel("leave")],
  [same, $<HTMLOutputElement>("same-out"), (v) => `${Math.round(v)}`],
];

function paintOutputs() {
  for (const [input, output, fmt] of outputs) output.value = fmt(Number(input.value));
  paintQuality();
}

/** 当前格子宽度 + 帧率刚好等于某一档时，把那个预设按钮标成选中。 */
function paintQuality() {
  const cellValue = Number(cell.value);
  const fpsValue = Number(levelValues.fps);
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-quality]")) {
    const preset = QUALITY_PRESETS[button.dataset.quality ?? ""];
    const active = Boolean(preset) && preset.cell === cellValue && preset.fps === fpsValue;
    button.setAttribute("aria-pressed", String(active));
  }
}

function applyFontStacks(s: SharkSettings) {
  const stacks = fontStacks(s);
  document.documentElement.style.setProperty("--font-sans", stacks.sans);
  document.documentElement.style.setProperty("--font-serif", stacks.serif);
}

function populate(s: SharkSettings) {
  theme.value = s.theme;
  palette.value = s.palette;
  customColor.value = s.customColor;
  appliedColor = s.customColor;
  optionsLang = s.langOptions === "en" ? "en" : "zh";
  showSeed.checked = s.showSeed;
  seedFixedInput.value = s.seedFixed;
  seedSavedList = [...s.seedSaved];
  renderSeedSaved();
  switchAnimValue = s.switchAnim;
  paintSwitchSelection();
  textFxValue = s.textFx;
  paintTextFxSelection();

  engineCustom = [...s.customEngines];
  editingEngineId = null;
  engineOrder = orderedEngineIds(s.engineOrder, engineCustom);
  syncEngineOptions(s.engine, { save: false });
  applyThemeClass(s.theme);
  // 背景格子跟着设置里的格子宽度走，和新标签页一致
  document.documentElement.style.setProperty("--cell", `${s.cell}px`);
  applyPaletteToPage(s.palette, s.customColor);

  hintState.custom = [...s.hintCustom];
  hintState.hidden = [...s.hintHidden];
  hintState.random = s.hintRandom;
  if (searchHints.randomEl) searchHints.randomEl.checked = s.hintRandom;
  searchHints.render();

  quickHintState.custom = [...s.quickHintCustom];
  quickHintState.hidden = [...s.quickHintHidden];
  quickHintState.random = s.quickHintRandom;
  if (quickHints.randomEl) quickHints.randomEl.checked = s.quickHintRandom;
  quickHints.render();
  // 不要再把 s.engine 赋回去：syncEngineOptions() 已经校验过并在失效时回退到
  // bing；给 <select> 赋一个不存在的 value 会变成 ""，保存时引擎就被静默改掉。
  fontPair.value = s.fontPair;
  fontChinese.value = s.fontChinese;
  langHome.value = s.langHome;
  applyFontStacks(s);
  cell.value = String(s.cell);
  grid.checked = s.grid;
  historyLimit.value = String(s.historyLimit);
  frameGlow.checked = s.frameGlow;
  weatherCity.value = s.weatherCity;
  weatherLang.value = s.weatherLang;
  showWeather.checked = s.showWeather;
  showThemeToggle.checked = s.showThemeToggle;
  iconTint.value = s.iconTint;
  showAiSearch.checked = s.showAiSearch;
  imageSogou.checked = s.imageSogou;
  imageYandex.checked = s.imageYandex;
  avoid.value = String(s.avoid);
  volume.value = String(s.volume);
  same.value = String(s.same);

  // 折档的参数：存的是真实值，控件上是档位序号
  for (const [key, stops] of Object.entries(LEVELS)) {
    const value = Number((s as unknown as Record<string, number>)[key]);
    levelValues[key] = Number.isFinite(value) ? value : stops[0].value;
    const rail = railInputs.get(key);
    if (rail) rail.value = String(nearestStop(stops, levelValues[key]));
    const adv = advInputs.get(key);
    if (adv) adv.value = String(levelValues[key]);
  }

  const stages = weightInputs("stages");
  s.stages.forEach((v, i) => (stages[i].value = String(v)));
  const species = weightInputs("species");
  s.species.forEach((v, i) => (species[i].value = String(v)));

  paintOutputs();
  syncAllRanges();
  for (const paint of pickPaints.values()) paint();
  applyOptionsLang();
}

function readForm(): SharkSettings {
  return {
    theme: theme.value as SharkSettings["theme"],
    palette: palette.value as SharkSettings["palette"],
    customColor: appliedColor,
    hintCustom: [...hintState.custom],
    hintHidden: [...hintState.hidden],
    hintRandom: hintState.random,
    quickHintCustom: [...quickHintState.custom],
    quickHintHidden: [...quickHintState.hidden],
    quickHintRandom: quickHintState.random,
    switchAnim: switchAnimValue,
    textFx: textFxValue,
    engine: engine.value,
    customEngines: [...engineCustom],
    engineOrder: [...engineOrder],
    // 收藏夹在首页维护；这里从存储读回，避免保存外观设置时把它们清空。
    quickLinks: loadSettings().quickLinks,
    cell: Number(cell.value),
    grid: grid.checked,
    fps: levelValues.fps,
    glassAlpha: levelValues.glassAlpha,
    lensGain: levelValues.lensGain,
    historyLimit: Number(historyLimit.value),
    frameGlow: frameGlow.checked,
    weatherCity: weatherCity.value.trim(),
    weatherLang: weatherLang.value as SharkSettings["weatherLang"],
    showWeather: showWeather.checked,
    // 同意只在首页卡片上给出；在设置页保存不该替用户点同意。
    weatherConsent: loadSettings().weatherConsent,
    showThemeToggle: showThemeToggle.checked,
    iconTint: iconTint.value === "accent" ? "accent" : "native",
    showAiSearch: showAiSearch.checked,
    imageSogou: imageSogou.checked,
    imageYandex: imageYandex.checked,
    speed: levelValues.speed,
    avoid: Number(avoid.value) as SharkSettings["avoid"],
    alpha: levelValues.alpha,
    volume: Number(volume.value),
    shark: levelValues.shark,
    leave: levelValues.leave,
    same: Number(same.value),
    stages: weightInputs("stages").map((input) => Number(input.value)),
    species: weightInputs("species").map((input) => Number(input.value)),
    fontPair: fontPair.value as FontPairId,
    fontChinese: fontChinese.value as ChineseFontId,
    langHome: langHome.value as LangId,
    langOptions: optionsLang,
    showSeed: showSeed.checked,
    seedFixed: seedFixedInput.value.trim(),
    seedSaved: [...seedSavedList],
  };
}

// ── 设置页语言 ──────────────────────────────────────────────────
let optionsLang: "zh" | "en" = "zh";
/** 已生效的自定义色；色板里的临时拖动不写进设置。 */
let appliedColor = "#2f63d0";

/** 中英二选一，给脚本里拼出来的文案用。 */
const pick = (zh: string, en: string) => (optionsLang === "en" ? en : zh);

/** 右上角 中 / EN 开关的选中态，和 optionsLang 保持一致。 */
function syncLangSwitch() {
  if (!langSwitch) return;
  for (const btn of langSwitch.querySelectorAll<HTMLButtonElement>("[data-lang-opt]")) {
    const on = btn.dataset.langOpt === optionsLang;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", String(on));
  }
}

function applyOptionsLang() {
  translateOptionsPage(document.body, optionsLang);
  document.title = optionsLang === "en" ? "ASCII Ocean Home · Settings" : "ASCII Ocean Home · 设置";
  document.documentElement.lang = optionsLang === "en" ? "en" : "zh-CN";
  // 动态区域重建：新节点会带着当前语言的文案与 aria。
  renderEngineBoard();
  paintHistoryCount();
  paintOutputs();
  syncLangSwitch();
}

langSwitch?.addEventListener("click", (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-lang-opt]");
  if (!btn) return;
  const next = btn.dataset.langOpt === "en" ? "en" : "zh";
  if (next === optionsLang) return;
  optionsLang = next;
  applyOptionsLang();
  note(pick("设置页语言已切换", "Settings language switched"));
  queueSave();
});

// ── 开发者选项：固定种子 / 保存的种子 ─────────────────────────────
let seedSavedList: string[] = [];

function renderSeedSaved() {
  if (!seedSavedEl) return;
  seedSavedEl.textContent = "";
  if (!seedSavedList.length) {
    const empty = document.createElement("span");
    empty.className = "seed-empty";
    empty.textContent = pick("还没有保存的种子", "No saved seeds yet");
    seedSavedEl.append(empty);
    return;
  }
  for (const seed of seedSavedList) {
    const chip = document.createElement("span");
    chip.className = "seed-chip";

    const use = document.createElement("button");
    use.type = "button";
    use.textContent = seed;
    use.addEventListener("click", () => {
      seedFixedInput.value = seed;
      seedFixedInput.dispatchEvent(new Event("input", { bubbles: true }));
      note(pick(`已固定种子 ${seed}`, `Fixed seed ${seed}`));
    });

    const del = document.createElement("button");
    del.type = "button";
    del.className = "seed-del";
    del.textContent = "×";
    del.setAttribute("aria-label", pick("删除", "Delete"));
    del.addEventListener("click", () => {
      seedSavedList = seedSavedList.filter((item) => item !== seed);
      renderSeedSaved();
      queueSave();
    });

    chip.append(use, del);
    seedSavedEl.append(chip);
  }
}

function addSeed() {
  const text = seedNewInput?.value.trim() ?? "";
  if (!text) return;
  if (!seedSavedList.includes(text)) {
    seedSavedList = [...seedSavedList, text.slice(0, 40)];
  }
  if (seedNewInput) seedNewInput.value = "";
  renderSeedSaved();
  queueSave();
}

document.getElementById("seed-add")?.addEventListener("click", addSeed);
seedNewInput?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  addSeed();
});

let statusTimer = 0;
function note(text: string) {
  status.textContent = text;
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => {
    status.textContent = "";
  }, 4000);
}

form.addEventListener("input", paintOutputs);

// ── 自动保存：没有保存按钮，改完 350ms 就写盘 ──────────────────────
// 连续拖动滑轨 / 打字时合并成一次保存；关页面前把没落盘的补上。
let saveTimer = 0;
let saveNoteTimer = 0;

function saveNow(quiet = false) {
  window.clearTimeout(saveTimer);
  saveTimer = 0;
  saveSettings(readForm());
  if (quiet) return;
  const savedText = pick("已自动保存", "Saved");
  status.textContent = savedText;
  window.clearTimeout(saveNoteTimer);
  saveNoteTimer = window.setTimeout(() => {
    if (status.textContent === savedText) status.textContent = "";
  }, 1200);
}

// 另一个标签页（首页）改了引擎/收藏时，同步到本页。
// 否则本页保存时 readForm() 会把打开时的旧引擎值写回去，把首页的改动覆盖掉。
window.addEventListener("storage", (event) => {
  if (event.key !== SETTINGS_KEY) return;
  try {
    const next = loadSettings();
    engine.value = next.engine;
    engineCustom = [...next.customEngines];
    engineOrder = [...next.engineOrder];
    syncEngineOptions(next.engine);
  } catch {
    // 存储暂时读不出来就保持现状，下一次保存会按本页状态写回。
  }
});

function queueSave() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => saveNow(), 350);
}

form.addEventListener("input", queueSave);
form.addEventListener("change", queueSave);
form.addEventListener("submit", (event) => {
  // 输入框里回车不应该提交表单，但也顺手把当前值落盘。
  event.preventDefault();
  saveNow();
});
window.addEventListener("beforeunload", () => {
  if (saveTimer) saveNow(true);
});

// 字体选择即时预览：不用等保存就能在设置页看到效果。
form.addEventListener("input", () => applyFontStacks(readForm()));
form.addEventListener("change", () => applyFontStacks(readForm()));

$<HTMLButtonElement>("reset").addEventListener("click", () => {
  populate(DEFAULT_SETTINGS);
  saveNow(true);
  note(pick("已恢复默认值", "Defaults restored"));
});

// ── 清空搜索历史 ────────────────────────────────────────────────
// 首页搜索框的下拉历史存在独立的 localStorage key；清空它不影响任何设置。
const historyClear = document.getElementById("history-clear") as HTMLButtonElement | null;
const historyCount = document.getElementById("history-count");

function readHistoryCount(): number {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

function paintHistoryCount() {
  if (!historyCount) return;
  const count = readHistoryCount();
  historyCount.textContent = count
    ? pick(`当前 ${count} 条`, `${count} saved`)
    : pick("暂无记录", "No history");
  if (historyClear) historyClear.disabled = count === 0;
}

historyClear?.addEventListener("click", () => {
  if (!readHistoryCount()) return;
  if (!window.confirm(pick("清空全部搜索历史？", "Clear all search history?"))) return;
  localStorage.removeItem(HISTORY_KEY);
  paintHistoryCount();
  note(pick("已清空搜索历史", "Search history cleared"));
});

paintHistoryCount();

// ── 性能预设 ───────────────────────────────────────────────────
const QUALITY_PRESETS: Record<string, { cell: number; fps: number }> = {
  performance: { cell: 12, fps: 30 },
  balanced: { cell: 10, fps: 30 },
  detailed: { cell: 8, fps: 30 },
};
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-quality]")) {
  button.addEventListener("click", () => {
    const preset = QUALITY_PRESETS[button.dataset.quality ?? ""];
    if (!preset) return;
    cell.value = String(preset.cell);
    cell.dispatchEvent(new Event("input", { bubbles: true }));
    document.documentElement.style.setProperty("--cell", `${preset.cell}px`);
    const fpsIndex = FRAME_RATES.indexOf(preset.fps);
    if (fpsIndex >= 0) {
      fps.value = String(fpsIndex);
      fps.dispatchEvent(new Event("input", { bubbles: true }));
    }
    paintOutputs();
    const presetNames: Record<string, string> = {
      performance: "Performance",
      balanced: "Balanced",
      detailed: "Detailed",
    };
    note(
      pick(
        `已套用${button.textContent?.trim() ?? ""}预设`,
        `Applied ${presetNames[button.dataset.quality ?? ""] ?? ""} preset`,
      ),
    );
  });
}

// ── 导出 / 导入设置 ─────────────────────────────────────────────
// 只导出设置对象；AI API Key 存在另一个 localStorage key，不进入备份文件。
const exportButton = $<HTMLButtonElement>("settings-export");
const importButton = $<HTMLButtonElement>("settings-import");
const importFile = $<HTMLInputElement>("settings-import-file");

exportButton.addEventListener("click", () => {
  const payload = {
    app: "ASCII Ocean Home",
    format: 1,
    exportedAt: new Date().toISOString(),
    settings: readForm(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ascii-ocean-home-settings-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  note(pick("已导出（不含 AI API Key）", "Exported (without the AI key)"));
});

importButton.addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  try {
    const raw: unknown = JSON.parse(await file.text());
    const candidate =
      raw && typeof raw === "object" && !Array.isArray(raw) && "settings" in raw
        ? (raw as { settings: unknown }).settings
        : raw;
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new Error(
        pick("文件里没有可用的设置对象", "No settings object found in the file"),
      );
    }
    if (!window.confirm(pick("导入会覆盖当前设置，继续？", "Importing overwrites current settings. Continue?")))
      return;
    const saved = saveSettings(candidate);
    populate(saved);
    note(pick("已导入", "Imported"));
  } catch (error) {
    note(
      pick("导入失败：", "Import failed: ") +
        (error instanceof Error ? error.message : String(error)),
    );
  } finally {
    importFile.value = "";
  }
});

// ── 清除全部本地数据（两段式确认，避免误触） ────────────────────────
const wipeButton = document.getElementById("wipe") as HTMLButtonElement | null;
const wipeState = document.getElementById("wipe-state");
let wipeTimer = 0;
const wipeReset = () => {
  if (!wipeButton) return;
  wipeButton.classList.remove("is-armed");
  wipeButton.textContent = pick("清除全部本地数据", "Delete all local data");
  if (wipeState) wipeState.textContent = "";
};
wipeButton?.addEventListener("click", () => {
  if (!wipeButton.classList.contains("is-armed")) {
    wipeButton.classList.add("is-armed");
    wipeButton.textContent = pick("再点一次确认清除", "Click again to confirm");
    if (wipeState)
      wipeState.textContent = pick(
        "会删掉设置、历史、天气缓存与 AI Key",
        "Removes settings, history, weather cache and the AI key",
      );
    window.clearTimeout(wipeTimer);
    wipeTimer = window.setTimeout(wipeReset, 4000);
    return;
  }
  window.clearTimeout(wipeTimer);
  const keys = Object.keys(localStorage).filter(
    (key) => key.startsWith("ascii-ocean-home:") || key.startsWith("ascii-sharks:"),
  );
  for (const key of keys) localStorage.removeItem(key);
  if (wipeState) wipeState.textContent = pick("已清除，正在恢复默认…", "Cleared. Reloading defaults…");
  window.setTimeout(() => location.reload(), 900);
});

// 使用引导：在新标签页里用 ?guide=1 重新打开首次引导。
document.getElementById("guide-open")?.addEventListener("click", (event) => {
  event.preventDefault();
  const chromeApi = (globalThis as { chrome?: ChromeLike }).chrome;
  const url =
    chromeApi?.runtime?.getURL("newtab.html?guide=1") ??
    new URL("./newtab.html?guide=1", location.href).href;
  if (chromeApi?.tabs?.create) chromeApi.tabs.create({ url });
  else window.open(url, "_blank");
});

$<HTMLButtonElement>("preview").addEventListener("click", () => {
  const chromeApi = (globalThis as { chrome?: ChromeLike }).chrome;
  const url = chromeApi?.runtime?.getURL("newtab.html") ?? new URL("./newtab.html", location.href).href;
  if (chromeApi?.tabs?.create) chromeApi.tabs.create({ url });
  else window.open(url, "_blank");
});

// 预览入口平时吸在左下角；滚到卡片底部时向上收，始终留在卡片里面。
const previewBtn = document.getElementById("preview");
const previewFooter = document.querySelector<HTMLElement>(".page-meta");
let previewRaf = 0;

function placePreview() {
  previewRaf = 0;
  if (!previewBtn || !previewFooter) return;
  const vh = window.innerHeight;
  const footerTop = previewFooter.getBoundingClientRect().top;
  // 页脚进入视口后，按钮停在页脚上方 12px；否则保持 26px 的吸底距离。
  const bottom = Math.max(26, vh - footerTop + 12);
  previewBtn.style.bottom = `${Math.min(bottom, vh - 80)}px`;
}

window.addEventListener(
  "scroll",
  () => {
    if (!previewRaf) previewRaf = requestAnimationFrame(placePreview);
  },
  { passive: true },
);
window.addEventListener("resize", placePreview);
placePreview();

// ── liquid controls ───────────────────────────────────────────────────────
// The native <input type="range"> stays exactly where it is: it owns the value,
// the keyboard and the drag. We only draw a glass thumb and track underneath
// it. Pressing the thumb turns it into a convex lens (the track beside it is
// genuinely magnified), which is the one part of the glass feel a styled
// native range can't fake.
const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

function ellLens(id: string, depth: number, mode: "convex" | "progressive" = "convex") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("style", "position:fixed;left:0;top:0;width:0;height:0;pointer-events:none");
  const defs = document.createElementNS(SVG_NS, "defs");
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.id = id;
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("colorInterpolationFilters", "sRGB");
  const map = document.createElementNS(SVG_NS, "feImage");
  map.setAttribute("result", `map-${id}`);
  const disp = document.createElementNS(SVG_NS, "feDisplacementMap");
  disp.setAttribute("in", "SourceGraphic");
  disp.setAttribute("in2", `map-${id}`);
  disp.setAttribute("xChannelSelector", "R");
  disp.setAttribute("yChannelSelector", "G");
  filter.append(map, disp);
  defs.append(filter);
  svg.append(defs);
  document.body.append(svg);
  const canvas = document.createElement("canvas");
  let w = 0;
  let h = 0;
  function build(width: number, height: number) {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(width, height);
    const raw = new Float32Array(width * height * 2);
    let p = 0;
    let max = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        let dx = 0;
        let dy = 0;
        if (mode === "progressive") {
          // 只做竖向放大，和引擎菜单那颗药丸同一套：同一水平线上位移一致，
          // 行中心最强、上下边缘回落到 1×，横排文字不会被横向揉成一团。
          const ry = (py - height / 2) / (height / 2);
          const d = Math.min(1, Math.abs(ry));
          const scaleY = 1 - depth * (1 - d);
          dy = (height / 2 - py) * (1 - scaleY);
        } else {
          // Convex lens: sampling pulls harder toward the axis as radius grows,
          // so the rim squeezes and the middle magnifies.
          const rx = (px - width / 2) / (width / 2);
          const ry = (py - height / 2) / (height / 2);
          const r = Math.min(1, Math.hypot(rx, ry));
          const k = Math.min(0.78, depth * (0.55 + 1.1 * r * r));
          dx = (width / 2 - px) * k;
          dy = (height / 2 - py) * k;
        }
        raw[p++] = dx;
        raw[p++] = dy;
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        if (m > max) max = m;
      }
    }
    const scale = Math.max(1e-3, 2 * max);
    p = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = Math.round((raw[p++] / scale + 0.5) * 255);
      img.data[i + 1] = Math.round((raw[p++] / scale + 0.5) * 255);
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    map.setAttribute("width", String(width));
    map.setAttribute("height", String(height));
    disp.setAttribute("scale", String(scale));
    filter.setAttribute("width", String(width));
    filter.setAttribute("height", String(height));
    const url = canvas.toDataURL();
    map.setAttribute("href", url);
    map.setAttributeNS(XLINK_NS, "xlink:href", url);
  }
  return {
    url: `url(#${id})`,
    size(width: number, height: number) {
      if (width < 8 || height < 8 || (width === w && height === h)) return;
      w = width;
      h = height;
      build(width, height);
    },
  };
}

const rangeSyncs: (() => void)[] = [];
/** 折档控件改成按钮组后，值变化时重画选中药丸。 */
const segPaints: (() => void)[] = [];

/**
 * How far the printed scale sits from the rail's ends. The inset has to clear
 * the cap radius *plus* half the label's own width — the label is centred on
 * the inset, so 18px left "全不透" hanging over the rounded end.
 */
const RAIL_INSET = 30;

function syncAllRanges() {
  for (const sync of rangeSyncs) sync();
  for (const paint of segPaints) paint();
}

// Rails are percentage-based but the capsule/copy use absolute pixels, so a
// window resize must re-place every rail once (coalesced to one frame).
let rangeResizeRaf = 0;
window.addEventListener("resize", () => {
  if (rangeResizeRaf) return;
  rangeResizeRaf = requestAnimationFrame(() => {
    rangeResizeRaf = 0;
    syncAllRanges();
  });
});

/** Trim trailing zeros so 1.40 reads as 1.4 and 20.0 as 20. */
function tickLabel(v: number, decimals: number) {
  return v.toFixed(decimals).replace(/\.0+$|(\.[0-9]*?)0+$/, "$1");
}

/**
 * Nice, human stops: 0.5 / 1 / 1.5 rather than 0.93. A dot sits between each
 * pair of labels; dots are spacing, not selectable values.
 */
function makeStops(min: number, max: number, step: number, names?: string[]) {
  const span = max - min;
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const out: { value: number; label: string | null }[] = [];
  const push = (value: number) => out.push({ value: Math.min(max, value), label: tickLabel(value, decimals) });
  const dot = (value: number) => out.push({ value, label: null });

  // If every step fits on the rail, print them all — no placeholder dots.
  if (span / step <= 10) {
    let i = 0;
    for (let v = min; v <= max + 1e-9; v += step) {
      out.push({
        value: Math.min(max, v),
        label: names?.[i] ?? tickLabel(v, decimals),
      });
      i += 1;
    }
    return out;
  }
  const NICE = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10];
  let hop = NICE.find((h) => span / h <= 5) ?? span / 5;
  if (step >= 1) hop = Math.max(1, Math.round(hop));
  const first = Math.ceil((min - 1e-9) / hop) * hop;
  for (let v = first; v <= max + 1e-9; v += hop) {
    push(Number(v.toFixed(decimals)));
    const mid = v + hop / 2;
    if (mid < max - 1e-9) dot(Number(mid.toFixed(decimals)));
  }
  if (out.length && Math.abs((out[out.length - 1].value ?? 0) - max) > 1e-6) push(max);
  return out;
}

/**
 * Two-decimal values do not belong on a rail: 600 px spread over ~200 steps
 * means one pixel is four steps, and a thumb cannot land on 0.22 at all.
 * These get a stepper with a typable field instead — click, hold, or type.
 */
/**
 * Two-decimal values are a TYPING problem, not a dragging problem: any drag —
 * a rail, a plate, a dial — maps a few hundred pixels onto two decimals, which
 * is exactly why it felt the same as the rail. These are plain editable fields
 * in glass: click and type, or nudge with the wheel / arrow keys.
 */
/**
 * Two-decimal values are edited a digit at a time, like an alarm clock: every
 * place is its own wheel you can scroll, drag or click, and the carry runs
 * through to its neighbours. Precise by construction — no pixel-to-value
 * mapping anywhere.
 */
function buildFineControl(
  control: HTMLElement,
  input: HTMLInputElement,
  min: number,
  max: number,
  step: number,
) {
  const decimals = (String(step).split(".")[1] ?? "").length;
  input.classList.add("fine-native");

  const drum = document.createElement("div");
  drum.className = "drum";
  drum.setAttribute("role", "group");
  drum.setAttribute("aria-label", input.id || "数值");
  control.append(drum);

  // One wheel per place: units of the integer part down to the last decimal.
  const places: number[] = [];
  const intDigits = Math.max(1, String(Math.floor(max)).length);
  for (let i = intDigits - 1; i >= 0; i -= 1) places.push(10 ** i);
  for (let i = 1; i <= decimals; i += 1) places.push(10 ** -i);

  const cells = places.map((place, index) => {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "drum-cell";
    cell.dataset.place = String(place);
    cell.setAttribute("aria-label", `第 ${index + 1} 位`);
    drum.append(cell);
    // The decimal point sits between the units and the first decimal.
    if (index === intDigits - 1 && decimals > 0) {
      const dot = document.createElement("span");
      dot.className = "drum-dot";
      dot.textContent = ".";
      drum.append(dot);
    }
    return cell;
  });

  // Up/down keys beside the wheels: a click steps the digit you last touched
  // (or the smallest place), and holding repeats.
  const steps = document.createElement("div");
  steps.className = "drum-steps";
  const makeStep = (dir: 1 | -1, label: string) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "drum-step";
    button.setAttribute("aria-label", label);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", dir > 0 ? "m7 14 5-5 5 5" : "m7 10 5 5 5-5");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2.2");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    button.append(svg);
    steps.append(button);
    return button;
  };
  const upButton = makeStep(1, "增大");
  const downButton = makeStep(-1, "减小");
  drum.append(steps);

  let activePlace = places[places.length - 1];

  const round = (v: number) => Number(Math.min(max, Math.max(min, v)).toFixed(decimals));
  function digitOf(value: number, place: number) {
    // Floor, not round: 0.25 must show "2" in the tenths wheel, and rounding
    // 2.5 up printed "3" over a value of 0.25.
    const scaled = Math.floor(value / place + 1e-6);
    return ((scaled % 10) + 10) % 10;
  }

  function commit(v: number, dispatch = true) {
    const fixed = round(v);
    input.value = String(fixed);
    if (dispatch) input.dispatchEvent(new Event("input", { bubbles: true }));
    paint();
  }
  function paint() {
    const value = Number(input.value);
    cells.forEach((cell, i) => {
      const place = places[i];
      cell.textContent = String(digitOf(Number.isFinite(value) ? value : min, place));
    });
  }
  function sync() {
    paint();
  }
  rangeSyncs.push(sync);
  sync();

  const nudge = (place: number, dir: number) => {
    const value = Number(input.value) || min;
    commit(value + place * dir);
  };

  cells.forEach((cell, index) => {
    const place = places[index];

    cell.addEventListener("wheel", (event) => {
      event.preventDefault();
      nudge(place, -Math.sign(event.deltaY));
    }, { passive: false });

    // Click cycles that digit upward; right-click (or minus) goes down.
    cell.addEventListener("click", () => nudge(place, 1));
    cell.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      nudge(place, -1);
    });

    cell.addEventListener("focus", () => { activePlace = place; });
    cell.addEventListener("pointerenter", () => { activePlace = place; });
    cell.addEventListener("keydown", (event) => {
      if (event.key === "ArrowUp" || event.key === "ArrowRight") {
        event.preventDefault();
        nudge(place, 1);
      } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
        event.preventDefault();
        nudge(place, -1);
      }
    });

    // Vertical drag: one digit per 14px, which is a wheel's feel without a
    // wheel. Horizontal drags are ignored.
    let pointerId = -1;
    let startY = 0;
    let accum = 0;
    let startV = 0;
    cell.addEventListener("pointerdown", (event) => {
      pointerId = event.pointerId;
      startY = event.clientY;
      accum = 0;
      startV = Number(input.value) || min;
      cell.setPointerCapture(pointerId);
      cell.classList.add("dragging");
      event.preventDefault();
    });
    cell.addEventListener("pointermove", (event) => {
      if (pointerId !== event.pointerId) return;
      const dy = startY - event.clientY;
      const steps = Math.trunc(dy / 14);
      if (steps !== accum) {
        commit(startV + steps * place);
        accum = steps;
      }
    });
    const stop = () => {
      if (pointerId === -1) return;
      cell.releasePointerCapture?.(pointerId);
      pointerId = -1;
      cell.classList.remove("dragging");
    };
    cell.addEventListener("pointerup", stop);
    cell.addEventListener("pointercancel", stop);
  });

  for (const [button, dir] of [[upButton, 1], [downButton, -1]] as const) {
    let repeat = 0;
    let delay = 0;
    const stopRepeat = () => {
      window.clearTimeout(delay);
      window.clearInterval(repeat);
    };
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      nudge(activePlace, dir);
      delay = window.setTimeout(() => {
        repeat = window.setInterval(() => nudge(activePlace, dir), 70);
      }, 360);
    });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) {
      button.addEventListener(ev, stopRepeat);
    }
    button.addEventListener("keydown", (event) => {
      if (event.key === "ArrowUp" || event.key === "ArrowRight") {
        event.preventDefault();
        nudge(activePlace, 1);
      } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
        event.preventDefault();
        nudge(activePlace, -1);
      }
    });
  }
}

// ── advanced: exact values for the stepped parameters ────────────────────
// 档位是给手感用的，真到要抠数值的时候来这里打字。输入后滑轨会跳到最近的
// 那一档，但存盘的仍是输入值。
// 每组「高级」各自挂一个精确数值容器：外观管玻璃，海洋管鱼。
const ADV_GROUPS = [
  {
    mount: "advanced-look",
    specs: [
      { key: "glassAlpha", label: "UI 透明度", min: 0, max: 1, step: 0.01 },
      { key: "lensGain", label: "边缘扭曲", min: 0, max: 2.5, step: 0.05 },
    ],
  },
  {
    mount: "advanced-ocean",
    specs: [
      { key: "speed", label: "速度倍率", min: 0.4, max: 2.5, step: 0.01 },
      { key: "alpha", label: "边缘透明度", min: 0, max: 1, step: 0.01 },
      { key: "shark", label: "基准大小", min: 0.2, max: 0.8, step: 0.01 },
      { key: "leave", label: "离场概率", min: 0, max: 1, step: 0.05 },
    ],
  },
];

for (const group of ADV_GROUPS) {
  const rows = document.getElementById(group.mount);
  for (const spec of group.specs) {
    const row = document.createElement("div");
    row.className = "row";

    const label = document.createElement("label");
    label.htmlFor = `adv-${spec.key}`;
    label.textContent = spec.label;

    const control = document.createElement("div");
    control.className = "control";

    const input = document.createElement("input");
    input.type = "number";
    input.id = `adv-${spec.key}`;
    input.className = "adv-input";
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);

    control.append(input);
    row.append(label, control);
    rows?.append(row);
    advInputs.set(spec.key, input);

    input.addEventListener("input", () => {
      if (input.value.trim() === "") return;
      const raw = Number(input.value);
      if (!Number.isFinite(raw)) return;
      const value = Math.min(spec.max, Math.max(spec.min, raw));
      levelValues[spec.key] = value;
      const rail = railInputs.get(spec.key);
      if (rail) rail.value = String(nearestStop(LEVELS[spec.key], value));
      paintOutputs();
      syncAllRanges();
    });
  }
}

// ── 折档控件：分段按钮（与主题 / 色系同一套玻璃药丸）────────────────
// 只有几个命名档位的参数，按钮比滑轨直观，也不用在折叠区里量宽度。
function steppedSeg(
  input: HTMLInputElement,
  labels: string[],
  readIndex: () => number,
  writeIndex: (index: number) => void,
) {
  const control = input.closest<HTMLElement>(".control");
  if (!control) return;
  input.classList.add("pick-native");

  const seg = document.createElement("div");
  seg.className = "seg" + (labels.length > 7 ? " is-dense" : "");
  seg.setAttribute("role", "radiogroup");
  const lens = document.createElement("span");
  lens.className = "seg-lens";
  lens.setAttribute("aria-hidden", "true");
  seg.append(lens);

  const buttons = labels.map((label, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "radio");
    button.textContent = label;
    button.addEventListener("click", () => {
      if (readIndex() === index) return;
      writeIndex(index);
      // 保留原有的 input/change 监听（折档值同步、自动保存预览等）。
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      paint();
    });
    seg.append(button);
    return button;
  });
  control.append(seg);

  function paint() {
    const index = Math.max(0, Math.min(buttons.length - 1, readIndex()));
    buttons.forEach((button, i) => button.setAttribute("aria-checked", String(i === index)));
    const active = buttons[index];
    if (!active) return;
    lens.style.left = `${active.offsetLeft}px`;
    lens.style.top = `${active.offsetTop}px`;
    lens.style.width = `${active.offsetWidth}px`;
    lens.style.height = `${active.offsetHeight}px`;
  }

  segPaints.push(paint);
  input.addEventListener("input", paint);
  paint();
  requestAnimationFrame(paint);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => paint()).observe(seg);
}

// 折档参数：input.value 存的是档位序号。
for (const input of document.querySelectorAll<HTMLInputElement>('input[type="range"][data-levels]')) {
  const stops = LEVELS[input.dataset.levels ?? ""];
  if (!stops) continue;
  input.dataset.stepped = "1";
  steppedSeg(
    input,
    stops.map((stop) => stop.name),
    () => Number(input.value),
    (index) => (input.value = String(index)),
  );
}

// 格子宽度：5–14 px，每档一格。
{
  const values = Array.from({ length: 10 }, (_, i) => 5 + i);
  cell.dataset.stepped = "1";
  steppedSeg(
    cell,
    values.map(String),
    () => values.indexOf(Number(cell.value)),
    (index) => (cell.value = String(values[index])),
  );
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
  const control = input.closest<HTMLElement>(".control");
  if (!control) continue;
  // 折档参数：控件本身就是档位序号，0..N-1 每档一格
  const levelKey = input.dataset.levels;
  const levelStops = levelKey ? LEVELS[levelKey] : undefined;
  if (levelStops && levelKey) {
    input.min = "0";
    input.max = String(levelStops.length - 1);
    input.step = "1";
    railInputs.set(levelKey, input);
    input.addEventListener("input", () => {
      const stop = levelStops[Number(input.value)];
      if (!stop) return;
      levelValues[levelKey] = stop.value;
      const adv = advInputs.get(levelKey);
      if (adv) adv.value = String(stop.value);
    });
  }
  // 已经画成分段按钮的折档控件：不再生成滑轨。
  if (input.dataset.stepped === "1") continue;

  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const step = Number(input.step || (max - min) / 100);

  // 两位小数的滑杆也走玻璃滑轨：全页控件统一，精度交给轨道像素。
  // （原来的数位滚轮 buildFineControl 保留在文件里，暂不接线，方便回退。）

  const range = document.createElement("div");
  range.className = "range";
  const track = document.createElement("div");
  track.className = "range-track";
  const fill = document.createElement("div");
  fill.className = "range-fill";
  track.append(fill);

  const ticks = makeStops(min, max, step, levelStops?.map((stop) => stop.name));

  const nodes = ticks.map((stop) => {
    const el = document.createElement("span");
    el.className = "range-tick" + (stop.label === null ? " is-dot" : "");
    el.textContent = stop.label ?? "·";
    const t = max > min ? (stop.value - min) / (max - min) : 0;
    el.style.left = `calc(${RAIL_INSET}px + (100% - ${RAIL_INSET * 2}px) * ${t.toFixed(5)})`;
    track.append(el);
    return el;
  });

  const capsule = document.createElement("div");
  capsule.className = "range-capsule";
  // The glass carries a magnified COPY of the rail inside it. Bending the real
  // backdrop needs a backdrop url() filter, which Chrome resolves in a
  // coordinate space we cannot pin down inside this sheet (it rendered half a
  // capsule off). A scaled copy of the same ticks gives the same picture and
  // works everywhere.
  const lensLayer = document.createElement("div");
  lensLayer.className = "range-lens-layer";
  // The copy must span the whole rail, not the capsule: its tick positions are
  // percentages of the track.
  lensLayer.style.width = `${track.clientWidth || 0}px`;
  capsule.append(lensLayer);
  track.append(capsule);

  const cloneNodes = ticks.map((stop) => {
    const el = document.createElement("span");
    el.className = "lt";
    el.textContent = stop.label ?? "·";
    const t = max > min ? (stop.value - min) / (max - min) : 0;
    el.style.left = `calc(${RAIL_INSET}px + (100% - ${RAIL_INSET * 2}px) * ${t.toFixed(5)})`;
    lensLayer.append(el);
    return el;
  });
  range.append(track);
  control.append(range);

  // Apple's liquid glass tracks the touch 1:1 — an eased follow reads as lag
  // under the finger. So: direct while dragging, a short settle only on
  // release, and a slight horizontal stretch from the drag's speed.
  let targetPx = 0;
  let shownPx: number | null = null;
  let glide = 0;
  let dragging = false;
  let dragX: number | null = null;
  let lastPx = 0;
  let lastAt = 0;

  function place(px: number) {
    shownPx = px;
    const w = capsule.offsetWidth || 86;
    const left = px - w / 2;
    capsule.style.left = `${left.toFixed(2)}px`;
    // The copy sits in track coordinates, so it slides opposite the capsule and
    // magnifies about the lens centre.
    lensLayer.style.left = `${-left.toFixed(2)}px`;
    lensLayer.style.transform = `translate(${px.toFixed(2)}px, 0) scale(1.45) translate(${-px.toFixed(2)}px, 0)`;
  }

  function glideStep() {
    glide = 0;
    if (shownPx === null) shownPx = targetPx;
    const delta = targetPx - shownPx;
    // Settling, not sliding: a fast ease that lands in a few frames.
    shownPx += delta * 0.45;
    if (Math.abs(delta) < 0.4) shownPx = targetPx;
    const w = capsule.offsetWidth || 86;
    const left = shownPx - w / 2;
    capsule.style.left = `${left.toFixed(2)}px`;
    lensLayer.style.left = `${-left.toFixed(2)}px`;
    lensLayer.style.transform = `translate(${shownPx.toFixed(2)}px, 0) scale(1.45) translate(${-shownPx.toFixed(2)}px, 0)`;
    if (shownPx !== targetPx) glide = requestAnimationFrame(glideStep);
  }

  const sync = () => {
    const value = Number(input.value);
    const span = max - min;
    const t = span > 0 ? Math.min(1, Math.max(0, (value - min) / span)) : 0;
    const width = track.clientWidth || 0;
    // The magnified copy spans the whole rail; after a window resize its
    // absolute width must follow the track, or the copy drifts out of sync.
    lensLayer.style.width = `${width}px`;
    // While dragging, the glass sits under the FINGER, not on the quantised
    // stop — otherwise a stepped slider makes it hop 60px per step, which is
    // exactly the judder this is meant to remove. It settles on release.
    let follow = t;
    if (dragging && dragX !== null) {
      const rect = track.getBoundingClientRect();
      const usable = rect.width - RAIL_INSET * 2;
      if (usable > 0) {
        follow = Math.min(1, Math.max(0, (dragX - rect.left - RAIL_INSET) / usable));
      }
    }
    targetPx = RAIL_INSET + Math.max(0, width - RAIL_INSET * 2) * follow;
    if (dragging) {
      // No easing at all while the finger is down.
      if (glide) {
        cancelAnimationFrame(glide);
        glide = 0;
      }
      const now = performance.now();
      const dt = Math.max(1, now - lastAt);
      const moved = targetPx - lastPx;
      // Only a real movement stretches the glass; a repeat sync from the same
      // pointer position must not flatten it back on the next frame.
      if (Math.abs(moved) > 0.5) {
        const speed = Math.abs(moved) / dt;                 // px per ms
        const stretch = Math.min(0.1, speed * 0.06);
        capsule.style.transform = `scaleX(${(1 + stretch).toFixed(3)})`;
        lastPx = targetPx;
        lastAt = now;
      }
      place(targetPx);
    } else if (!glide) {
      glide = requestAnimationFrame(glideStep);
    }
    // The ink still marks the chosen stop, which is a different question from
    // where the glass sits.
    let pick = -1;
    let best = Infinity;
    ticks.forEach((stop, i) => {
      if (stop.label === null) return;   // dots are spacing, not choices
      const d = Math.abs(stop.value - value);
      if (d < best) {
        best = d;
        pick = i;
      }
    });
    nodes.forEach((el, i) => el.classList.toggle("is-on", i === pick));
    cloneNodes.forEach((el, i) => el.classList.toggle("on", i === pick));
    // Inside the glass the copy is what you see; the originals underneath would
    // double it, so they step out of the way.
    const half = (capsule.offsetWidth || 86) / 2;
    ticks.forEach((stop, i) => {
      const t = max > min ? (stop.value - min) / (max - min) : 0;
      const px = RAIL_INSET + Math.max(0, (track.clientWidth || 0) - RAIL_INSET * 2) * t;
      nodes[i].style.opacity = Math.abs(px - targetPx) < half - 2 ? "0" : "";
    });
  };

  rangeSyncs.push(sync);
  input.addEventListener("input", sync);
  // The rail has to be laid out once before positions are meaningful.
  requestAnimationFrame(() => {
    sync();
    shownPx = targetPx;
    capsule.style.left = `${(targetPx - (capsule.offsetWidth || 86) / 2).toFixed(2)}px`;
  });
  sync();

  const begin = (event: PointerEvent) => {
    dragging = true;
    dragX = event.clientX;
    lastPx = targetPx;
    lastAt = performance.now();
    capsule.classList.add("is-drag", "live");
    requestAnimationFrame(() => capsule.classList.remove("live"));
  };
  const end = () => {
    dragging = false;
    dragX = null;
    // Let the glass relax back to its resting shape as it settles.
    capsule.style.transform = "none";
    // Snap to the control's OWN step, not to the printed labels: a fine slider
    // (UI 透明度, step 0.01) must keep 0.03 instead of jumping to a stop like 0.
    const v = Number(input.value);
    const snapped = Math.min(max, Math.max(min, Math.round((v - min) / step) * step + min));
    const fixed = Number(snapped.toFixed(4));
    if (String(fixed) !== input.value) {
      input.value = String(fixed);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    capsule.classList.remove("is-drag", "live");
    // targetPx is still the pointer position from the last drag frame: recompute
    // it from the VALUE now that `dragging` is false, otherwise the glass just
    // stays where the finger left it instead of snapping.
    sync();
    if (!glide) glide = requestAnimationFrame(glideStep);
  };
  input.addEventListener("pointerdown", begin);
  // Track the finger itself, not just the value: pointermove drives the glass.
  input.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    dragX = event.clientX;
    sync();
  });
  for (const ev of ["pointerup", "pointercancel", "blur"]) input.addEventListener(ev, end);
}

// ── pickers ───────────────────────────────────────────────────────────────
// The native <select> popup is drawn by the OS (grey rows, blue focus ring),
// which is the one surface on this page the CSS cannot reach. Each select is
// kept for its value and form serialisation, and hidden behind a glass button
// that opens a list in the page's own material.
function enhanceSelect(select: HTMLSelectElement) {
  if (select.dataset.enhanced) return;
  select.dataset.enhanced = "1";
  select.classList.add("pick-native");

  const pick = document.createElement("div");
  pick.className = "pick";
  select.parentNode?.insertBefore(pick, select);
  pick.append(select);

  const seg = document.createElement("div");
  seg.className = "seg";
  seg.setAttribute("role", "radiogroup");
  const lens = document.createElement("span");
  lens.className = "seg-lens";
  lens.setAttribute("aria-hidden", "true");
  seg.append(lens);

  const draggable = select.id === "engine";
  let dragEl: HTMLButtonElement | null = null;

  const buttons = [...select.options].map((option) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "radio");
    button.dataset.value = option.value;
    button.textContent = option.textContent ?? option.value;
    // 引擎那一排：拖动即排序，横着挪，顺序写回 settings.engineOrder
    if (draggable) {
      button.draggable = true;
      button.addEventListener("dragstart", (event) => {
        dragEl = button;
        button.classList.add("is-dragging");
        event.dataTransfer?.setData("text/plain", option.value);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      });
      button.addEventListener("dragover", (event) => {
        if (!dragEl || dragEl === button) return;
        event.preventDefault();
        const rect = button.getBoundingClientRect();
        // 换行后光看横向会跨行乱插：同一行按左右，跨行按上下。
        const sameRow = event.clientY >= rect.top && event.clientY <= rect.bottom;
        const after = sameRow
          ? event.clientX > rect.left + rect.width / 2
          : event.clientY > rect.top + rect.height / 2;
        seg.insertBefore(dragEl, after ? button.nextSibling : button);
        paint();
      });
      button.addEventListener("dragend", () => {
        dragEl?.classList.remove("is-dragging");
        dragEl = null;
        engineOrder = [...seg.querySelectorAll<HTMLButtonElement>("button")]
          .map((b) => b.dataset.value ?? "")
          .filter(Boolean);
        // 让 <option> 跟着换序，否则下次重建会退回旧的
        syncEngineOptions(engine.value);
      });
    }
    button.addEventListener("click", () => {
      if (select.value !== option.value) {
        select.value = option.value;
        // Keep every other listener (save, preview) in the loop.
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      paint();
    });
    seg.append(button);
    return button;
  });
  pick.append(seg);

  // The glass capsule sits under the chosen label and glides between them;
  // the buttons themselves are transparent, so the rail's tint reads through.
  function paint() {
    const active = buttons.find((b) => b.dataset.value === select.value);
    for (const button of buttons) {
      button.setAttribute("aria-checked", String(button === active));
    }
    if (active) {
      lens.style.left = `${active.offsetLeft}px`;
      lens.style.top = `${active.offsetTop}px`;
      lens.style.width = `${active.offsetWidth}px`;
      lens.style.height = `${active.offsetHeight}px`;
    } else {
      lens.style.width = "0px";
      lens.style.height = "0px";
    }
  }

  paint();
  // Widths are zero before the first layout pass.
  requestAnimationFrame(paint);
  // 换行数变了（窗口缩放 / 增删引擎）后，药丸要重新贴合到新的行位置。
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => paint()).observe(seg);
  select.addEventListener("change", paint);
  pickPaints.set(select, paint);
}

for (const select of document.querySelectorAll<HTMLSelectElement>("select")) {
  // 引擎由三栏拖拽板管理，隐藏的 <select> 只负责存值。
  if (select.id === "engine") continue;
  enhanceSelect(select);
}


/** 设置页的主题跟随设置里的「主题」，而不只是系统偏好。 */
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

/** 两侧的鲨鱼画布；在文件末尾挂载，这里先留个引用给主题切换用。 */
let sideSharks: SideSharks | null = null;

function applyThemeClass(pref: string) {
  const dark = pref === "dark" || (pref !== "light" && prefersDark.matches);
  document.documentElement.classList.toggle("dark", dark);
  // 自定义色系要按明暗重算玻璃/强调色
  applyPaletteToPage(palette.value, customColor.value);
  sideSharks?.setLight(!dark);
  renderSpeciesThumbs();
}

prefersDark.addEventListener("change", () => {
  if (theme.value === "auto") applyThemeClass("auto");
});

/** 设置页自己也跟色系走：强调色、玻璃色块一起换。 */
function applyPaletteToPage(id: string, hex = customColor?.value ?? "#2f63d0") {
  const root = document.documentElement;
  if (id && id !== "blue" && id !== "custom") root.dataset.palette = id;
  else root.removeAttribute("data-palette");

  const customVars = [
    "--glow", "--sel", "--accent", "--glass-rgb", "--glass-deep-rgb",
    "--rim-line", "--spec", "--switch-sun", "--switch-bg", "--switch-bg-deep",
  ];
  if (id !== "custom") {
    for (const name of customVars) root.style.removeProperty(name);
  } else {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (m) {
      const c = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
      const dark = root.classList.contains("dark");
      const mix = (a: number[], b: number[], t: number) =>
        a.map((v, i) => Math.round(v + (b[i] - v) * t));
      const triple = (v: number[]) => `${v[0]} ${v[1]} ${v[2]}`;
      const rgb = (v: number[]) => `${v[0]}, ${v[1]}, ${v[2]}`;
      const glass = dark ? mix([18, 22, 28], c, 0.14) : mix([255, 255, 255], c, 0.1);
      const deep = dark ? mix([12, 16, 22], c, 0.2) : mix([255, 255, 255], c, 0.22);
      const sel = dark ? mix(c, [255, 255, 255], 0.38) : mix(c, [10, 10, 10], 0.25);
      root.style.setProperty("--glow", rgb(c));
      root.style.setProperty("--sel", `rgb(${rgb(sel)})`);
      // 强调色跟着走；底色不动，和预设色系保持一致（变的是鱼和玻璃）
      root.style.setProperty("--accent", `rgb(${rgb(sel)})`);
      root.style.setProperty("--glass-rgb", triple(glass));
      root.style.setProperty("--glass-deep-rgb", triple(deep));
      root.style.setProperty("--rim-line", `rgba(${rgb(c)}, ${dark ? 0.26 : 0.55})`);
      root.style.setProperty("--spec", `rgba(${rgb(c)}, ${dark ? 0.45 : 0.95})`);
      root.style.setProperty("--switch-sun", `rgb(${rgb(sel)})`);
      root.style.setProperty("--switch-bg", triple(glass));
      root.style.setProperty("--switch-bg-deep", triple(deep));
    }
  }
  if (paletteSwatch) {
    const set = id === "custom" && /^#[0-9a-f]{6}$/i.test(hex);
    paletteSwatch.style.background = set ? hex : "";
    paletteSwatch.classList.toggle("is-set", set);
  }
  sideSharks?.syncInk();
}

// ── custom search engines + drag board ───────────────────────────────────
let engineCustom: CustomEngine[] = [];
let engineOrder: string[] = [];
/** 正在就地编辑的自定义引擎；null = 没有。 */
let editingEngineId: string | null = null;
const enginePresetsEl = document.getElementById("engine-presets");
const engineCustomEl = document.getElementById("engine-custom");
const engineActiveEl = document.getElementById("engine-active");
const engineNameInput = document.getElementById("engine-name") as HTMLInputElement | null;
const engineUrlInput = document.getElementById("engine-url") as HTMLInputElement | null;

/** 预设 id 列表，顺序与首页下拉一致。 */
const PRESET_IDS = Object.keys(ENGINE_LABELS);
const customId = (id: string) => `${CUSTOM_PREFIX}${id}`;

/** 名称与网址的同一套校验，新增和编辑共用。 */
function engineFieldsOk(name: string, url: string) {
  return Boolean(name) && /^https?:\/\//i.test(url) && url.includes("%s");
}

const badEngineNote = () =>
  pick(
    "名称必填，网址要以 http(s):// 开头并包含 %s",
    "Name is required; the URL must start with http(s):// and contain %s",
  );

/** 引擎 id → 显示名（预设取表，自定义取用户起的名字）。 */
function engineLabel(id: string): string {
  if (id in ENGINE_LABELS) return ENGINE_LABELS[id as keyof typeof ENGINE_LABELS];
  const custom = engineCustom.find((e) => customId(e.id) === id);
  return custom?.name ?? id;
}

/** 把启用的引擎铺进隐藏 <select>；value 与 newtab 的 `custom:<id>` 对齐。 */
function syncEngineOptions(current: string, { save = true }: { save?: boolean } = {}) {
  engineOrder = orderedEngineIds(engineOrder, engineCustom);
  if (!engineOrder.length) engineOrder = [...DEFAULT_SETTINGS.engineOrder];
  while (engine.options.length) engine.remove(0);
  for (const id of engineOrder) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = engineLabel(id);
    engine.append(option);
  }
  engine.value = engineOrder.includes(current) ? current : engineOrder[0];
  renderEngineBoard();
  if (save) queueSave();
}

/** 点磁贴 = 设为当前搜索引擎。 */
function selectEngine(id: string) {
  if (engine.value === id) return;
  engine.value = id;
  engine.dispatchEvent(new Event("change", { bubbles: true }));
  renderEngineBoard();
}

/** 关闭一个引擎（预设或自定义）；至少留一个启用的。 */
function disableEngine(id: string) {
  if (engineOrder.length <= 1) {
    note(pick("至少要保留一个启用的引擎", "Keep at least one engine enabled"));
    return;
  }
  engineOrder = engineOrder.filter((x) => x !== id);
  syncEngineOptions(engine.value);
}

function deleteCustomEngine(id: string) {
  if (editingEngineId === id) editingEngineId = null;
  engineCustom = engineCustom.filter((e) => e.id !== id);
  engineOrder = engineOrder.filter((x) => x !== customId(id));
  syncEngineOptions(engine.value);
}

// ── 拖拽：跟手幽灵 + 让位占位（Pointer Events，不用 HTML5 DnD） ─────────
// HTML5 拖拽的缩略图不跟手、也插不了占位。这里自己画：固定定位的克隆跟着
// 指针走，原位置换成一个虚线槽，其他磁贴自然让开。
let suppressClick = false;
let drag:
  | {
      id: string;
      from: "preset" | "custom" | "active";
      pid: number;
      startX: number;
      startY: number;
      offsetX: number;
      offsetY: number;
      moved: boolean;
      tile: HTMLElement;
      ghost?: HTMLElement;
      gap?: HTMLElement;
      index: number;
    }
  | null = null;

const activeColEl = () => engineActiveEl?.closest<HTMLElement>(".engine-col") ?? null;
const presetsColEl = () => enginePresetsEl?.closest<HTMLElement>(".engine-col") ?? null;
const customColEl = () => engineCustomEl?.closest<HTMLElement>(".engine-col") ?? null;
const overBox = (el: HTMLElement | null, x: number, y: number) => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};

function beginDrag(
  event: PointerEvent,
  tile: HTMLElement,
  id: string,
  where: "preset" | "custom" | "active",
) {
  if (event.button !== 0) return;
  if ((event.target as HTMLElement).closest(".tile-act")) return;
  // 目录里已经启用的引擎：拖它没有意义，交给点击。
  if (where !== "active" && engineOrder.includes(id)) return;
  const rect = tile.getBoundingClientRect();
  drag = {
    id,
    from: where,
    pid: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top,
    moved: false,
    tile,
    index: engineOrder.length,
  };
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", onDragEnd);
  window.addEventListener("pointercancel", onDragCancel);
}

function startGhost(event: PointerEvent) {
  if (!drag) return;
  drag.moved = true;
  suppressClick = true;
  const rect = drag.tile.getBoundingClientRect();
  // 目录里的磁贴是整栏宽，拖到「当前使用」时要缩成正常行内尺寸，
  // 否则幽灵和插槽会把整行撑开、把别的磁贴挤到下一行。
  let width = rect.width;
  let height = rect.height;
  if (drag.from !== "active") {
    const sample = engineActiveEl?.querySelector<HTMLElement>(".engine-tile");
    const sr = sample?.getBoundingClientRect();
    width = sr?.width || 120;
    height = sr?.height || 40;
    drag.offsetX = width / 2;
    drag.offsetY = height / 2;
  }

  const ghost = drag.tile.cloneNode(true) as HTMLElement;
  ghost.classList.add("engine-ghost");
  ghost.classList.remove("is-dragging", "is-source", "is-enabled");
  ghost.querySelectorAll(".tile-act").forEach((el) => el.remove());
  ghost.style.width = `${width}px`;
  ghost.style.height = `${height}px`;
  ghost.style.transform =
    `translate3d(${event.clientX - drag.offsetX}px, ${event.clientY - drag.offsetY}px, 0) scale(1.04)`;
  document.body.append(ghost);
  drag.ghost = ghost;

  drag.tile.classList.add(drag.from === "active" ? "is-dragging" : "is-source");

  const gap = document.createElement("div");
  gap.className = "engine-gap";
  gap.style.width = `${width}px`;
  gap.style.height = `${height}px`;
  if (engineActiveEl) {
    // 从当前使用拖出来的先占原位；从目录拖进来的先放末尾。
    if (drag.from === "active") engineActiveEl.insertBefore(gap, drag.tile);
    else engineActiveEl.append(gap);
  }
  drag.gap = gap;
  document.body.classList.add("is-engine-drag");
  activeColEl()?.classList.add("is-drop");
}

/** 指针横向落在哪两张磁贴之间：占位就移到哪里。 */
function moveGapTo(x: number, y: number) {
  if (!drag?.gap || !engineActiveEl) return;
  const tiles = [...engineActiveEl.querySelectorAll<HTMLElement>(".engine-tile:not(.is-dragging)")];
  let index = tiles.length;

  if (tiles.length) {
    const rects = tiles.map((tile) => tile.getBoundingClientRect());
    // 一行放不下时磁贴会换行：先按视觉行分组，再在指针那一行里找插入点。
    const rows: { top: number; bottom: number; items: { index: number; rect: DOMRect }[] }[] = [];
    rects.forEach((rect, i) => {
      let row = rows.find((item) => Math.abs(item.top - rect.top) < 4);
      if (!row) {
        row = { top: rect.top, bottom: rect.bottom, items: [] };
        rows.push(row);
      }
      row.items.push({ index: i, rect });
      row.bottom = Math.max(row.bottom, rect.bottom);
    });
    rows.sort((a, b) => a.top - b.top);

    let row = rows.find((item) => y >= item.top - 8 && y <= item.bottom + 8);
    if (!row) {
      row = rows.reduce((best, item) => {
        const center = (item.top + item.bottom) / 2;
        const bestCenter = (best.top + best.bottom) / 2;
        return Math.abs(y - center) < Math.abs(y - bestCenter) ? item : best;
      }, rows[0]);
    }

    index = row.items[row.items.length - 1].index + 1;
    for (const item of row.items) {
      if (x < item.rect.left + item.rect.width / 2) {
        index = item.index;
        break;
      }
    }
    // 指针落在最后一行下面：直接放到队尾。
    const lastRow = rows[rows.length - 1];
    if (y > lastRow.bottom + 20) index = tiles.length;
  }
  // 插槽没换位置就不要动 DOM：省掉每帧的布局与重排。
  if (index === drag.index && drag.gap.isConnected) return;

  // FLIP：先量旧位置，插槽移动后再让其他磁贴滑过去，而不是瞬移。
  const before = new Map<HTMLElement, DOMRect>();
  for (const tile of tiles) before.set(tile, tile.getBoundingClientRect());

  drag.index = index;
  const next = tiles[index] ?? null;
  if (next) engineActiveEl.insertBefore(drag.gap, next);
  else engineActiveEl.append(drag.gap);

  for (const [tile, rect] of before) {
    const now = tile.getBoundingClientRect();
    const dx = rect.left - now.left;
    const dy = rect.top - now.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    tile.style.transition = "none";
    tile.style.transform = `translate(${dx}px, ${dy}px)`;
    requestAnimationFrame(() => {
      tile.style.transition = "transform 200ms cubic-bezier(0.2, 0.8, 0.25, 1)";
      tile.style.transform = "";
      window.setTimeout(() => {
        tile.style.transition = "";
        tile.style.transform = "";
      }, 230);
    });
  }
}

// 指针事件比屏幕刷新快：合并到每帧一次，拖动更稳。
let dragRaf = 0;
let dragX = 0;
let dragY = 0;

function applyDragFrame() {
  dragRaf = 0;
  if (!drag) return;
  if (drag.ghost) {
    drag.ghost.style.transform =
      `translate3d(${dragX - drag.offsetX}px, ${dragY - drag.offsetY}px, 0) scale(1.04)`;
  }
  // 从「当前使用」拖回任意一个目录栏 = 关闭；其余位置都当作排序/启用。
  const fromActive = drag.from === "active";
  const overPresets = fromActive && overBox(presetsColEl(), dragX, dragY);
  const overCustom = fromActive && overBox(customColEl(), dragX, dragY);
  presetsColEl()?.classList.toggle("is-drop", overPresets);
  customColEl()?.classList.toggle("is-drop", overCustom);
  activeColEl()?.classList.toggle("is-drop", !overPresets && !overCustom);
  // 悬在目录栏上时收起插槽，表示松手是「取消使用」而不是「放这里」。
  if (drag.gap) drag.gap.style.display = overPresets || overCustom ? "none" : "";
  if (!overPresets && !overCustom) moveGapTo(dragX, dragY);
}

function onDragMove(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pid) return;
  if (!drag.moved) {
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
    startGhost(event);
  }
  event.preventDefault();
  dragX = event.clientX;
  dragY = event.clientY;
  if (!dragRaf) dragRaf = requestAnimationFrame(applyDragFrame);
}

function cleanupDrag() {
  if (dragRaf) {
    cancelAnimationFrame(dragRaf);
    dragRaf = 0;
  }
  drag?.ghost?.remove();
  drag?.gap?.remove();
  drag?.tile.classList.remove("is-dragging", "is-source");
  activeColEl()?.classList.remove("is-drop");
  presetsColEl()?.classList.remove("is-drop");
  customColEl()?.classList.remove("is-drop");
  document.body.classList.remove("is-engine-drag");
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragEnd);
  window.removeEventListener("pointercancel", onDragCancel);
  drag = null;
}

function onDragEnd(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pid) return;
  const d = drag;
  // 松手前把最后一帧补上，落点与看到的插槽一致。
  if (d.moved && dragRaf) {
    cancelAnimationFrame(dragRaf);
    dragRaf = 0;
    dragX = event.clientX;
    dragY = event.clientY;
    applyDragFrame();
  }
  if (d.moved) {
    if (
      d.from === "active" &&
      (overBox(presetsColEl(), event.clientX, event.clientY) ||
        overBox(customColEl(), event.clientX, event.clientY))
    ) {
      disableEngine(d.id);
    } else if (overBox(activeColEl(), event.clientX, event.clientY)) {
      const rest = engineOrder.filter((id) => id !== d.id);
      rest.splice(Math.min(d.index, rest.length), 0, d.id);
      engineOrder = rest;
      syncEngineOptions(engine.value);
    }
  }
  cleanupDrag();
  if (!d.moved) {
    suppressClick = false;
    return;
  }
  // 拖完松手时浏览器还会补一个 click：挡掉它，别把拖动当成点选。
  window.setTimeout(() => {
    suppressClick = false;
  }, 0);
}

function onDragCancel() {
  cleanupDrag();
  suppressClick = false;
}

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && drag) {
    cleanupDrag();
    suppressClick = false;
  }
});
// 拖到窗口外松手：pointerup 可能收不到，失焦时收尾，避免幽灵卡住。
window.addEventListener("blur", () => {
  if (!drag) return;
  cleanupDrag();
  suppressClick = false;
});

/** 一张引擎磁贴。预设可拖进「当前使用」；自定义始终启用，只可编辑/删除。 */
function engineTile(id: string, where: "preset" | "custom" | "active"): HTMLElement {
  const item = engineCustom.find((e) => customId(e.id) === id);
  const tile = document.createElement("div");
  tile.className = "engine-tile";
  tile.dataset.id = id;
  const enabled = engineOrder.includes(id);
  if (where !== "active" && enabled) tile.classList.add("is-enabled");
  if (engine.value === id) tile.classList.add("is-current");

  if (where === "custom" && item && editingEngineId === item.id) {
    tile.classList.add("is-editing");
    const fields = document.createElement("div");
    fields.className = "tile-fields";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.maxLength = 24;
    nameInput.value = item.name;
    nameInput.placeholder = "名称，如 知乎";
    const urlInput = document.createElement("input");
    urlInput.type = "text";
    urlInput.maxLength = 400;
    urlInput.value = item.url;
    urlInput.placeholder = "https://…/search?q=%s";
    fields.append(nameInput, urlInput);

    const commit = () => {
      const name = nameInput.value.trim();
      const url = urlInput.value.trim();
      if (!engineFieldsOk(name, url)) {
        note(badEngineNote());
        return;
      }
      // id 不变，`custom:<id>` 的选中值不受改名影响。
      engineCustom = engineCustom.map((e) =>
        e.id === item.id ? { ...e, name: name.slice(0, 24), url: url.slice(0, 400) } : e,
      );
      editingEngineId = null;
      syncEngineOptions(engine.value);
      note(pick("已更新", "Updated"));
    };
    const cancel = () => {
      editingEngineId = null;
      renderEngineBoard();
    };

    const buttons = document.createElement("div");
    buttons.className = "tile-btns";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "tile-save";
    save.textContent = pick("确定", "Apply");
    save.addEventListener("click", commit);
    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "tile-cancel";
    cancelButton.textContent = pick("取消", "Cancel");
    cancelButton.addEventListener("click", cancel);
    buttons.append(save, cancelButton);

    for (const input of [nameInput, urlInput]) {
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
      });
    }

    tile.append(fields, buttons);
    requestAnimationFrame(() => {
      nameInput.focus();
      nameInput.setSelectionRange(nameInput.value.length, nameInput.value.length);
    });
    return tile;
  }

  const main = document.createElement("button");
  main.type = "button";
  main.className = "tile-main";
  main.textContent = engineLabel(id);
  main.addEventListener("click", (event) => {
    if (suppressClick) return;
    // 目录里的磁贴只认拖动：鼠标点击不启用，避免误触把引擎加进来。
    // 键盘激活（detail === 0）保留一条无障碍路径。
    if (where === "active") {
      selectEngine(id);
    } else if (event.detail === 0) {
      engineOrder = [...engineOrder, id];
      syncEngineOptions(id);
    }
  });
  tile.append(main);

  if (where === "custom" && item) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "tile-act";
    edit.setAttribute("aria-label", pick("编辑", "Edit"));
    edit.textContent = "✎";
    edit.addEventListener("click", () => {
      if (suppressClick) return;
      editingEngineId = item.id;
      renderEngineBoard();
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "tile-act del";
    del.setAttribute("aria-label", pick("删除", "Delete"));
    del.textContent = "×";
    del.addEventListener("click", () => {
      if (suppressClick) return;
      deleteCustomEngine(item.id);
    });
    tile.append(edit, del);
  }

  if (where === "active") {
    const off = document.createElement("button");
    off.type = "button";
    off.className = "tile-act";
    off.setAttribute("aria-label", pick("关闭使用", "Disable"));
    off.textContent = "×";
    off.addEventListener("click", () => {
      if (suppressClick) return;
      disableEngine(id);
    });
    tile.append(off);
  }

  // 目录里已启用的不拖（交给点击）；「当前使用」里的都能拖：排序或拖出关闭。
  if (where === "active" || !enabled) {
    tile.classList.add("is-draggable");
    tile.addEventListener("pointerdown", (event) => beginDrag(event, tile, id, where));
  }
  return tile;
}

function renderEngineBoard() {
  if (!enginePresetsEl || !engineCustomEl || !engineActiveEl) return;
  enginePresetsEl.textContent = "";
  engineCustomEl.textContent = "";
  engineActiveEl.textContent = "";

  for (const id of PRESET_IDS) enginePresetsEl.append(engineTile(id, "preset"));
  for (const item of engineCustom) engineCustomEl.append(engineTile(customId(item.id), "custom"));
  if (!engineCustom.length) {
    const empty = document.createElement("div");
    empty.className = "engine-empty";
    empty.textContent = pick("还没有自定义引擎", "No custom engines yet");
    engineCustomEl.append(empty);
  }
  for (const id of engineOrder) engineActiveEl.append(engineTile(id, "active"));
}


/** 保存一条自定义引擎并启用它；成功返回 true。 */
function addCustomEngine(name: string, url: string): boolean {
  const cleanName = name.trim();
  const cleanUrl = url.trim();
  if (!engineFieldsOk(cleanName, cleanUrl)) {
    note(badEngineNote());
    return false;
  }
  const item: CustomEngine = {
    id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    name: cleanName.slice(0, 24),
    url: cleanUrl.slice(0, 400),
  };
  engineCustom = [...engineCustom, item];
  engineOrder = orderedEngineIds([...engineOrder, customId(item.id)], engineCustom);
  syncEngineOptions(customId(item.id));
  return true;
}

function addEngine() {
  const name = engineNameInput?.value.trim() ?? "";
  const url = engineUrlInput?.value.trim() ?? "";
  if (!addCustomEngine(name, url)) return;
  if (engineNameInput) engineNameInput.value = "";
  if (engineUrlInput) engineUrlInput.value = "";
}
document.getElementById("engine-add")?.addEventListener("click", addEngine);
engineUrlInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") { event.preventDefault(); addEngine(); }
});

// ── 不知道网址时，用 AI 帮搜的同一套接口把网址找出来 ─────────────────
const aiNameInput = document.getElementById("engine-ai-name") as HTMLInputElement | null;
const aiGoButton = document.getElementById("engine-ai-go") as HTMLButtonElement | null;
const aiResultEl = document.getElementById("engine-ai-result");

/** 和首页 AI 帮搜共用 `ascii-ocean-home:ai-lab` 的配置。 */
function aiLabConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem("ascii-ocean-home:ai-lab") || "{}") as {
      base?: string;
      model?: string;
      key?: string;
    };
    let base = String(raw.base || "https://api.deepseek.com").trim().replace(/\/+$/, "");
    base = base.replace(/\/anthropic$/i, "");
    return { base, model: String(raw.model || ""), key: String(raw.key || "") };
  } catch {
    return { base: "https://api.deepseek.com", model: "", key: "" };
  }
}

/** 非 DeepSeek 的 OpenAI 兼容地址需要先申请该域名的可选权限（点击时调用才有手势）。 */
async function ensureHostPermission(base: string): Promise<boolean> {
  const perms = (globalThis as {
    chrome?: {
      permissions?: {
        contains(q: { origins: string[] }): Promise<boolean>;
        request(q: { origins: string[] }): Promise<boolean>;
      };
    };
  }).chrome?.permissions;
  if (!perms) return true;
  let origin: string;
  try {
    const clean = base.trim().replace(/\/+$/, "").replace(/\/anthropic$/i, "");
    origin = new URL(clean).origin + "/*";
  } catch {
    return false;
  }
  try {
    if (await perms.contains({ origins: [origin] })) return true;
    return await perms.request({ origins: [origin] });
  } catch {
    return false;
  }
}

function clearAiResult() {
  if (!aiResultEl) return;
  aiResultEl.hidden = true;
  aiResultEl.textContent = "";
}

function renderAiResult(name: string, url: string) {
  if (!aiResultEl) return;
  aiResultEl.hidden = false;
  aiResultEl.textContent = "";

  const text = document.createElement("div");
  text.className = "ai-result-text";
  const title = document.createElement("b");
  title.textContent = name;
  const link = document.createElement("span");
  link.textContent = url;
  text.append(title, link);

  const add = document.createElement("button");
  add.type = "button";
  add.className = "ai-result-add";
  add.textContent = pick("一键添加", "Add");
  add.addEventListener("click", () => {
    if (addCustomEngine(name, url)) {
      clearAiResult();
      if (aiNameInput) aiNameInput.value = "";
      note(pick(`已添加 ${name}`, `Added ${name}`));
    }
  });

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "ai-result-cancel";
  cancel.textContent = pick("取消", "Cancel");
  cancel.addEventListener("click", clearAiResult);

  aiResultEl.append(text, add, cancel);
}

async function findEngineUrl() {
  const name = aiNameInput?.value.trim() ?? "";
  if (!name) {
    note(pick("先输入引擎名，例如「小红书」", "Type a site name first, e.g. Xiaohongshu"));
    return;
  }
  const cfg = aiLabConfig();
  if (!cfg.key) {
    note(pick("先在「AI 帮搜」里填好 API Key", "Add an API key under AI search first"));
    return;
  }
  if (!aiResultEl) return;
  aiResultEl.hidden = false;
  aiResultEl.textContent = pick("AI 正在查…", "Looking up…");
  aiGoButton?.setAttribute("disabled", "true");
  try {
    await ensureHostPermission(cfg.base);
    const res = await fetch(`${cfg.base}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.key}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        max_tokens: 200,
        stream: false,
        messages: [
          {
            role: "system",
            content:
              "你是搜索引擎配置助手。用户给出网站或站内搜索的名字，你返回它的站内搜索地址模板。" +
              '只输出一行 JSON，不要解释：{"name":"中文名","url":"https://…/search?q=%s"}。' +
              "URL 必须包含 %s 作为查询词占位符，且以 http(s):// 开头；不确定或不存在时输出 " +
              '{"error":"找不到该网站"}。',
          },
          { role: "user", content: name },
        ],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = String(data.choices?.[0]?.message?.content ?? "");
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("AI 没有返回可用结果");
    const parsed = JSON.parse(match[0]) as { name?: string; url?: string; error?: string };
    if (parsed.error) throw new Error(parsed.error);
    const url = String(parsed.url ?? "").trim().replace(/\{q\}/g, "%s");
    const finalName = String(parsed.name ?? name).trim() || name;
    if (!engineFieldsOk(finalName, url)) throw new Error("返回的网址不可用");
    renderAiResult(finalName.slice(0, 24), url.slice(0, 400));
  } catch (error) {
    if (aiResultEl) {
      aiResultEl.hidden = false;
      aiResultEl.textContent =
        pick("没找到：", "Not found: ") +
        (error instanceof Error ? error.message : String(error));
    }
  } finally {
    aiGoButton?.removeAttribute("disabled");
  }
}

aiGoButton?.addEventListener("click", () => void findEngineUrl());
aiNameInput?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  void findEngineUrl();
});

// ── hint lists: built-ins fixed, customs addable/removable ────────────────
interface HintState {
  custom: string[];
  hidden: string[];
  random: boolean;
}

function mountHints(
  listId: string,
  randomId: string,
  newId: string,
  addId: string,
  builtin: string[],
  state: HintState,
) {
  const list = document.getElementById(listId);
  const randomEl = document.getElementById(randomId) as HTMLInputElement | null;
  const newEl = document.getElementById(newId) as HTMLInputElement | null;

  const render = () => {
    if (!list) return;
    list.textContent = "";
    const rows: { text: string; builtin: boolean }[] = [
      ...builtin.map((text) => ({ text, builtin: true })),
      ...state.custom.map((text) => ({ text, builtin: false })),
    ];
    for (const row of rows) {
      const el = document.createElement("div");
      el.className = "hint-row";

      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = !state.hidden.includes(row.text);
      box.addEventListener("change", () => {
        state.hidden = box.checked
          ? state.hidden.filter((t) => t !== row.text)
          : [...state.hidden, row.text];
      });

      const span = document.createElement("span");
      span.className = "txt";
      span.textContent = row.text;
      label.append(box, span);

      if (row.builtin) {
        const tag = document.createElement("span");
        tag.className = "tag-mini";
        tag.textContent = pick("内置", "Built-in");
        el.append(label, tag);
      } else {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "hint-del";
        del.textContent = pick("删除", "Delete");
        del.addEventListener("click", () => {
          state.custom = state.custom.filter((t) => t !== row.text);
          state.hidden = state.hidden.filter((t) => t !== row.text);
          render();
          queueSave();
        });
        el.append(label, del);
      }
      list.append(el);
    }
  };

  const add = () => {
    const text = newEl?.value.trim() ?? "";
    if (!text) return;
    if (builtin.includes(text) || state.custom.includes(text)) {
      if (newEl) newEl.value = "";
      return;
    }
    state.custom = [...state.custom, text.slice(0, 60)];
    if (newEl) newEl.value = "";
    render();
    queueSave();
  };
  document.getElementById(addId)?.addEventListener("click", add);
  newEl?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    add();
  });
  randomEl?.addEventListener("change", () => {
    state.random = randomEl.checked;
  });

  return { render, randomEl };
}

const hintState: HintState = { custom: [], hidden: [], random: false };
const quickHintState: HintState = { custom: [], hidden: [], random: false };
const searchHints = mountHints(
  "hint-list", "hint-random", "hint-new", "hint-add",
  BUILTIN_HINTS, hintState,
);
const quickHints = mountHints(
  "quick-hint-list", "quick-hint-random", "quick-hint-new", "quick-hint-add",
  BUILTIN_QUICK_HINTS, quickHintState,
);

// 外观控件要即时预览：改主题/色系立刻作用到当前设置页（保存之前就能看到）
theme.addEventListener("change", () => applyThemeClass(theme.value));
palette.addEventListener("change", () => {
  applyPaletteToPage(palette.value, customColor.value);
});

const colorPop = document.getElementById("color-pop");
const customColorHex = document.getElementById("custom-color-hex") as HTMLInputElement | null;
const customColorDone = document.getElementById("custom-color-done") as HTMLButtonElement | null;
let paletteSwatch: HTMLElement | null = null;

const paletteTile = palette
  .closest(".pick")
  ?.querySelector<HTMLButtonElement>('button[data-value="custom"]');

function openColorPop(open = colorPop?.hidden ?? false) {
  if (!colorPop) return;
  colorPop.hidden = !open;
  if (!open) {
    // 没点确定就关掉：回到已生效的颜色
    customColor.value = appliedColor;
    if (customColorHex) customColorHex.value = appliedColor;
    return;
  }
  // 面板右缘对齐「自定义」磁贴，避免跑到行首盖住下面的标题
  const host = colorPop.parentElement as HTMLElement | null;
  if (host && paletteTile) {
    const hostRect = host.getBoundingClientRect();
    const tileRect = paletteTile.getBoundingClientRect();
    const popWidth = colorPop.offsetWidth || 220;
    const raw = tileRect.right - hostRect.left - popWidth;
    const left = Math.max(0, Math.min(hostRect.width - popWidth, raw));
    colorPop.style.left = `${Math.round(left)}px`;
  }
  customColor.value = appliedColor;
  if (customColorHex) customColorHex.value = appliedColor;
  customColor.focus({ preventScroll: true });
}

// 「自定义」磁贴：点一下弹出色板；磁贴上的小圆点反映是否已设色。
{
  const tile = paletteTile;
  const seg = tile?.closest(".seg");
  if (tile && seg) {
    paletteSwatch = document.createElement("span");
    paletteSwatch.className = "seg-swatch";
    tile.prepend(paletteSwatch);

    // 磁贴本身只负责「启用自定义」；编辑按钮挂在磁贴右上角，点开色板。
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "seg-edit";
    edit.textContent = "✎";
    edit.setAttribute("aria-label", "编辑");
    edit.addEventListener("click", (event) => {
      event.stopPropagation();
      openColorPop(true);
    });
    seg.append(edit);

    const place = () => {
      edit.style.left = `${tile.offsetLeft + tile.offsetWidth - 16}px`;
      edit.style.top = `${Math.max(0, tile.offsetTop - 7)}px`;
    };
    place();
    requestAnimationFrame(place);
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(place).observe(seg);
  }
}

// 拖动取色器只更新输入框，等「确定」再落到页面与设置里。
customColor.addEventListener("input", () => {
  if (customColorHex) customColorHex.value = customColor.value;
});

const applyHex = () => {
  const raw = (customColorHex?.value ?? "").trim().toLowerCase();
  const match = /^#?([0-9a-f]{6})$/.exec(raw);
  if (!match) {
    if (customColorHex) customColorHex.value = customColor.value;
    return;
  }
  const hex = `#${match[1]}`;
  if (customColorHex) customColorHex.value = hex;
  customColor.value = hex;
  customColor.dispatchEvent(new Event("input", { bubbles: true }));
};
customColorHex?.addEventListener("input", applyHex);
customColorHex?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    applyHex();
    openColorPop(false);
  } else if (event.key === "Escape") {
    openColorPop(false);
  }
});
const commitColor = () => {
  applyHex();
  appliedColor = customColor.value;
  if (palette.value !== "custom") {
    palette.value = "custom";
    palette.dispatchEvent(new Event("change", { bubbles: true }));
  } else {
    applyPaletteToPage("custom", appliedColor);
  }
  queueSave();
  openColorPop(false);
};
customColorDone?.addEventListener("click", commitColor);
document.addEventListener("click", (event) => {
  if (!colorPop || colorPop.hidden) return;
  if (event.target instanceof Node && (colorPop.contains(event.target) || paletteSwatch?.parentElement?.contains(event.target))) return;
  openColorPop(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && colorPop && !colorPop.hidden) openColorPop(false);
});

// ── switch animation picker: tile + looping mini demo ──────────
let switchAnimValue: SwitchAnim = "scale";

const switchAnimsHost = document.getElementById("switch-anims");
const switchDemoBusy = new WeakMap<HTMLElement, boolean>();
const demoWait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function paintSwitchSelection() {
  for (const tile of switchAnimsHost?.querySelectorAll<HTMLElement>(".anim-tile") ?? []) {
    tile.setAttribute("aria-pressed", String(tile.dataset.animId === switchAnimValue));
  }
}

function miniVtSwitch(preview: HTMLElement, effect: SwitchAnimId, name: string) {
  const a = preview.querySelector<HTMLElement>(".mini-a");
  const b = preview.querySelector<HTMLElement>(".mini-b");
  if (typeof document.startViewTransition !== "function" || !a || !b) {
    preview.classList.add("is-quick");
    return;
  }
  if (effect === "vt-morph") a.style.viewTransitionName = name;
  document.startViewTransition(() => {
    if (effect === "vt-morph") {
      a.style.viewTransitionName = "";
      b.style.viewTransitionName = name;
    }
    preview.classList.add("is-quick");
  });
}

async function runSwitchDemo(tile: HTMLElement, preview: HTMLElement, id: SwitchAnim) {
  if (switchDemoBusy.get(tile)) return;
  switchDemoBusy.set(tile, true);
  try {
    preview.classList.add("no-anim");
    preview.classList.remove("is-quick");
    preview.dataset.fx = id === "random" ? "scale" : id;
    void preview.offsetWidth;
    preview.classList.remove("no-anim");

    const effect: SwitchAnimId =
      id === "random"
        ? SWITCH_ANIMS[Math.floor(Math.random() * SWITCH_ANIMS.length)]
        : id;
    preview.dataset.fx = effect;

    if (effect === "vt" || effect === "vt-morph") {
      miniVtSwitch(preview, effect, `mini-anim-${id}`);
      await demoWait(700);
      preview.classList.add("no-anim");
      preview.classList.remove("is-quick");
      preview.querySelector<HTMLElement>(".mini-a")?.style.removeProperty("view-transition-name");
      preview.querySelector<HTMLElement>(".mini-b")?.style.removeProperty("view-transition-name");
      void preview.offsetWidth;
      preview.classList.remove("no-anim");
      return;
    }
    preview.classList.add("is-quick");
    await demoWait(effect === "flip" ? 520 : 420);
    await demoWait(650);
    preview.classList.remove("is-quick");
    await demoWait(650);
  } finally {
    switchDemoBusy.set(tile, false);
  }
}

function buildSwitchAnims() {
  if (!switchAnimsHost) return;
  switchAnimsHost.textContent = "";
  const ids: SwitchAnim[] = ["random", ...SWITCH_ANIMS];
  for (const id of ids) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "anim-tile";
    tile.dataset.animId = id;
    tile.setAttribute("aria-pressed", String(id === switchAnimValue));
    tile.setAttribute(
      "aria-label",
      id === "random" ? "随机切换动画" : SWITCH_ANIM_LABELS[id],
    );

    const preview = document.createElement("span");
    preview.className = "anim-preview";
    preview.dataset.fx = id === "random" ? "scale" : id;
    const a = document.createElement("span");
    a.className = "mini-a";
    const pill = document.createElement("span");
    pill.className = "mini-pill";
    a.append(pill);
    const b = document.createElement("span");
    b.className = "mini-b";
    const dots = document.createElement("span");
    dots.className = "mini-dots";
    for (let i = 0; i < 6; i++) dots.append(document.createElement("i"));
    b.append(dots);
    const fx = document.createElement("span");
    fx.className = "mini-fx";
    preview.append(a, b, fx);

    const label = document.createElement("span");
    label.className = "anim-name";
    label.textContent = id === "random" ? "随机" : SWITCH_ANIM_LABELS[id];
    tile.append(preview, label);

    tile.addEventListener("click", () => {
      switchAnimValue = id;
      paintSwitchSelection();
      void runSwitchDemo(tile, preview, id);
    });
    tile.addEventListener("pointerenter", () => void runSwitchDemo(tile, preview, id));
    tile.addEventListener("focus", () => void runSwitchDemo(tile, preview, id));
    switchAnimsHost.append(tile);
  }
}

buildSwitchAnims();

// ── small-text refresh effect picker ────────────────────────
let textFxValue: TextFx = "slash";
const textFxHost = document.getElementById("text-fx");
const textFxBusy = new WeakMap<HTMLElement, boolean>();
const TEXT_EYEBROW = "SEARCH WITH BING";
const TEXT_KBD = "Enter to search";
const TEXT_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*";
const textWait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function paintTextFxSelection() {
  for (const tile of textFxHost?.querySelectorAll<HTMLElement>(".textfx-tile") ?? []) {
    tile.setAttribute("aria-pressed", String(tile.dataset.textFx === textFxValue));
  }
}

function textLines(tile: HTMLElement): HTMLElement[] {
  return [
    ...tile.querySelectorAll<HTMLElement>(".textfx-eyebrow, .textfx-kbd"),
  ];
}

function resetTextTile(tile: HTMLElement) {
  const [eyebrow, kbd] = textLines(tile);
  for (const el of [eyebrow, kbd]) {
    if (!el) continue;
    el.getAnimations().forEach((anim) => anim.cancel());
    el.style.cssText = "";
    el.classList.remove("typing");
  }
  if (eyebrow) eyebrow.textContent = TEXT_EYEBROW;
  if (kbd) kbd.textContent = TEXT_KBD;
}

function textChars(el: HTMLElement, text: string): HTMLElement[] {
  el.textContent = "";
  el.style.whiteSpace = "pre";
  const spans: HTMLElement[] = [];
  for (const ch of text) {
    const span = document.createElement("span");
    span.textContent = ch;
    span.style.display = "inline-block";
    el.append(span);
    spans.push(span);
  }
  return spans;
}

async function fadeTextLines(lines: HTMLElement[], duration = 120) {
  const anims = lines.map((el) =>
    el.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration,
      easing: "ease-in",
      fill: "both",
    }),
  );
  await Promise.all(anims.map((anim) => anim.finished));
  anims.forEach((anim) => anim.cancel());
}

const TEXT_SLASH = {
  quick: { out: 240, in: 480, easeIn: "cubic-bezier(.22,.61,.36,1)", easeOut: "ease-in", skew: -8, spread: 22 },
  expo: { out: 280, in: 580, easeIn: "cubic-bezier(.16,1,.3,1)", easeOut: "cubic-bezier(.55,0,.8,.4)", skew: -12, spread: 30 },
  step: { out: 280, in: 540, easeIn: "steps(9)", easeOut: "steps(6)", skew: -12, spread: 30 },
};

function slashClip(full: boolean, spread: number) {
  return full
    ? `polygon(0 0, ${100 + spread}% 0, 100% 100%, ${-spread}% 100%)`
    : `polygon(0 0, 0% 0, ${-spread}% 100%, 0 100%)`;
}

async function playTextFxDemo(tile: HTMLElement, id: TextFx) {
  if (textFxBusy.get(tile)) return;
  textFxBusy.set(tile, true);
  try {
    resetTextTile(tile);
    const lines = textLines(tile);
    const effect: TextFxId =
      id === "random" ? TEXT_FX[Math.floor(Math.random() * TEXT_FX.length)] : id;

    if (effect === "slash") {
      const cfg = TEXT_SLASH.expo;
      await Promise.all(
        lines.map((el, i) =>
          el.animate(
            [
              { clipPath: slashClip(true, cfg.spread), opacity: 1, transform: "none" },
              { clipPath: slashClip(false, cfg.spread), opacity: 0, transform: `translateX(-5px) skewX(${cfg.skew}deg)` },
            ],
            { duration: cfg.out, delay: i * 25, easing: cfg.easeOut, fill: "both" },
          ).finished,
        ),
      );
      await textWait(70);
      lines.forEach((el, i) => {
        el.animate(
          [
            { clipPath: slashClip(false, cfg.spread), opacity: 0, transform: `translateX(-5px) skewX(${cfg.skew}deg)` },
            { clipPath: slashClip(true, cfg.spread), opacity: 1, transform: "none" },
          ],
          { duration: cfg.in, delay: i * 60, easing: cfg.easeIn, fill: "both" },
        );
      });
      await textWait(cfg.in + 160);
      return;
    }

    await fadeTextLines(lines);
    const texts = lines.map((el) => el.textContent ?? "");

    if (effect === "split" || effect === "fade" || effect === "blur" || effect === "glitch") {
      lines.forEach((el, idx) => {
        const spans = textChars(el, texts[idx]);
        spans.forEach((span, i) => {
          if (effect === "fade") {
            span.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: 440,
              delay: i * 16,
              easing: "ease-out",
              fill: "both",
            });
          } else if (effect === "glitch") {
            const dx = (Math.random() - 0.5) * 5;
            const dy = (Math.random() - 0.5) * 3;
            span.animate(
              [
                { opacity: 0, transform: `translate(${dx}px,${dy}px)`, textShadow: "1px 0 rgba(255,0,80,.7), -1px 0 rgba(0,200,255,.7)" },
                { opacity: 1, transform: "translate(0,0)", textShadow: "0 0 transparent" },
              ],
              { duration: 300 + Math.random() * 160, delay: i * 8, easing: "steps(4)", fill: "both" },
            );
          } else {
            const blur = effect === "blur";
            span.animate(
              [
                {
                  opacity: 0,
                  filter: blur ? "blur(6px)" : "none",
                  transform: blur ? "translateY(4px)" : "translateY(7px)",
                },
                { opacity: 1, filter: "blur(0px)", transform: "translateY(0)" },
              ],
              {
                duration: blur ? 460 : 380,
                delay: i * (blur ? 14 : 18),
                easing: "cubic-bezier(.22,.61,.36,1)",
                fill: "both",
              },
            );
          }
        });
      });
      await textWait(1000);
      return;
    }

    if (effect === "decrypt") {
      const total = 14;
      for (let frame = 1; frame <= total; frame++) {
        lines.forEach((el, idx) => {
          const text = texts[idx];
          const reveal = Math.floor((frame / total) * text.length);
          el.textContent = [...text]
            .map((ch, i) =>
              ch === " " || i < reveal
                ? ch
                : TEXT_GLYPHS[Math.floor(Math.random() * TEXT_GLYPHS.length)],
            )
            .join("");
        });
        await textWait(35);
      }
      return;
    }

    if (effect === "type") {
      lines.forEach((el) => {
        el.textContent = "";
        el.classList.add("typing");
      });
      const max = Math.max(...texts.map((t) => t.length));
      for (let i = 1; i <= max; i++) {
        lines.forEach((el, idx) => {
          el.textContent = texts[idx].slice(0, i);
        });
        await textWait(14 + Math.random() * 12);
      }
      lines.forEach((el) => el.classList.remove("typing"));
      await textWait(100);
      return;
    }

    if (effect === "shine") {
      await Promise.all(
        lines.map((el) => {
          const color = getComputedStyle(el).color;
          el.style.backgroundImage = `linear-gradient(100deg, ${color} 30%, #fff 50%, ${color} 70%)`;
          el.style.backgroundSize = "250% 100%";
          el.style.webkitBackgroundClip = "text";
          el.style.backgroundClip = "text";
          el.style.color = "transparent";
          return el.animate(
            [{ backgroundPosition: "150% 0" }, { backgroundPosition: "-50% 0" }],
            { duration: 680, easing: "cubic-bezier(.22,.61,.36,1)", fill: "forwards" },
          ).finished;
        }),
      );
      return;
    }

    if (effect === "slide") {
      await Promise.all(
        lines.map((el, i) =>
          el.animate(
            [
              { opacity: 0, transform: "translateY(6px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            {
              duration: 420,
              delay: i * 50,
              easing: "cubic-bezier(.22,.61,.36,1)",
              fill: "both",
            },
          ).finished,
        ),
      );
      return;
    }
  } finally {
    resetTextTile(tile);
    textFxBusy.set(tile, false);
  }
}

function buildTextFx() {
  if (!textFxHost) return;
  textFxHost.textContent = "";
  const ids: TextFx[] = ["random", ...TEXT_FX];
  for (const id of ids) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "anim-tile textfx-tile";
    tile.dataset.textFx = id;
    tile.setAttribute("aria-pressed", String(id === textFxValue));
    tile.setAttribute(
      "aria-label",
      id === "random" ? "随机小字特效" : TEXT_FX_LABELS[id],
    );

    const preview = document.createElement("span");
    preview.className = "textfx-preview";
    const inner = document.createElement("span");
    inner.className = "textfx-lines";
    const eyebrow = document.createElement("span");
    eyebrow.className = "textfx-eyebrow";
    eyebrow.textContent = TEXT_EYEBROW;
    const kbd = document.createElement("span");
    kbd.className = "textfx-kbd";
    kbd.textContent = TEXT_KBD;
    inner.append(eyebrow, kbd);
    preview.append(inner);

    const label = document.createElement("span");
    label.className = "textfx-name";
    label.textContent = id === "random" ? "随机" : TEXT_FX_LABELS[id];
    tile.append(preview, label);

    tile.addEventListener("click", () => {
      textFxValue = id;
      paintTextFxSelection();
      void playTextFxDemo(tile, id);
    });
    tile.addEventListener("pointerenter", () => void playTextFxDemo(tile, id));
    tile.addEventListener("focus", () => void playTextFxDemo(tile, id));
    textFxHost.append(tile);
  }
}

buildTextFx();

// ── per-module advanced blocks: collapsed until asked for ────────────────
// 每个板块末尾各有一个「高级」：画布/玻璃/精确值/权重这类不常用项默认收起。
for (const adv of document.querySelectorAll<HTMLElement>(".adv")) {
  const toggle = adv.querySelector<HTMLElement>(".adv-toggle");
  const body = adv.querySelector<HTMLElement>(".adv-body");
  if (!toggle) continue;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let settle = 0;
  /** 展开时被钉住的 body.minHeight；开合两种结束路径都要还原它。 */
  let pinnedMin: string | null = null;

  const setOpen = (open: boolean) => {
    adv.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    if (!body) return;
    window.clearTimeout(settle);

    // 展开时先把文档钉在旧高度，折叠区量高度的瞬间不会把页面压短，
    // 贴底的滚动位置也就不会被夹。
    // 收起时不钉：让文档跟着高度动画一起变矮，滚动位置会平滑地跟着走，
    // 而不是动画结束后一次性跳上去。
    if (open) {
      if (pinnedMin === null) pinnedMin = document.body.style.minHeight;
      document.body.style.minHeight = `${document.documentElement.scrollHeight}px`;
    }

    const height = body.scrollHeight;
    // 展开按固定速度：时长与内容高度成正比，短区块不会一闪而过，
    // 长区块也不会拖太久（留一个上下限兜底）。收起仍用既定时长。
    const SPEED = 2.2; // px / ms
    const duration = open
      ? Math.round(Math.min(900, Math.max(120, height / SPEED)))
      : 280;
    body.style.transitionDuration = open ? `${duration}ms` : "";
    body.style.height = `${open ? 0 : height}px`;
    body.offsetHeight;
    body.style.height = `${open ? height : 0}px`;

    const finish = () => {
      body.style.height = open ? "auto" : "0px";
      // 展开动画没跑完就点收起时，min-height 仍是钉住的值——这里一并还原。
      if (pinnedMin !== null) {
        document.body.style.minHeight = pinnedMin;
        pinnedMin = null;
      }
    };

    if (reduceMotion.matches) {
      finish();
      return;
    }
    // 动画结束后再撤掉 min-height；此时文档已经是展开后的高度，不会再夹。
    settle = window.setTimeout(finish, duration + 40);
    // 折叠区里的滑轨在 display:none 时量不到宽度；展开后重算一次。
    if (open) requestAnimationFrame(() => syncAllRanges());
  };
  const isOpen = () => adv.classList.contains("is-open");

  toggle.addEventListener("click", () => setOpen(!isOpen()));
  toggle.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    setOpen(!isOpen());
  });
}

// ── section index lens ───────────────────────────────────────────────────
// Same idea as the engine menu in the new tab page: a glass pill that follows
// the hovered row and refracts what is under it, instead of a flat hover fill.
{
  const toc = document.querySelector<HTMLElement>(".toc");
  const links = toc ? [...toc.querySelectorAll<HTMLAnchorElement>("a")] : [];
  if (toc && links.length) {
    const pill = document.createElement("span");
    pill.className = "toc-lens";
    pill.setAttribute("aria-hidden", "true");
    // 药丸里放一份克隆字：原件已经被藏掉（is-hot 变透明），只剩这一份会被透镜折。
    const layer = document.createElement("span");
    layer.className = "toc-lens-layer";
    const ghost = document.createElement("span");
    ghost.className = "toc-lens-label";
    layer.append(ghost);
    pill.append(layer);
    toc.prepend(pill);

    // 深度 0.3 和引擎菜单那颗选择镜片一致（ellLens 的第二参）。
    const lens = ellLens("toc-lens-filter", 0.3, "progressive");
    toc.style.setProperty("--toc-lens", lens.url);
    // 底部预览入口共用同一枚镜片滤镜
    document.getElementById("preview")?.style.setProperty("--toc-lens", lens.url);
    // 同一张位移图，这一次是当普通 filter 作用在克隆字上。
    layer.style.filter = lens.url;

    /**
     * 药丸比行高一圈、上下各探出 6px，和引擎菜单同一套几何：
     * 它是"浮在面板上的一块玻璃"，不是行高亮。
     */
    const PILL_OVER = 12;
    const PILL_SLACK = 6;
    let pillH = 41;

    const sizePill = (rowH: number) => {
      pillH = rowH + PILL_OVER;
      pill.style.height = `${pillH}px`;
      lens.size(Math.round(toc.clientWidth + 12), pillH);
      return pillH;
    };

    // 和引擎菜单同一套：位置由一条阻尼插值循环驱动，而不是 CSS 过渡。
    // 过渡每次换行都要从新起点重新起跳，跨行时就是「顿挫」；这条循环的
    // 位移是连续的，目标随时改也不会有接缝。
    let pillY = 0;
    let pillTarget = 0;
    let pillRaf = 0;
    let hot: HTMLAnchorElement | null = null;

    /** 克隆字压在原件的位置上：行没动，是药丸在动，所以纵向要反向抵消。 */
    const placeGhost = () => {
      if (!hot) return;
      // .toc a 的 margin-left 是 -10、padding-left 是 10，字从 x=0 起；
      // 药丸左缘在 -6，所以克隆字的横向偏移是 6。
      const x = 6;
      const y = hot.offsetTop + 7 - pillY;
      ghost.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
    };

    const paintPill = () => {
      pill.style.top = `${pillY.toFixed(2)}px`;
      placeGhost();
    };

    function pillStep() {
      pillRaf = 0;
      const delta = pillTarget - pillY;
      pillY += delta * 0.28;
      if (Math.abs(delta) < 0.5) pillY = pillTarget;
      paintPill();
      if (pillY !== pillTarget) pillRaf = requestAnimationFrame(pillStep);
    }

    const glideTo = (y: number) => {
      pillTarget = y;
      if (!pillRaf) pillRaf = requestAnimationFrame(pillStep);
    };

    const stopGlide = () => {
      if (pillRaf) {
        cancelAnimationFrame(pillRaf);
        pillRaf = 0;
      }
    };

    const rowTop = (el: HTMLElement) => el.offsetTop + el.offsetHeight / 2 - pillH / 2;

    /** 只换"当前行"，不动药丸的位置（指针自己负责位置）。 */
    const setHot = (el: HTMLAnchorElement | null) => {
      if (hot === el) return;
      hot?.classList.remove("is-hot");
      hot = el;
      if (!el) {
        ghost.textContent = "";
        return;
      }
      el.classList.add("is-hot");
      ghost.textContent = el.textContent ?? "";
      sizePill(el.offsetHeight);
      placeGhost();
    };

    const rowAt = (y: number) =>
      links.find((el) => y >= el.offsetTop && y <= el.offsetTop + el.offsetHeight) ?? null;

    /**
     * 指针路径：和引擎菜单一样，位置 1:1 跟手，不走插值——
     * 之前每个链接挂 pointerenter 触发 glide，进目录那一下会先"滑"过去，
     * 所以同样速度下显得比引擎菜单钝。现在只有键盘 focus 才用插值。
     */
    const follow = (clientY: number) => {
      const y = clientY - toc.getBoundingClientRect().top;
      stopGlide();
      const first = links[0];
      const last = links[links.length - 1];
      const minTop = first.offsetTop - PILL_SLACK;
      const maxTop = last.offsetTop + last.offsetHeight - pillH + PILL_SLACK;
      pillY = Math.max(minTop, Math.min(maxTop, y - pillH / 2));
      pillTarget = pillY;
      setHot(rowAt(y));
      paintPill();
    };

    toc.addEventListener("pointerenter", (event) => {
      if (pill.style.opacity === "1") return;
      // 第一次出现直接落在指针下，不从别处滑进来
      follow(event.clientY);
      pill.style.opacity = "1";
    });
    toc.addEventListener("pointermove", (event) => {
      if (pill.style.opacity !== "1") return;
      follow(event.clientY);
    });
    toc.addEventListener("pointerleave", () => {
      pill.style.opacity = "0";
      setHot(null);
    });

    // 键盘：没有指针，用插值滑过去。
    links.forEach((a) => {
      a.addEventListener("focus", () => {
        setHot(a);
        pill.style.opacity = "1";
        glideTo(rowTop(a));
      });
    });

    new ResizeObserver(() => {
      if (!hot) return;
      sizePill(hot.offsetHeight);
      pillY = rowTop(hot);
      pillTarget = pillY;
      paintPill();
    }).observe(toc);
  }
}

// 两侧的鱼：用新标签页那套渲染器，透明底，原地摆尾。每侧一块窄画布，
// 只盖住卡片之外的留白（见 side-sharks.ts 顶部注释）。
{
  const left = document.querySelector<HTMLCanvasElement>("canvas.side-sharks.is-left");
  const right = document.querySelector<HTMLCanvasElement>("canvas.side-sharks.is-right");
  if (left && right) {
    // 首次绘制要等字体就位，否则第一帧的字形是回退字体。
    requestAnimationFrame(() => {
      sideSharks = mountSideSharks(left, right);
    });
  }
}

// 所有区块都就位后再灌数据（hintState 等 const 必须先完成初始化）
populate(loadSettings());

// ── AI 帮搜接口配置（独立于 SharkSettings） ──────────────────────────────
// 只存扩展自己的 localStorage；ai.js 在新标签页里读同一个 key。
{
  const AI_KEY = "ascii-ocean-home:ai-lab";
  const AI_DEFAULTS = { base: "https://api.deepseek.com", model: "", key: "" };
  const baseEl = document.getElementById("ai-base") as HTMLInputElement | null;
  const providerEl = document.getElementById("ai-provider") as HTMLSelectElement | null;
  // 选中预设服务商就直接把 Base URL 填好；「自定义」保持用户手填的值。
  providerEl?.addEventListener("change", () => {
    if (!baseEl) return;
    const picked = providerEl.value;
    if (picked) baseEl.value = picked;
    baseEl.focus();
  });
  const modelEl = document.getElementById("ai-model") as HTMLInputElement | null;
  const keyEl = document.getElementById("ai-key") as HTMLInputElement | null;
  const pickerEl = document.getElementById("ai-model-picker");
  const toggleEl = document.getElementById("ai-model-toggle") as HTMLButtonElement | null;
  const menuEl = document.getElementById("ai-model-menu") as HTMLUListElement | null;
  const stateEl = document.getElementById("ai-save-state");


  if (baseEl && modelEl && keyEl) {
    // 原生接口 = OpenAI 格式；旧版保存的 /anthropic 兼容地址自动迁回。
    const normalizeBase = (value: string) => {
      let base = value.trim().replace(/\/+$/, "") || AI_DEFAULTS.base;
      if (/\/anthropic$/i.test(base)) base = base.replace(/\/anthropic$/i, "");
      return base;
    };
    const read = () => {
      try {
        const cfg = { ...AI_DEFAULTS, ...JSON.parse(localStorage.getItem(AI_KEY) || "{}") };
        cfg.base = normalizeBase(String(cfg.base || ""));
        return cfg;
      } catch {
        return { ...AI_DEFAULTS };
      }
    };
    const cfg = read();
    baseEl.value = cfg.base;
    modelEl.value = cfg.model;
    keyEl.value = cfg.key;

    // 每次点开 Model 选择器都重新请求 GET /models，模型名不写死。
    let menuOpen = false;
    let fetchSeq = 0;
    const closeMenu = () => {
      if (!menuEl || !pickerEl || !toggleEl) return;
      menuEl.hidden = true;
      menuOpen = false;
      pickerEl.classList.remove("is-open");
      toggleEl.setAttribute("aria-expanded", "false");
    };
    const notice = (text: string) => {
      if (!menuEl) return;
      const item = document.createElement("li");
      item.className = "is-muted";
      item.textContent = text;
      menuEl.replaceChildren(item);
    };
    const openMenu = async () => {
      if (!menuEl || !pickerEl || !toggleEl) return;
      if (!menuOpen) {
        menuEl.hidden = false;
        menuOpen = true;
        pickerEl.classList.add("is-open");
        toggleEl.setAttribute("aria-expanded", "true");
      }
      const key = keyEl.value.trim();
      if (!key) {
        notice("先填 API Key");
        return;
      }
      const seq = ++fetchSeq;
      notice("获取中…");
      try {
        if (!(await ensureHostPermission(baseEl.value))) {
          notice("需要授权该域名才能拉取模型");
          return;
        }
        const res = await fetch(`${normalizeBase(baseEl.value)}/models`, {
          headers: { authorization: `Bearer ${key}` },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { data?: Array<{ id?: string }> };
        const ids = (data.data ?? []).map((item) => item?.id).filter((id): id is string => Boolean(id));
        if (seq !== fetchSeq) return;
        if (!ids.length) {
          notice("没有可用模型");
          return;
        }
        menuEl.replaceChildren();
        for (const id of ids) {
          const item = document.createElement("li");
          item.setAttribute("role", "option");
          item.setAttribute("aria-selected", String(id === modelEl.value.trim()));
          item.textContent = id;
          item.addEventListener("click", () => {
            modelEl.value = id;
            closeMenu();
            modelEl.focus();
            queueAiSave();
          });
          menuEl.append(item);
        }
      } catch {
        if (seq !== fetchSeq) return;
        notice("获取失败，可直接填写模型名");
      }
    };
    toggleEl?.addEventListener("click", (event) => {
      event.stopPropagation();
      // 再点一次同一个按钮 = 收起。
      if (menuOpen) {
        closeMenu();
        return;
      }
      void openMenu();
    });
    modelEl.addEventListener("click", (event) => {
      event.stopPropagation();
      void openMenu();
    });
    document.addEventListener("click", (event) => {
      if (!menuOpen) return;
      if (pickerEl && event.target instanceof Node && pickerEl.contains(event.target)) return;
      closeMenu();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menuOpen) closeMenu();
    });

    // 接口配置也随改随存：输入停下 450ms 落盘，不再需要保存按钮。
    let aiTimer = 0;
    const persistAi = () => {
      window.clearTimeout(aiTimer);
      aiTimer = 0;
      const next = {
        base: normalizeBase(baseEl.value),
        model: modelEl.value.trim(),
        key: keyEl.value.trim(),
      };
      localStorage.setItem(AI_KEY, JSON.stringify(next));
      if (stateEl) {
        const savedText = pick("已自动保存", "Saved");
        stateEl.textContent = savedText;
        window.setTimeout(() => {
          if (stateEl.textContent === savedText) stateEl.textContent = "";
        }, 1200);
      }
    };
    const queueAiSave = () => {
      window.clearTimeout(aiTimer);
      aiTimer = window.setTimeout(persistAi, 450);
    };
    for (const el of [baseEl, modelEl, keyEl]) {
      el.addEventListener("input", queueAiSave);
      el.addEventListener("change", queueAiSave);
    }
    // 点一下地址栏就申请该域名的可选权限（需要用户手势，不能自动弹）。
    for (const el of [baseEl, keyEl]) {
      el.addEventListener("click", () => {
        void ensureHostPermission(baseEl.value);
      });
    }
    // 测试连接 / 清除 Key（结果只显示在旁边的一行小字里，不回显 Key）
    const testBtn = document.getElementById("ai-test") as HTMLButtonElement | null;
    const clearBtn = document.getElementById("ai-clear") as HTMLButtonElement | null;
    const testState = document.getElementById("ai-test-state");
    const say = (zh: string, en: string) => {
      if (testState) testState.textContent = pick(zh, en);
    };
    testBtn?.addEventListener("click", async () => {
      const key = keyEl.value.trim();
      if (!key) {
        say("先填 API Key", "Add an API key first");
        return;
      }
      testBtn.disabled = true;
      say("测试中…", "Testing…");
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 8000);
      try {
        if (!(await ensureHostPermission(baseEl.value))) {
          say("需要授权该域名", "Host permission required");
          return;
        }
        const res = await fetch(`${normalizeBase(baseEl.value)}/models`, {
          headers: { authorization: `Bearer ${key}` },
          signal: ctrl.signal,
        });
        if (!res.ok) {
          say(`连接失败 · HTTP ${res.status}`, `Failed · HTTP ${res.status}`);
          return;
        }
        const data = (await res.json()) as { data?: Array<{ id?: string }> };
        const count = (data.data ?? []).filter((item) => item?.id).length;
        say(
          count ? `连接成功 · ${count} 个模型` : "连接成功",
          count ? `Connected · ${count} models` : "Connected",
        );
      } catch (error) {
        const aborted = error instanceof DOMException && error.name === "AbortError";
        say(aborted ? "连接超时" : "连接失败", aborted ? "Timed out" : "Failed");
      } finally {
        window.clearTimeout(timer);
        testBtn.disabled = false;
      }
    });
    clearBtn?.addEventListener("click", () => {
      keyEl.value = "";
      persistAi();
      say("已清除 Key", "Key cleared");
    });

    window.addEventListener("beforeunload", () => {
      if (aiTimer) persistAi();
    });
  }
}
