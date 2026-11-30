// 共享渲染器在模块求值阶段读取 location.search。
// MV3 扩展页禁止内联脚本，所以这里用同源外部脚本，先于 defer 的模块执行。
const SETTINGS_KEY = "ascii-ocean-home:settings";
// 右下角按钮的临时明暗选择：只在本标签页有效，不写回设置里的 theme。
const THEME_OVERRIDE_KEY = "ascii-ocean-home:theme-override";

// 首帧先别画出大小字：等脚本按打字机/特效逐步显示。
document.documentElement.classList.add("booting");

/** Settings written by options.html; missing / broken storage falls back to defaults. */
function readSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function readThemeOverride() {
  try {
    const value = sessionStorage.getItem(THEME_OVERRIDE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function writeThemeOverride(value) {
  try {
    if (value === "light" || value === "dark") {
      sessionStorage.setItem(THEME_OVERRIDE_KEY, value);
    } else {
      sessionStorage.removeItem(THEME_OVERRIDE_KEY);
    }
  } catch {
    // Storage can be unavailable; the override simply won't survive a reload.
  }
}

const stored = readSettings();
const params = new URLSearchParams(location.search);

// `pref` is the durable preference; `theme` is the resolved value handed to the
// renderer. Writing the resolved value back into `theme` used to make the next
// load treat it as an explicit choice, so the auto listener was never attached.
const VALID_THEME = new Set(["auto", "light", "dark"]);
const urlPref = params.get("pref");
const urlTheme = params.get("theme");
// 设置页的 theme 是唯一 durable 偏好；URL 上的 pref/theme 只作为旧链接的
// 兜底，不能反过来覆盖设置页。
const themePref =
  (stored.theme && VALID_THEME.has(stored.theme) ? stored.theme : null) ??
  (urlPref && VALID_THEME.has(urlPref) ? urlPref : null) ??
  (urlTheme && VALID_THEME.has(urlTheme) ? urlTheme : null) ??
  "auto";
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

/** 当前设置 + 本标签页临时 override + 系统偏好 → 实际要不要暗色。 */
function resolveDark(settings) {
  const pref = settings.theme;
  if (pref === "light" || pref === "dark") return pref === "dark";
  const override = readThemeOverride();
  if (override) return override === "dark";
  return prefersDark.matches;
}

/**
 * 把配色写死到 <html> 上。
 * `:root { color-scheme: light dark }` 让浏览器按「系统偏好」决定首帧底色，
 * 它不认扩展里选的主题——两者不一致时就会闪一帧反色。
 * 这里把 color-scheme 和底色同步成实际解析结果，首帧就是对的。
 */
function applyTheme(settings) {
  const isDark = resolveDark(settings);
  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  applyCustomPalette(settings, isDark);
  applyPaperTint(isDark);
  root.style.colorScheme = isDark ? "dark" : "light";
  root.style.backgroundColor = isDark ? "#000" : "#f2f6fb";
  // 页面自己的渲染器（canvas）听这个事件换调色板，不重载、不重新种子
  window.dispatchEvent(new CustomEvent("ascii-theme", { detail: { dark: isDark } }));
  return isDark;
}

const dark = resolveDark(stored);

// ?bare=1 — the battlefield: only the cell grid and the animals stay on screen,
// with a single species switch at the bottom. Everything else is dropped.
const bareMode = params.get("bare") === "1";
document.documentElement.classList.toggle("bare", bareMode);
if (bareMode) {
  // Still water: no小杂鱼 under the battlefield's single-species view.
  params.set("fish", "0");
  // An unset mix starts on the squid, the animal this view exists for.
  if (!params.has("species")) params.set("species", "0,0,0,0,0,0,0,0,0,0,0,1,0");
}

// One UI opacity for the whole interface: the composer owns the recipe and
// every glass button reuses it, so --button-a is simply --glass-a. (Two
// sliders let the buttons drift into a different material.)
function applyGlass(settings) {
  // 0 is a legitimate value now (fully transparent fill), so don't use `||`.
  const rawGlass = Number(settings.glassAlpha);
  const glassA = Number.isFinite(rawGlass) ? Math.max(0, Math.min(1, rawGlass)) : 0.03;
  document.documentElement.style.setProperty("--glass-a", String(glassA));
  document.documentElement.style.setProperty("--button-a", String(glassA));
}

/** 把 #rrggbb / rgb() 统一成三元组。 */
function parseColor(raw) {
  const hex = String(raw || "").trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = String(raw || "").match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/**
 * 首页底纸不是纯白：按当前强调色轻微着色，让整页和海面是同一族颜色。
 * 只在 light/dark 之间取浅/深两个基准，色相跟着 --sel 走。
 */
function applyPaperTint(isDark) {
  const root = document.documentElement;
  const accent = parseColor(getComputedStyle(root).getPropertyValue("--sel"));
  if (!accent) return;
  const base = isDark ? [0, 0, 0] : [242, 246, 251];
  const t = isDark ? 0.1 : 0.06;
  const mixed = base.map((v, i) => Math.round(v + (accent[i] - v) * t));
  root.style.setProperty("--paper", `rgb(${mixed.join(", ")})`);
  // 画布四周的白色过渡始终是纯白（暗色纯黑），不跟着底纸偏色
  root.style.setProperty("--edge", isDark ? "0, 0, 0" : "255, 255, 255");
}

// 色系挂成 data-palette，样式表里按属性覆盖整族颜色变量。
function applyPalette(settings) {
  const root = document.documentElement;
  const p = settings.palette;
  if (typeof p === "string" && p !== "blue" && p !== "custom") root.dataset.palette = p;
  else root.removeAttribute("data-palette");
}

/** 自定义色系：从 #rrggbb 派生整族颜色变量，和预设走同一批变量名。 */
const CUSTOM_VARS = [
  "--glow", "--sel", "--glass-rgb", "--glass-deep-rgb",
  "--rim-line", "--spec", "--switch-sun", "--switch-bg", "--switch-bg-deep",
];
function applyCustomPalette(settings, isDark) {
  const root = document.documentElement;
  const hex = String(settings.customColor || "");
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (settings.palette !== "custom" || !m) {
    for (const name of CUSTOM_VARS) root.style.removeProperty(name);
    return;
  }
  const c = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const triple = (v) => `${v[0]} ${v[1]} ${v[2]}`;
  const rgb = (v) => `${v[0]}, ${v[1]}, ${v[2]}`;
  const glass = isDark ? mix([18, 22, 28], c, 0.14) : mix([255, 255, 255], c, 0.1);
  const deep = isDark ? mix([12, 16, 22], c, 0.2) : mix([255, 255, 255], c, 0.22);
  const sel = isDark ? mix(c, [255, 255, 255], 0.38) : mix(c, [10, 10, 10], 0.25);
  root.style.setProperty("--glow", rgb(c));
  root.style.setProperty("--sel", `rgb(${rgb(sel)})`);
  root.style.setProperty("--glass-rgb", triple(glass));
  root.style.setProperty("--glass-deep-rgb", triple(deep));
  root.style.setProperty("--rim-line", `rgba(${rgb(c)}, ${isDark ? 0.26 : 0.55})`);
  root.style.setProperty("--spec", `rgba(${rgb(c)}, ${isDark ? 0.45 : 0.95})`);
  root.style.setProperty("--switch-sun", `rgb(${rgb(sel)})`);
  root.style.setProperty("--switch-bg", triple(glass));
  root.style.setProperty("--switch-bg-deep", triple(deep));
}

// The page-frame glow is a class so the stylesheet keeps the actual light.
function applyFrameGlow(settings) {
  // 默认关闭：只有明确存过 true 才点亮。
  const on = settings.frameGlow === true;
  document.documentElement.classList.toggle("frame-glow-on", on);
}

function applyAppearance(settings) {
  // Palette classes and glass variables must be in place before the
  // ascii-theme event: renderer listeners read --glass-rgb / --switch-sun
  // from computed style in that event.
  applyPalette(settings);
  applyGlass(settings);
  applyFrameGlow(settings);
  applyTheme(settings);
}
applyAppearance(stored);
// 脚本在 <style> 之前执行：首帧的 --sel 还读不到，等样式解析完再涂一次底色。
if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    () => applyAppearance(readSettings()),
    { once: true },
  );
}

/**
 * 首页右下角明暗开关用：只在设置页主题为 auto 时，写一个本标签页的临时
 * override（sessionStorage），不修改 durable 的 theme 设置。
 * 设置页选了浅色/暗色时，开关由设置页固定，这里直接返回。
 */
function setThemeOverride(pref) {
  const settings = readSettings();
  const durable = settings.theme === "light" || settings.theme === "dark" ? settings.theme : "auto";
  if (durable !== "auto" || (pref !== "light" && pref !== "dark")) {
    return resolveDark(settings);
  }
  // 切回系统当前色时清掉 override，回到真正的 auto。
  if ((pref === "dark") === prefersDark.matches) writeThemeOverride(null);
  else writeThemeOverride(pref);
  const isDark = applyTheme(settings);
  const p = new URLSearchParams(window.__asciiSharksParams || location.search);
  // pref 保持 durable 的 auto；只把解析后的 theme 写给渲染器。
  p.set("pref", durable);
  p.set("theme", isDark ? "dark" : "light");
  window.__asciiSharksParams = p.toString();
  return isDark;
}
window.asciiSharksTheme = {
  setPreference: setThemeOverride, // 兼容旧调用；语义已改为临时 override
  setOverride: setThemeOverride,
  isDark: () => document.documentElement.classList.contains("dark"),
  isAuto: () => {
    const theme = readSettings().theme;
    return theme !== "light" && theme !== "dark";
  },
};

// Options opens in another tab; applying here makes the controls live.
let lastThemePref = stored.theme === "light" || stored.theme === "dark" ? stored.theme : "auto";
window.addEventListener("storage", (event) => {
  if (event.key !== SETTINGS_KEY) return;
  const next = readSettings();
  const nextTheme = next.theme === "light" || next.theme === "dark" ? next.theme : "auto";
  // 设置页改了主题偏好（含从 auto 切到明确值）：清掉临时 override。
  if (nextTheme !== lastThemePref) {
    lastThemePref = nextTheme;
    writeThemeOverride(null);
  }
  applyAppearance(next);
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) applyAppearance(readSettings());
});

// 页面会把算好的参数写回 URL（?cols=、?fps=…），否则刷新会退回模块默认值。
// 但写回去以后，下次加载就分不清"用户显式指定"和"上次自己算的"——于是改了
// 设置按 F5 看到的还是旧值（只有新开标签页才生效）。用 auto=key1,key2 记住
// 哪些键是自动写入的：标记内的键每次加载都重新从设置计算，没标记的才是显式参数。
const autoKeys = new Set((params.get("auto") ?? "").split(",").filter(Boolean));
const isExplicit = (key) => params.has(key) && !autoKeys.has(key);

// 格子约 cell px：cols 是列数，随视口宽度换算，避免大屏上格子变细。
const cellPx = Math.max(5, Math.min(14, Number(stored.cell) || 8));
// 大屏保护：总格数按面积封顶。光栅化成本与格数成正比（每格都要多次脊柱采样），
// 4K 屏沿用默认 8px 会到 8 万格，实测 2K 就已掉到 22fps；封顶到 1.6 万格
// 保证大屏不会比小屏慢一个数量级。URL 显式给 ?cols= 时仍然优先（参考图/靶场）。
const MAX_CELLS = 16000;
const areaCell = Math.sqrt((innerWidth * innerHeight) / MAX_CELLS);
// 注意：先判断再写回。写回之后 params.has("cols") 就恒为真，再判断会把
// 自己刚写的值当成"显式参数"，刷新时又变回旧值。
const colsExplicit = isExplicit("cols");
const cols = colsExplicit
  ? Number(params.get("cols")) || 124
  : Math.round(innerWidth / Math.max(cellPx, areaCell));

params.set("pref", themePref);
params.set("theme", dark ? "dark" : "light");
params.set("cols", String(Math.max(60, Math.min(2000, Math.round(cols)))));
if (!colsExplicit) autoKeys.add("cols");

if (!isExplicit("grid")) {
  params.set("grid", stored.grid === false ? "0" : "1");
  autoKeys.add("grid");
}

// 这些参数只在选项页里改；URL 显式给的值优先。
for (const key of ["fps", "speed", "avoid", "alpha", "volume", "leave", "same", "shark", "stages", "species"]) {
  if (isExplicit(key)) continue;
  const value = stored[key];
  if (value === undefined || value === null || value === "") {
    // 上次自动写入、但设置里已经没有这个键：删掉，让模块默认值生效。
    if (autoKeys.has(key)) params.delete(key);
    continue;
  }
  params.set(key, Array.isArray(value) ? value.join(",") : String(value));
  autoKeys.add(key);
}

// The extension's default edge fade; the shared renderer defaults to 1 so the
// reference chart and the plain demo stay fully opaque.
if (!params.has("alpha")) {
  params.set("alpha", "0.25");
  autoKeys.add("alpha");
}

if (autoKeys.size) params.set("auto", [...autoKeys].join(","));
else params.delete("auto");

// 不再把参数写回地址栏：用户会在引导 / 预览打开的标签页里看到一长串内部参数
// （?cols=161&grid=1&stages=…）。渲染器、引擎、世界改从这里取同一份值，
// 地址栏保持干净；显式传进来的 ?cols= / ?seed= 仍然原样留在 URL 里。
window.__asciiSharksParams = params.toString();

// 系统主题变化时只换颜色，不重载页面（海面会原地换色，不重新播种）。
// 设置里选了浅色/暗色时，系统变化不该影响我们，但也只是多算一次而已。
prefersDark.addEventListener("change", () => {
  const settings = readSettings();
  if (settings.theme === "light" || settings.theme === "dark") return;
  // 本标签页有临时选择时，先尊重它；否则跟随系统。
  if (readThemeOverride()) return;
  applyAppearance(settings);
});
