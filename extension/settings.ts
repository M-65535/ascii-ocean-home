/**
 * Settings shared by the options page and (via theme.js) the new tab page.
 * Kept in localStorage on the extension origin, so both pages see the same values.
 */
export type ThemePref = "auto" | "light" | "dark";
export type AvoidMode = 0 | 1 | 2;
export type EngineId = "baidu" | "google" | "so" | "bing" | "quark" | "github" | "yandex" | "sogou";

/** 用户自定义的搜索引擎。id 只在本地用，选中值写成 `custom:<id>`。 */
export interface CustomEngine {
  id: string;
  name: string;
  /** 搜索地址模板，`%s` 会被替换成编码后的关键词。 */
  url: string;
}

/** 收藏夹里的一条快捷入口。 */
export interface QuickLink {
  id: string;
  name: string;
  /** 只允许 http(s)，保存前会规范化。 */
  url: string;
}

export const CUSTOM_PREFIX = "custom:";
/** 色系：换的是整族色，不是某个具体色值。 */
export type PaletteId = "blue" | "teal" | "violet" | "amber" | "green" | "rose" | "custom";

export const PALETTE_LABELS: Record<PaletteId, string> = {
  blue: "蓝",
  teal: "青",
  violet: "紫",
  amber: "琥珀",
  green: "绿",
  rose: "玫",
  custom: "自定义",
};

/**
 * Preset names are English on every surface (menu, chip, options page) so the
 * engine picker reads the same in both places. A custom engine keeps the name
 * its author typed — Chinese stays Chinese, which is also what makes the
 * presets read as presets.
 */
export const ENGINE_LABELS: Record<EngineId, string> = {
  baidu: "Baidu",
  google: "Google",
  so: "360",
  bing: "Bing",
  quark: "Quark",
  github: "GitHub",
  yandex: "Yandex",
  sogou: "Sogou",
};

/** 英文字体组合。default 仍然是「本机 Anthropic 优先」。 */
export const FONT_PAIR_IDS = ["default", "instrument", "inter", "public", "geist", "system"] as const;
export type FontPairId = (typeof FONT_PAIR_IDS)[number];

export const CHINESE_FONT_IDS = ["auto", "harmonyos", "noto", "yahei", "simsun"] as const;
export type ChineseFontId = (typeof CHINESE_FONT_IDS)[number];

export const LANG_IDS = ["auto", "zh", "en"] as const;
export type LangId = (typeof LANG_IDS)[number];

export const FONT_PAIR_LABELS: Record<FontPairId, string> = {
  default: "默认（本机 Anthropic 优先）",
  instrument: "Instrument Sans + Literata",
  inter: "Inter + Source Serif 4",
  public: "Public Sans + Newsreader",
  geist: "Geist + Literata",
  system: "系统字体",
};

export const CHINESE_FONT_LABELS: Record<ChineseFontId, string> = {
  auto: "默认（HarmonyOS → Noto → 雅黑）",
  harmonyos: "HarmonyOS Sans SC",
  noto: "Noto Sans SC / Noto Serif SC",
  yahei: "微软雅黑",
  simsun: "宋体",
};

export const LANG_LABELS: Record<LangId, string> = {
  auto: "自动",
  zh: "中文",
  en: "English",
};

export interface SharkSettings {
  theme: ThemePref;
  /** Target cell width in CSS px; smaller = finer ASCII grid. */
  cell: number;
  grid: boolean;
  /** Drawing rate for the ocean: 30 / 45 / 60 fps. Simulation stays 60 Hz. */
  fps: number;
  /** 搜索 ⇄ 收藏夹的切换动画；random = 每次随机。 */
  switchAnim: SwitchAnim;
  /** 刷新后小字的出场特效；random = 每次随机。 */
  textFx: TextFx;
  speed: number;
  avoid: AvoidMode;
  /** 选中项：预设 id，或 `custom:<id>`。 */
  engine: string;
  /** 用户添加的搜索引擎（可删；预设不可删）。 */
  customEngines: CustomEngine[];
  /** 引擎显示顺序：预设 id 或 `custom:<id>`。拖动排序后存这里。 */
  engineOrder: string[];
  /** 收藏夹（首页快捷入口），最多 QUICK_LINKS_MAX 条。 */
  quickLinks: QuickLink[];
  /** Opacity of a shark at the page edge, 0–1. It ramps back to 1 inward. */
  alpha: number;
  /**
   * One fill opacity for the whole interface (search field and every glass
   * button), 0–1. The buttons borrow the field's recipe, so a second slider
   * only made them drift apart.
   */
  glassAlpha: number;
  /**
   * How hard the glass bends its backdrop at the edge, as a multiple of each
   * surface's built-in depth. 1 = the tuned look, 0 = no bend at all.
   */
  lensGain: number;
  /** How many recent searches the field shows; 0 turns the list off. */
  historyLimit: number;
  /** 整体色系：玻璃、描边、光晕、选中色一起换。 */
  palette: PaletteId;
  /** palette 为 custom 时使用的强调色（#rrggbb）。 */
  customColor: string;
  /** 自定义提示语（可增删）。 */
  hintCustom: string[];
  /** 被取消勾选的提示语文本（内置和自定义都可能在里面）。 */
  hintHidden: string[];
  /** 随机播放：在勾选中的提示语里随机取；只剩一条时就等于固定。 */
  hintRandom: boolean;
  /** 收藏夹模式的大字：自定义 / 取消勾选 / 随机，与搜索提示语同一套规则。 */
  quickHintCustom: string[];
  quickHintHidden: string[];
  quickHintRandom: boolean;
  /** Blue glow around the page frame (same light as the composer). */
  frameGlow: boolean;
  /** 天气卡片固定显示的城市；留空 = 按 IP 定位的当前城市。 */
  weatherCity: string;
  /** 天气卡片语言：城市名、星期与详情都用这一种。 */
  weatherLang: "zh" | "en";
  volume: number;
  leave: number;
  same: number;
  /** Base shark length as a fraction of the viewport's short side. */
  shark: number;
  /** Five spawn weights: juvenile, young, adult, old, mega. */
  stages: number[];
  /** Eleven species weights, in CHART_KINDS order. */
  species: number[];
  /** 英文字体组合：default = 本机 Anthropic 优先，其余为随包 OFL 字体。 */
  fontPair: FontPairId;
  /** 中文字体；只使用系统已安装的字体。 */
  fontChinese: ChineseFontId;
  /** 主页（新标签页）语言；默认英文。 */
  langHome: LangId;
  /** 设置页语言；默认中文（英文界面翻译后续再做）。 */
  langOptions: LangId;
  /** 开发者选项：是否在首页右下角显示 seed 输入框。 */
  showSeed: boolean;
  /** 首页右上角天气卡片；关闭后不联网也不再显示。 */
  showWeather: boolean;
  /** 天气是否已获得用户同意（同意前不做任何 IP 定位请求）。 */
  weatherConsent: boolean;
  /** 右下角明暗切换圆钮；关闭后隐藏（主题仍按设置走）。 */
  showThemeToggle: boolean;
  /** 搜索框里的「AI search」入口；关闭后整块 AI 帮搜不出现。 */
  showAiSearch: boolean;
  /** 快捷入口图标：彩色图标是否也向主题色靠。默认保留品牌原色。 */
  iconTint: "native" | "accent";
  /** 以图搜图：搜狗识图。默认关闭，需用户在设置页同意第三方条款后开启。 */
  imageSogou: boolean;
  /** 以图搜图：Yandex 识图。默认关闭。 */
  imageYandex: boolean;
  /** 开发者选项：固定种子；留空 = 每次随机。 */
  seedFixed: string;
  /** 开发者选项：用户保存的种子（纯自定义，无预设）。 */
  seedSaved: string[];
}

/** 内置提示语：不可删除，只能取消勾选。 */
export const BUILTIN_HINTS = [
  "What are you looking for?",
  "What's on your mind?",
  "Where shall we start?",
  "What are you curious about?",
  "Ask me anything.",
  "What can I help you with?",
];

/** 收藏夹模式的内置大字；同样可取消勾选、可追加自定义。 */
export const BUILTIN_QUICK_HINTS = [
  "Where to?",
  "Jump back in",
  "Pick up where you left off",
  "Your shortcuts",
  "Quick access",
  "Back to it",
];

/** 中文界面的内置提示语；与英文池分开，切换语言时直接换池。 */
export const BUILTIN_HINTS_ZH = [
  "今天想找点什么？",
  "你在想什么？",
  "从哪里开始？",
  "你对什么好奇？",
  "想搜什么都可以。",
  "有什么可以帮你？",
];

/** 中文界面的收藏夹内置大字。 */
export const BUILTIN_QUICK_HINTS_ZH = [
  "想去哪？",
  "接着上次",
  "从这里继续",
  "你的快捷入口",
  "快速打开",
  "回到这里",
];

export const SETTINGS_KEY = "ascii-ocean-home:settings";

/** 最近搜索记录（新标签页搜索框里那条下拉列表）。 */
export const HISTORY_KEY = "ascii-ocean-home:history";

/** Allowed drawing rates for the ocean (the simulation itself is fixed 60 Hz). */
export const FRAME_RATES = [30, 45, 60];

/** 收藏夹最多条目数。 */
export const QUICK_LINKS_MAX = 24;

/** 搜索 ⇄ 收藏夹的切换动画（3D Flip 已排除）。 */
export const SWITCH_ANIMS = ["scale", "flip", "vt", "vt-morph"] as const;
export type SwitchAnimId = (typeof SWITCH_ANIMS)[number];
export type SwitchAnim = "random" | SwitchAnimId;
/** 刷新后 eyebrow / kbd 两行小字的出场特效。 */
export const TEXT_FX = ["slash", "split", "fade", "blur", "decrypt", "type", "shine", "slide", "glitch"] as const;
export type TextFxId = (typeof TEXT_FX)[number];
export type TextFx = "random" | TextFxId;
export const TEXT_FX_LABELS: Record<TextFxId, string> = {
  slash: "斜刷",
  split: "逐字",
  fade: "逐字淡入",
  blur: "模糊聚焦",
  decrypt: "解码",
  type: "打字机",
  shine: "光泽",
  slide: "滑动",
  glitch: "故障",
};

export const SWITCH_ANIM_LABELS: Record<SwitchAnimId, string> = {
  scale: "缩放模糊",
  flip: "3D 翻转",
  vt: "交叉淡化",
  "vt-morph": "共享元素",
};

export const DEFAULT_SETTINGS: SharkSettings = {
  theme: "auto",
  cell: 8,
  grid: true,
  fps: 30,
  switchAnim: "scale",
  textFx: "split",
  speed: 1.12,
  avoid: 1,
  engine: "bing",
  customEngines: [],
  /** 启用的预设引擎（顺序）；未列出的预设不会出现在首页。 */
  engineOrder: ["bing", "baidu", "google"],
  quickLinks: [],
  alpha: 0.25,
  glassAlpha: 0.03,
  lensGain: 1.5,
  historyLimit: 15,
  palette: "blue",
  customColor: "#2f63d0",
  hintCustom: [],
  hintHidden: [],
  hintRandom: true,
  quickHintCustom: [],
  quickHintHidden: [],
  quickHintRandom: true,
  frameGlow: false,
  weatherCity: "",
  weatherLang: "zh",
  volume: 20,
  leave: 0.5,
  same: 2,
  shark: 0.44,
  stages: [0.7, 1, 1.2, 1, 0.3],
  species: [2.5, 2.5, 1, 1, 1, 1, 1, 0.5, 2, 1, 1, 1, 1],
  fontPair: "default",
  fontChinese: "auto",
  langHome: "en",
  langOptions: "zh",
  showSeed: false,
  showWeather: true,
  weatherConsent: false,
  showThemeToggle: true,
  showAiSearch: true,
  iconTint: "native",
  imageSogou: false,
  imageYandex: false,
  seedFixed: "",
  seedSaved: [],
};

export const STAGE_LABELS = ["幼体", "亚成体", "成体", "老年", "巨型"];
export const SPECIES_LABELS = [
  "噬人鲨",
  "双髻鲨",
  "鼬鲨",
  "豹纹鲨",
  "尖吻鲭鲨",
  "狐形长尾鲨",
  "铰口鲨",
  "鲸鲨",
  "蝠鲼",
  "魟鱼",
  "锯鲨",
  "鱿鱼",
  "水母",
];

function num(value: unknown, fallback: number, lo: number, hi: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

function int(value: unknown, fallback: number, lo: number, hi: number) {
  return Math.round(num(value, fallback, lo, hi));
}

function weights(
  value: unknown,
  fallback: number[],
  lo: number,
  hi: number,
): number[] {
  if (!Array.isArray(value)) return [...fallback];
  // A saved list from an older build is shorter (species get added). Keep the
  // values it does have and fill the new slots from the defaults, rather than
  // throwing the whole mix away.
  const out = fallback.map((f, i) => num(value[i], f, lo, hi));
  return out.reduce((a, b) => a + b, 0) > 0 ? out : [...fallback];
}

/** 自定义引擎：名字非空、地址必须是 http(s) 且含 %s。最多 12 条。 */
function customEngines(value: unknown): CustomEngine[] {
  if (!Array.isArray(value)) return [];
  const out: CustomEngine[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 24) : "";
    const url = typeof item.url === "string" ? item.url.trim() : "";
    if (!name || !/^https?:\/\//i.test(url) || !url.includes("%s")) continue;
    let id = typeof item.id === "string" && item.id ? item.id.slice(0, 24) : "";
    if (!id || seen.has(id)) id = `c${out.length}${Date.now().toString(36)}`;
    seen.add(id);
    out.push({ id, name, url: url.slice(0, 400) });
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * 收藏网址的唯一规范化入口：裸域名补 https://，只保留 http(s)，截断 400。
 * 写入（首页表单）和读取（normalizeSettings）都走这里，避免两套规则走样。
 */
export function normalizeQuickUrl(raw: string): string | null {
  let text = raw.trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href.slice(0, 400);
  } catch {
    return null;
  }
}

/**
 * 收藏夹：名称非空、地址必须合法（见 normalizeQuickUrl）；
 * 按规范化后的 URL 去重，最多 QUICK_LINKS_MAX 条。
 */
function cleanQuickLinks(value: unknown): QuickLink[] {
  if (!Array.isArray(value)) return [];
  const out: QuickLink[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 24) : "";
    const href = normalizeQuickUrl(typeof item.url === "string" ? item.url : "");
    if (!name || !href) continue;
    if (seen.has(href)) continue;
    seen.add(href);
    let id = typeof item.id === "string" && item.id ? item.id.slice(0, 24) : "";
    if (!id) id = `q${out.length}${Date.now().toString(36)}`;
    out.push({ id, name, url: href });
    if (out.length >= QUICK_LINKS_MAX) break;
  }
  return out;
}

/** 去掉空白、截断长度、去重后的字符串列表。 */
function strList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== "string") continue;
    const text = v.trim().slice(0, 60);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

/** Merge a partial / stale stored object over the defaults. */
export function normalizeSettings(raw: unknown): SharkSettings {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const theme: ThemePref =
    src.theme === "light" || src.theme === "dark" || src.theme === "auto"
      ? src.theme
      : DEFAULT_SETTINGS.theme;

  // 引擎顺序表就是「启用的引擎」：预设可以关掉，自定义始终追加在末尾。
  const engineCustom = customEngines(src.customEngines);
  const engineOrder = orderedEngineIds(strList(src.engineOrder, 40), engineCustom);
  if (engineOrder.length === 0) engineOrder.push(...DEFAULT_SETTINGS.engineOrder);
  const enginePick =
    typeof src.engine === "string" && engineOrder.includes(src.engine)
      ? src.engine
      : engineOrder[0];

  return {
    theme,
    cell: num(src.cell, DEFAULT_SETTINGS.cell, 5, 14),
    grid: src.grid === undefined ? DEFAULT_SETTINGS.grid : Boolean(src.grid),
    fps: FRAME_RATES.includes(Number(src.fps)) ? Number(src.fps) : DEFAULT_SETTINGS.fps,
    switchAnim:
      src.switchAnim === "random" || SWITCH_ANIMS.includes(src.switchAnim as SwitchAnimId)
        ? (src.switchAnim as SwitchAnim)
        : DEFAULT_SETTINGS.switchAnim,
    textFx:
      src.textFx === "random" || TEXT_FX.includes(src.textFx as TextFxId)
        ? (src.textFx as TextFx)
        : DEFAULT_SETTINGS.textFx,
    speed: num(src.speed, DEFAULT_SETTINGS.speed, 0.4, 2.5),
    avoid: int(src.avoid, DEFAULT_SETTINGS.avoid, 0, 2) as AvoidMode,
    engine: enginePick,
    customEngines: engineCustom,
    engineOrder,
    quickLinks: cleanQuickLinks(src.quickLinks),
    alpha: num(src.alpha, DEFAULT_SETTINGS.alpha, 0, 1),
    glassAlpha: num(src.glassAlpha, DEFAULT_SETTINGS.glassAlpha, 0, 1),
    lensGain: num(src.lensGain, DEFAULT_SETTINGS.lensGain, 0, 2.5),
    historyLimit: int(src.historyLimit, DEFAULT_SETTINGS.historyLimit, 0, 20),
    palette:
      typeof src.palette === "string" && src.palette in PALETTE_LABELS
        ? (src.palette as PaletteId)
        : DEFAULT_SETTINGS.palette,
    customColor:
      typeof src.customColor === "string" && /^#[0-9a-f]{6}$/i.test(src.customColor)
        ? src.customColor.toLowerCase()
        : DEFAULT_SETTINGS.customColor,
    hintCustom: strList(src.hintCustom, 40),
    hintHidden: strList(src.hintHidden, 80),
    hintRandom:
      src.hintRandom === undefined ? DEFAULT_SETTINGS.hintRandom : Boolean(src.hintRandom),
    quickHintCustom: strList(src.quickHintCustom, 40),
    quickHintHidden: strList(src.quickHintHidden, 80),
    quickHintRandom:
      src.quickHintRandom === undefined
        ? DEFAULT_SETTINGS.quickHintRandom
        : Boolean(src.quickHintRandom),
    frameGlow:
      src.frameGlow === undefined ? DEFAULT_SETTINGS.frameGlow : Boolean(src.frameGlow),
    weatherCity:
      typeof src.weatherCity === "string"
        ? src.weatherCity.trim().slice(0, 40)
        : DEFAULT_SETTINGS.weatherCity,
    weatherLang: src.weatherLang === "en" ? "en" : "zh",
    volume: num(src.volume, DEFAULT_SETTINGS.volume, 6, 40),
    leave: num(src.leave, DEFAULT_SETTINGS.leave, 0, 1),
    same: int(src.same, DEFAULT_SETTINGS.same, 1, 5),
    shark: num(src.shark, DEFAULT_SETTINGS.shark, 0.2, 0.8),
    stages: weights(src.stages, DEFAULT_SETTINGS.stages, 0, 5),
    species: weights(src.species, DEFAULT_SETTINGS.species, 0, 10),
    fontPair: FONT_PAIR_IDS.includes(src.fontPair as FontPairId)
      ? (src.fontPair as FontPairId)
      : DEFAULT_SETTINGS.fontPair,
    fontChinese: CHINESE_FONT_IDS.includes(src.fontChinese as ChineseFontId)
      ? (src.fontChinese as ChineseFontId)
      : DEFAULT_SETTINGS.fontChinese,
    showSeed: src.showSeed === undefined ? DEFAULT_SETTINGS.showSeed : Boolean(src.showSeed),
    showWeather:
      src.showWeather === undefined ? DEFAULT_SETTINGS.showWeather : Boolean(src.showWeather),
    weatherConsent:
      src.weatherConsent === undefined
        ? DEFAULT_SETTINGS.weatherConsent
        : Boolean(src.weatherConsent),
    showThemeToggle:
      src.showThemeToggle === undefined
        ? DEFAULT_SETTINGS.showThemeToggle
        : Boolean(src.showThemeToggle),
    showAiSearch:
      src.showAiSearch === undefined
        ? DEFAULT_SETTINGS.showAiSearch
        : Boolean(src.showAiSearch),
    iconTint: src.iconTint === "accent" ? "accent" : DEFAULT_SETTINGS.iconTint,
    imageSogou: src.imageSogou === undefined ? DEFAULT_SETTINGS.imageSogou : Boolean(src.imageSogou),
    imageYandex:
      src.imageYandex === undefined ? DEFAULT_SETTINGS.imageYandex : Boolean(src.imageYandex),
    seedFixed:
      typeof src.seedFixed === "string" ? src.seedFixed.trim().slice(0, 40) : DEFAULT_SETTINGS.seedFixed,
    seedSaved: strList(src.seedSaved, 12),
    langHome: LANG_IDS.includes(src.langHome as LangId)
      ? (src.langHome as LangId)
      : src.lang === "zh" || src.lang === "en"
        ? (src.lang as LangId)
        : DEFAULT_SETTINGS.langHome,
    langOptions: LANG_IDS.includes(src.langOptions as LangId)
      ? (src.langOptions as LangId)
      : DEFAULT_SETTINGS.langOptions,
  };
}

const FONT_PAIR_STACKS: Record<FontPairId, { sans: string; serif: string }> = {
  default: { sans: '"ASCII Sans", "ASCII Sans Fallback"', serif: '"ASCII Serif", "ASCII Serif Fallback"' },
  instrument: { sans: '"ASCII Sans Fallback"', serif: '"ASCII Serif Fallback"' },
  inter: { sans: '"Inter"', serif: '"Source Serif 4"' },
  public: { sans: '"Public Sans"', serif: '"Newsreader"' },
  geist: { sans: '"Geist"', serif: '"ASCII Serif Fallback"' },
  system: { sans: 'system-ui, -apple-system, "Segoe UI"', serif: 'Georgia, "Times New Roman"' },
};

const CHINESE_STACKS: Record<ChineseFontId, { sans: string; serif: string }> = {
  auto: {
    sans: '"HarmonyOS Sans SC", "Noto Sans SC", "Microsoft YaHei"',
    serif: '"Noto Serif SC", "Songti SC", SimSun',
  },
  harmonyos: { sans: '"HarmonyOS Sans SC"', serif: '"HarmonyOS Sans SC"' },
  noto: { sans: '"Noto Sans SC"', serif: '"Noto Serif SC"' },
  yahei: { sans: '"Microsoft YaHei"', serif: '"Microsoft YaHei"' },
  simsun: { sans: '"SimSun"', serif: '"SimSun"' },
};

/** 把当前设置翻译成两条完整的 CSS 字体栈。 */
export function fontStacks(settings: SharkSettings): { sans: string; serif: string } {
  const pair = FONT_PAIR_STACKS[settings.fontPair] ?? FONT_PAIR_STACKS.default;
  const cn = CHINESE_STACKS[settings.fontChinese] ?? CHINESE_STACKS.auto;
  return {
    sans: `${pair.sans}, ${cn.sans}, system-ui, sans-serif`,
    serif: `${pair.serif}, ${cn.serif}, Georgia, serif`,
  };
}

/** auto 跟随浏览器语言；显式选择时直接用。 */
export function resolveLang(lang: LangId): "zh" | "en" {
  if (lang === "zh" || lang === "en") return lang;
  const nav = typeof navigator !== "undefined" ? navigator.language : "en";
  return nav.toLowerCase().startsWith("zh") ? "zh" : "en";
}

export function loadSettings(): SharkSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return normalizeSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeSettings(null);
  }
}

export function saveSettings(raw: unknown): SharkSettings {
  const settings = normalizeSettings(raw);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable in locked-down profiles; the page still works.
  }
  return settings;
}

/**
 * Named stops for the continuous parameters. The stored value is still a plain
 * number (so old settings keep working); the UI just edits it a step at a time.
 * 高级设置 lets you type an exact value that falls between two stops.
 */
export interface LevelStop {
  name: string;
  value: number;
}

export const LEVELS: Record<string, LevelStop[]> = {
  fps: [
    { name: "30", value: 30 },
    { name: "45", value: 45 },
    { name: "60", value: 60 },
  ],
  glassAlpha: [
    { name: "全透", value: 0 },
    { name: "极淡", value: 0.03 },
    { name: "薄雾", value: 0.08 },
    { name: "磨砂", value: 0.15 },
    { name: "厚重", value: 0.25 },
    { name: "实色", value: 0.4 },
    { name: "全不透", value: 1 },
  ],
  lensGain: [
    { name: "关闭", value: 0 },
    { name: "轻微", value: 0.5 },
    { name: "标准", value: 1 },
    { name: "明显", value: 1.5 },
    { name: "强烈", value: 2 },
    { name: "极强", value: 2.5 },
  ],
  speed: [
    { name: "很慢", value: 0.5 },
    { name: "慢", value: 0.75 },
    { name: "标准", value: 1 },
    { name: "快", value: 1.25 },
    { name: "很快", value: 1.5 },
    { name: "极快", value: 2 },
  ],
  alpha: [
    { name: "全隐", value: 0 },
    { name: "轻隐", value: 0.15 },
    { name: "标准", value: 0.25 },
    { name: "半显", value: 0.4 },
    { name: "偏实", value: 0.6 },
    { name: "不淡出", value: 1 },
  ],
  shark: [
    { name: "很小", value: 0.25 },
    { name: "小", value: 0.35 },
    { name: "标准", value: 0.45 },
    { name: "大", value: 0.55 },
    { name: "很大", value: 0.65 },
    { name: "巨大", value: 0.75 },
  ],
  leave: [
    { name: "从不", value: 0 },
    { name: "较少", value: 0.25 },
    { name: "标准", value: 0.5 },
    { name: "较多", value: 0.75 },
    { name: "频繁", value: 1 },
  ],
};

/**
 * 把保存的顺序整理成「启用的引擎」：未知项丢掉、去重。
 * 预设和自定义一视同仁——不在表里就是用户关掉了，不补回来。
 */
export function orderedEngineIds(order: string[], custom: CustomEngine[]): string[] {
  const all = [...(Object.keys(ENGINE_LABELS) as EngineId[]), ...custom.map((c) => `${CUSTOM_PREFIX}${c.id}`)];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of order) {
    if (all.includes(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Index of the stop closest to `value`. */
export function nearestStop(stops: LevelStop[], value: number): number {
  let best = 0;
  let bestD = Infinity;
  stops.forEach((stop, i) => {
    const d = Math.abs(stop.value - value);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
