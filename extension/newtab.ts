import { OceanEngine, seedFromText } from "../src";
import { initModeSwitch } from "./mode-switch";
import {
  BUILTIN_HINTS,
  BUILTIN_HINTS_ZH,
  BUILTIN_QUICK_HINTS,
  BUILTIN_QUICK_HINTS_ZH,
  CUSTOM_PREFIX,
  DEFAULT_SETTINGS,
  ENGINE_LABELS,
  HISTORY_KEY,
  SPECIES_LABELS,
  SETTINGS_KEY,
  fontStacks,
  loadSettings,
  normalizeQuickUrl,
  orderedEngineIds,
  QUICK_LINKS_MAX,
  resolveLang,
  saveSettings,
  SWITCH_ANIMS,
  TEXT_FX,
  type SwitchAnimId,
  type TextFxId,
  type EngineId,
  type QuickLink,
} from "./settings";

declare global {
  interface Window {
    /** theme.js 暴露给首页右下角明暗开关的同步入口。 */
    asciiSharksTheme?: {
      setPreference(pref: "auto" | "light" | "dark"): boolean;
      setOverride?(pref: "light" | "dark"): boolean;
      isDark(): boolean;
      isAuto?(): boolean;
    };
  }
}

/**
 * 隐藏滚动条后的可滑动提示：数一数还有多少子项没完整露出来，
 * 写进右下角的小胶囊（英文，和页面其余控件一致）。纵向用 ↓，横向用 →。
 * 滚动、尺寸变化、内容重建后由调用方 update() 刷新；文案里的数字会跟着变。
 */
function moreCountFor(
  scroller: HTMLElement | null,
  badge: HTMLElement | null,
  opts: { horizontal?: boolean; place?: () => void } = {},
) {
  const update = () => {
    if (!scroller || !badge) return;
    const box = scroller.getBoundingClientRect();
    let rest = 0;
    for (const item of scroller.children) {
      const r = item.getBoundingClientRect();
      if (opts.horizontal ? r.right > box.right + 2 : r.bottom > box.bottom + 2) rest += 1;
    }
    badge.hidden = rest === 0;
    if (rest > 0) badge.textContent = `${rest} more ${opts.horizontal ? "→" : "↓"}`;
    opts.place?.();
  };
  if (scroller) {
    scroller.addEventListener("scroll", update, { passive: true });
    new ResizeObserver(update).observe(scroller);
  }
  return update;
}

// 物种由世界按权重随机（默认 7 种等概率）；这里只提供体型基准。
// 阶段与数量由世界的刷新规则和屏幕体量决定。
const sharks = Array.from({ length: 4 }, () => ({ kind: "classic" as const, size: 1.0 }));

const canvas = document.querySelector<HTMLCanvasElement>("canvas")!;

/**
 * 海面初始化要几十到几百毫秒：世界播种 + 第一帧光栅化。
 * 这些活如果压在模块求值阶段，浏览器的第一次绘制就被推后，开页时看到的是
 * 它自己的新标签页底图（暗色浏览器主题下就是黑的）。
 * rAF 的回调跑在绘制之前，所以还要再让出一个任务，中间才真的插得进一次绘制。
 */
let engine: OceanEngine | null = null;
requestAnimationFrame(() => {
  setTimeout(() => {
    engine = new OceanEngine(canvas, sharks);
    // ?debug=1 时把引擎挂到 window，录屏/排查时可以读世界状态（截帧脚本用）
    if (new URLSearchParams(location.search).has("debug")) {
      (window as unknown as { __oceanEngine?: OceanEngine }).__oceanEngine = engine;
    }
    // 引擎读的是 URL 上的 theme，万一期间切过主题，这里对齐一次
    engine.setLight(!document.documentElement.classList.contains("dark"));
    syncPalette();
    // 首次引导可能比引擎先出现：创建时补一次暂停，别让模糊层下面的画布空转。
    if (!document.getElementById("guide")?.hidden) engine.pause();
  }, 0);
});

// theme.js 解析出实际配色后广播；这里只换调色板，不重载页面。
/** 从 CSS 变量里读出当前色系的着色（--glass-rgb → [r,g,b]）。 */
function paletteRgb(): [number, number, number] | null {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--glass-rgb")
    .trim();
  const parts = raw.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n));
  return parts.length >= 3 ? [parts[0], parts[1], parts[2]] : null;
}
const syncPalette = () => engine?.setPalette(paletteRgb());

let themeDark = document.documentElement.classList.contains("dark");
let themeFadeEl: HTMLCanvasElement | null = null;
let themeFadeTimer = 0;

/**
 * 主题切换时，先把旧海面按 1× 抓成一张全屏快照盖在画布上，再淡出。
 * 画布只在快照下面按新主题重铺，所以页面背景是渐变的，而不是一刀切。
 * 快照在 .frame / .ui 之下，搜索框和右下角开关不受影响。
 */
function crossfadeThemeBackground() {
  if (document.hidden || !canvas.width || !canvas.height) return;
  if (!themeFadeEl) {
    const el = document.createElement("canvas");
    el.className = "theme-fade";
    el.setAttribute("aria-hidden", "true");
    const frame = document.querySelector(".frame");
    if (frame?.parentNode === document.body) document.body.insertBefore(el, frame);
    else document.body.appendChild(el);
    themeFadeEl = el;
  }
  const w = Math.max(1, Math.round(window.innerWidth));
  const h = Math.max(1, Math.round(window.innerHeight));
  themeFadeEl.width = w;
  themeFadeEl.height = h;
  const g = themeFadeEl.getContext("2d");
  if (g) {
    g.clearRect(0, 0, w, h);
    g.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, w, h);
  }
  themeFadeEl.style.transition = "none";
  themeFadeEl.style.opacity = "1";
  document.documentElement.classList.add("theme-fading");
  void themeFadeEl.offsetWidth;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fadeMs = reduced ? 160 : 660;
  if (themeFadeTimer) window.clearTimeout(themeFadeTimer);
  requestAnimationFrame(() => {
    if (!themeFadeEl) return;
    themeFadeEl.style.transition = "";
    themeFadeEl.style.opacity = "0";
    themeFadeTimer = window.setTimeout(() => {
      themeFadeEl?.remove();
      themeFadeEl = null;
      document.documentElement.classList.remove("theme-fading");
      themeFadeTimer = 0;
    }, fadeMs);
  });
}

// 右下角明暗开关：主题切换走 theme.js 的同步入口；太阳颜色随色系刷新。
const modeSwitchEl = document.querySelector<HTMLElement>("#mode-switch");
const modeSwitch = modeSwitchEl
  ? initModeSwitch(modeSwitchEl, {
      dark: document.documentElement.classList.contains("dark"),
      enabled: loadSettings().theme === "auto",
      // 长方形开关：白天河豚、夜里魔鬼鱼；圆角与 CSS 的 17px 对齐
      motif: "puffer-manta",
      width: 104,
      height: 56,
      radius: 17,
      onChange: (dark) => {
        window.asciiSharksTheme?.setOverride?.(dark ? "dark" : "light");
      },
    })
  : null;

window.addEventListener("ascii-theme", (event) => {
  const detail = (event as CustomEvent<{ dark: boolean }>).detail;
  // 先抓住旧海面；CSS 已经切到新主题，但画布还是旧的一帧。
  if (detail.dark !== themeDark) {
    themeDark = detail.dark;
    crossfadeThemeBackground();
  }
  // 开关/主题的视觉先走：引擎重铺海面要几十毫秒，放在下一帧做，
  // 点击当帧先让按键动起来，不会像卡住一样。
  modeSwitch?.setDark(detail.dark);
  modeSwitch?.refreshAccent();
  requestAnimationFrame(() => {
    engine?.setLight(!detail.dark);
    syncPalette();
    refreshComposerLens();
  });
});
window.addEventListener("storage", (event) => {
  if (event.key === SETTINGS_KEY) requestAnimationFrame(syncPalette);
});

// ── hint line ─────────────────────────────────────────────────────────────
// 提示语：内置的不可删，自定义的可增删；勾选池里随机取一句，
// 只有一条时「随机」就等于固定。用 Math.random 而不是世界那套 rng——
// 后者会推进种子序列，换句话也会换掉海面。
let hintToken = 0;

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 把大字逐字敲出来；deleteFirst 时先像退格一样逐个删掉当前文字，再重新打。
 * 幽灵层（.hint-ghost）先占住整句宽度，所以光标从左往右走、整行不会因为
 * 多一个字而左右跳。速度快慢有细微随机，标点后停一下，读起来才像打字机。
 */
async function eraseHint(typed: HTMLElement, token: number, speed = 1) {
  const old = typed.textContent ?? "";
  if (!old) return;
  for (let i = old.length; i >= 0; i--) {
    if (token !== hintToken) return;
    typed.textContent = old.slice(0, i);
    await wait((24 + Math.random() * 18) / speed);
  }
}

/** 刷新键：搜索框里还没删的文字也逐字退格清空，而不是留着。 */
async function retreatInputText() {
  if (!input) return;
  if (prefersReducedMotion()) {
    input.value = "";
    return;
  }
  // 用户如果在这期间继续输入，最多清掉当前这批，不会无限循环。
  let guard = 0;
  while (input.value && guard++ < 400) {
    input.value = input.value.slice(0, -1);
    await wait(26 + Math.random() * 16);
  }
}

/**
 * 只退字、不重打：刷新键按下去的那一刻调用，让退格和背景刷新同时开始，
 * 而不是等白幕拉开才退。
 */
async function retreatHintText() {
  if (prefersReducedMotion()) return;
  const typed = document.querySelector<HTMLElement>(".hint-type");
  if (!typed) return;
  // 自己开一次 token：正在打的字立刻停下
  hintToken += 1;
  const token = hintToken;
  if (!(typed.textContent ?? "")) return;
  typed.classList.remove("is-done");
  typed.classList.add("is-typing");
  await eraseHint(typed, token);
  if (token === hintToken) typed.classList.remove("is-typing");
}

async function setHintText(
  text: string,
  animate: boolean,
  deleteFirst = false,
  eraseSpeed = 1,
) {
  const hintEl = document.querySelector<HTMLElement>(".hint");
  const ghost = hintEl?.querySelector<HTMLElement>(".hint-ghost");
  const typed = hintEl?.querySelector<HTMLElement>(".hint-type");
  if (!hintEl || !ghost || !typed) return;
  hintEl.setAttribute("aria-label", text);
  hintToken += 1;
  const token = hintToken;
  typed.classList.remove("is-typing", "is-done");
  const instant = !animate || prefersReducedMotion();
  if (instant) {
    ghost.textContent = text;
    typed.textContent = text;
    return;
  }
  typed.classList.add("is-typing");
  // 字体没就位就先等字体，避免打到一半换字形
  await document.fonts?.ready;
  if (token !== hintToken) return;
  if (deleteFirst) {
    await eraseHint(typed, token, eraseSpeed);
    if (token !== hintToken) return;
    await wait(140);
    if (token !== hintToken) return;
  }
  ghost.textContent = text;
  for (let i = 0; i <= text.length; i++) {
    if (token !== hintToken) return;
    typed.textContent = text.slice(0, i);
    if (i === text.length) break;
    const ch = text[i];
    const pause = /[,.?!—–]/.test(ch) ? 130 : ch === " " ? 45 : 0;
    await wait(26 + Math.random() * 26 + pause);
  }
  // 光标再闪两下（820ms 一周期 × 2）再收掉，别打完就硬切
  typed.classList.remove("is-typing");
  typed.classList.add("is-done");
  await wait(1640);
  if (token !== hintToken) return;
  typed.classList.remove("is-done");
}

const slashAnims = new WeakMap<Element, Animation>();
const SLASH_OUT_MS = 300;
const SLASH_IN_MS = 640;
const TXT = {
  zh: {
    quick: "收藏夹",
    searchWith: (name: string) => `使用 ${name} 搜索`,
    placeholder: (name: string) => `使用 ${name} 搜索或输入网址`,
    kbd: "回车搜索 · Esc 清空",
    emptyHint: "今天想找点什么？",
    emptyQuick: "想去哪？",
  },
  en: {
    quick: "QUICK ACCESS",
    searchWith: (name: string) => `Search with ${name}`,
    placeholder: (name: string) => `Search ${name} or enter a URL`,
    kbd: "Enter to search · Esc to clear",
    emptyHint: "What are you looking for?",
    emptyQuick: "Where to?",
  },
} as const;

function uiLang(): "zh" | "en" {
  return resolveLang(loadSettings().langHome);
}

function kbdText(): string {
  return TXT[uiLang()].kbd;
}
const TEXT_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*";
let textFxToken = 0;

/** 反向斜刷：沿对角线把当前小字擦掉。 */
function slashOut(el: Element | null, delay = 0): Promise<void> {
  if (!el || prefersReducedMotion()) return Promise.resolve();
  const target = el as HTMLElement;
  slashAnims.get(target)?.cancel();
  const anim = target.animate(
    [
      {
        clipPath: "polygon(0 0, 125% 0, 100% 100%, 0 100%)",
        opacity: 1,
        transform: "none",
      },
      {
        clipPath: "polygon(0 0, 0% 0, -25% 100%, 0 100%)",
        opacity: 0,
        transform: "translateX(-6px) skewX(-12deg)",
      },
    ],
    {
      duration: SLASH_OUT_MS,
      delay,
      easing: "cubic-bezier(.55, 0, .8, .4)",
      fill: "both",
    },
  );
  slashAnims.set(target, anim);
  return anim.finished.then(
    () => undefined,
    () => undefined,
  );
}

/** 正向斜刷：像一笔 / 那样把新字刷出来。 */
function slashIn(el: Element | null, delay = 0) {
  if (!el || prefersReducedMotion()) return;
  const target = el as HTMLElement;
  // 不要 cancel 掉刚才的回刷：cancel 会让元素先闪回完整文字，再开始斜刷。
  const anim = target.animate(
    [
      {
        clipPath: "polygon(0 0, 0% 0, -25% 100%, 0 100%)",
        opacity: 0,
        transform: "translateX(-6px) skewX(-12deg)",
      },
      {
        clipPath: "polygon(0 0, 125% 0, 100% 100%, 0 100%)",
        opacity: 1,
        transform: "none",
      },
    ],
    {
      duration: SLASH_IN_MS,
      delay,
      easing: "cubic-bezier(.16, 1, .3, 1)",
      fill: "both",
    },
  );
  slashAnims.set(target, anim);
}

function smallTargets(): HTMLElement[] {
  return [
    document.querySelector<HTMLElement>("#eyebrow"),
    document.querySelector<HTMLElement>(".kbd"),
  ].filter((el): el is HTMLElement => el !== null);
}

function canonicalEyebrow(): string {
  const t = TXT[uiLang()];
  return document.documentElement.classList.contains("quick")
    ? t.quick
    : t.searchWith(engineName(engineId));
}

/** 把两行小字恢复成当前模式应有的文字，并清掉动画与内联样式。 */
function restoreSmallText() {
  const eyebrow = document.querySelector<HTMLElement>("#eyebrow");
  const kbd = document.querySelector<HTMLElement>(".kbd");
  for (const el of [eyebrow, kbd]) {
    if (!el) continue;
    el.getAnimations().forEach((anim) => anim.cancel());
    el.style.cssText = "";
    el.classList.remove("typing");
  }
  if (eyebrow) eyebrow.textContent = canonicalEyebrow();
  if (kbd) kbd.textContent = kbdText();
}

function splitChars(el: HTMLElement, text: string): HTMLElement[] {
  el.textContent = "";
  el.style.whiteSpace = "pre";
  const spans: HTMLElement[] = [];
  for (const ch of text) {
    const span = document.createElement("span");
    span.textContent = ch;
    span.style.display = "inline-block";
    span.style.willChange = "transform, opacity, filter";
    el.append(span);
    spans.push(span);
  }
  return spans;
}

function textFxPick(): TextFxId {
  const pref = loadSettings().textFx;
  return pref === "random" ? TEXT_FX[Math.floor(Math.random() * TEXT_FX.length)] : pref;
}

let textFxHold: Animation[] = [];

interface TextFxStart {
  token: number;
  effect: TextFxId;
}

/** 退场：斜刷用反向斜刷，其余先淡出并保持透明，等换完文字再入场。 */
async function textFxOut(): Promise<TextFxStart | null> {
  if (prefersReducedMotion()) return null;
  restoreSmallText();
  const effect = textFxPick();
  const token = ++textFxToken;
  document.documentElement.dataset.textFx = effect;
  const targets = smallTargets();
  if (targets.length === 0) return null;
  if (effect === "slash") {
    // 动画在后台标签/被遮挡时可能不推进；用超时兜底，别让切换永远卡住。
    await Promise.race([
      Promise.all(targets.map((el, i) => slashOut(el, i * 30))),
      wait(SLASH_OUT_MS + 160),
    ]);
  } else {
    textFxHold = targets.map((el) =>
      el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 280,
        easing: "ease-in",
        fill: "both",
      }),
    );
    await Promise.race([
      Promise.all(textFxHold.map((anim) => anim.finished)),
      wait(380),
    ]);
  }
  if (token !== textFxToken) return null;
  await wait(60);
  if (token !== textFxToken) return null;
  return { token, effect };
}

/** 入场：按所选特效把（可能已经换过的）小字显示出来。 */
function textFxIn(start: TextFxStart | null, enter = false) {
  if (!start) return;
  const { token, effect } = start;
  if (token !== textFxToken) return;
  const targets = smallTargets();
  if (targets.length === 0) return;
  if (enter) document.documentElement.classList.remove("booting");
  if (effect !== "slash") {
    textFxHold.forEach((anim) => anim.cancel());
    textFxHold = [];
  }
  const texts = targets.map((el) => el.textContent ?? "");

  void (async () => {
    try {
      if (effect === "slash") {
        targets.forEach((el, i) => slashIn(el, i * 80));
        await wait(SLASH_IN_MS + 120);
        return;
      }
      if (effect === "split" || effect === "fade" || effect === "blur" || effect === "glitch") {
        targets.forEach((el, idx) => {
          const spans = splitChars(el, texts[idx]);
          spans.forEach((span, i) => {
            if (effect === "fade") {
              // 纯透明度：逐字淡入，不做位移。
              span.animate([{ opacity: 0 }, { opacity: 1 }], {
                duration: 480,
                delay: i * 18,
                easing: "ease-out",
                fill: "both",
              });
            } else if (effect === "glitch") {
              const dx = (Math.random() - 0.5) * 6;
              const dy = (Math.random() - 0.5) * 3;
              span.animate(
                [
                  {
                    opacity: 0,
                    transform: `translate(${dx}px, ${dy}px)`,
                    textShadow: "1px 0 rgba(255,0,80,.7), -1px 0 rgba(0,200,255,.7)",
                  },
                  { opacity: 1, transform: "translate(0,0)", textShadow: "0 0 transparent" },
                ],
                {
                  duration: 360 + Math.random() * 220,
                  delay: i * 10,
                  easing: "steps(4)",
                  fill: "both",
                },
              );
            } else {
              const blur = effect === "blur";
              span.animate(
                [
                  {
                    opacity: 0,
                    filter: blur ? "blur(7px)" : "none",
                    transform: blur ? "translateY(5px)" : "translateY(9px)",
                  },
                  { opacity: 1, filter: "blur(0px)", transform: "translateY(0)" },
                ],
                {
                  duration: blur ? 520 : 420,
                  delay: i * (blur ? 16 : 20),
                  easing: "cubic-bezier(.22,.61,.36,1)",
                  fill: "both",
                },
              );
            }
          });
        });
        await wait(effect === "glitch" ? 900 : effect === "blur" ? 1320 : 1200);
        return;
      }
      if (effect === "decrypt") {
        const total = 18;
        for (let frame = 1; frame <= total; frame++) {
          if (token !== textFxToken) return;
          targets.forEach((el, idx) => {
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
          await wait(35);
        }
        return;
      }
      if (effect === "type") {
        targets.forEach((el) => {
          el.textContent = "";
          el.classList.add("typing");
        });
        const max = Math.max(...texts.map((t) => t.length));
        for (let i = 1; i <= max; i++) {
          if (token !== textFxToken) return;
          targets.forEach((el, idx) => {
            el.textContent = texts[idx].slice(0, i);
          });
          await wait(16 + Math.random() * 16);
        }
        targets.forEach((el) => el.classList.remove("typing"));
        await wait(120);
        return;
      }
      if (effect === "shine") {
        const anims = targets.map((el) => {
          const color = getComputedStyle(el).color;
          el.style.backgroundImage = `linear-gradient(100deg, ${color} 30%, #fff 50%, ${color} 70%)`;
          el.style.backgroundSize = "250% 100%";
          el.style.webkitBackgroundClip = "text";
          el.style.backgroundClip = "text";
          el.style.color = "transparent";
          return el.animate(
            [
              { opacity: 0, backgroundPosition: "150% 0" },
              { opacity: 1, backgroundPosition: "-50% 0" },
            ],
            {
              duration: 760,
              easing: "cubic-bezier(.22,.61,.36,1)",
              fill: "forwards",
            },
          );
        });
        await Promise.all(anims.map((anim) => anim.finished));
        return;
      }
      if (effect === "slide") {
        const anims = targets.map((el, i) =>
          el.animate(
            [
              { opacity: 0, transform: "translateY(8px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            {
              duration: 460,
              delay: i * 60,
              easing: "cubic-bezier(.22,.61,.36,1)",
              fill: "both",
            },
          ),
        );
        await Promise.all(anims.map((anim) => anim.finished));
        return;
      }
    } finally {
      if (token === textFxToken) restoreSmallText();
    }
  })();
}

/**
 * enter  = 首次打开 / F5：文字一开始不存在，只做入场
 * out-in = 刷新按钮：先退场，再入场
 */
async function playSmallTextFx(mode: "enter" | "out-in", delay = 0) {
  if (prefersReducedMotion()) {
    document.documentElement.classList.remove("booting");
    return;
  }
  if (mode === "enter") {
    const effect = textFxPick();
    const token = ++textFxToken;
    document.documentElement.dataset.textFx = effect;
    await wait(delay);
    if (token !== textFxToken) return;
    textFxIn({ token, effect }, true);
    return;
  }
  const start = await textFxOut();
  if (start) textFxIn(start, false);
}

function paintHint(animate = true, deleteFirst = false, eraseSpeed = 1) {
  const el = document.querySelector<HTMLElement>(".hint");
  if (!el) return;
  const settings = loadSettings();
  const lang = resolveLang(settings.langHome);
  const t = TXT[lang];
  // 收藏夹模式有自己的一套预设 + 自定义，规则与搜索提示语一致
  if (document.documentElement.classList.contains("quick")) {
    const hidden = new Set(settings.quickHintHidden);
    const builtin = lang === "zh" ? BUILTIN_QUICK_HINTS_ZH : BUILTIN_QUICK_HINTS;
    const pool = [...builtin, ...settings.quickHintCustom].filter((text) => !hidden.has(text));
    const text =
      pool.length === 0
        ? t.emptyQuick
        : settings.quickHintRandom
          ? pool[Math.floor(Math.random() * pool.length)]
          : pool[0];
    setHintText(text, animate, deleteFirst, eraseSpeed);
    return;
  }
  const hidden = new Set(settings.hintHidden);
  const builtin = lang === "zh" ? BUILTIN_HINTS_ZH : BUILTIN_HINTS;
  const pool = [...builtin, ...settings.hintCustom].filter((text) => !hidden.has(text));
  const text =
    pool.length === 0
      ? t.emptyHint
      : settings.hintRandom
        ? pool[Math.floor(Math.random() * pool.length)]
        : pool[0];
  setHintText(text, animate, deleteFirst, eraseSpeed);
}
paintHint(true, false);
// 首次打开 / F5：一开始没有大小字，然后逐步出现
if (prefersReducedMotion()) document.documentElement.classList.remove("booting");
document.fonts?.ready.then(() => void playSmallTextFx("enter", 160)) ?? void playSmallTextFx("enter", 160);
window.setTimeout(() => document.documentElement.classList.remove("booting"), 3000);
let weatherCitySetting = loadSettings().weatherCity;
let weatherLangSetting = loadSettings().weatherLang;
let weatherVisibleApplied = loadSettings().showWeather;
window.addEventListener("storage", (event) => {
  if (event.key !== SETTINGS_KEY) return;
  paintHint(false);
  // 自定义引擎增删后，下拉和芯片要跟着变
  settingsNow = loadSettings();
  applySeedSettings(settingsNow);
  applyCornerVisibility(settingsNow);
  if (settingsNow.seedFixed !== seedFixedApplied) {
    seedFixedApplied = settingsNow.seedFixed;
    engine?.reseed(seedFromText(settingsNow.seedFixed) ?? undefined);
  }
  applyFontStacks(settingsNow);
  modeSwitch?.setEnabled(settingsNow.theme === "auto");
  // 设置页换了天气城市：不用等下次开页，直接重取
  if (settingsNow.weatherCity !== weatherCitySetting) {
    weatherCitySetting = settingsNow.weatherCity;
    void loadWeather();
  }
  if (settingsNow.weatherLang !== weatherLangSetting) {
    weatherLangSetting = settingsNow.weatherLang;
    syncWeatherTitles();
    void loadWeather();
  }
  if (settingsNow.showWeather !== weatherVisibleApplied) {
    weatherVisibleApplied = settingsNow.showWeather;
    if (weatherVisibleApplied) void loadWeather();
  }
  customEngines = settingsNow.customEngines;
  // 另一个标签页改了收藏，这里同步刷新面板
  quickLinks = settingsNow.quickLinks;
  // 色系可能变了：缓存的图标是按旧强调色染的，全部重染
  iconCache.clear();
  renderQuickLinks();
  // 正在编辑的条目被另一个标签页删掉了：收起表单，别让它"复活"
  if (editingQuick && !quickLinks.some((item) => item.id === editingQuick!.id)) {
    closeQuickForm();
  }
  // 当前引擎可能被设置页关掉了：回落到设置里校验过的那个。
  if (!orderedEngineIds(settingsNow.engineOrder, customEngines).includes(engineId)) {
    engineId = settingsNow.engine;
  }
  buildEngineMenu();
  paintEngine();
});

// ── search ────────────────────────────────────────────────────────────────
// The engine is switchable in the composer; the choice is stored with the rest
// of the extension settings. A bare domain goes straight to the site.
const SEARCH_URLS: Record<EngineId, (query: string) => string> = {
  baidu: (q) => `https://www.baidu.com/s?wd=${encodeURIComponent(q)}`,
  google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  so: (q) => `https://www.so.com/s?q=${encodeURIComponent(q)}`,
  bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  quark: (q) => `https://quark.sm.cn/s?q=${encodeURIComponent(q)}`,
  github: (q) => `https://github.com/search?q=${encodeURIComponent(q)}&type=repositories`,
  yandex: (q) => `https://yandex.ru/search/?text=${encodeURIComponent(q)}`,
  sogou: (q) => `https://www.sogou.com/web?query=${encodeURIComponent(q)}`,
};

const form = document.querySelector<HTMLFormElement>("#search");
const input = document.querySelector<HTMLInputElement>("#q");
const engineButton = document.querySelector<HTMLButtonElement>("#engine");
const engineLabel = document.querySelector<HTMLSpanElement>("#engine-label");
const engineMenu = document.querySelector<HTMLUListElement>("#engine-menu");
const eyebrow = document.querySelector<HTMLParagraphElement>("#eyebrow");

function applyFontStacks(s: ReturnType<typeof loadSettings>) {
  const stacks = fontStacks(s);
  document.documentElement.style.setProperty("--font-sans", stacks.sans);
  document.documentElement.style.setProperty("--font-serif", stacks.serif);
  document.documentElement.lang = resolveLang(s.langHome);
}

let settingsNow = loadSettings();
let seedFixedApplied = settingsNow.seedFixed;

/**
 * 开发者选项：控制首页 seed 框显隐，并把「固定种子」写进 URL——
 * rng 在引擎创建时读 ?seed=，所以这里要赶在首帧之前。
 */
/** 首页两处角标：天气卡片、右下角明暗圆钮。设置里默认都开。 */
function applyCornerVisibility(s: ReturnType<typeof loadSettings>) {
  const w = document.querySelector<HTMLElement>("#weather");
  const m = document.querySelector<HTMLElement>("#mode-switch");
  if (w) w.style.display = s.showWeather ? "" : "none";
  if (m) m.style.display = s.showThemeToggle ? "" : "none";
}

function applySeedSettings(s: ReturnType<typeof loadSettings>) {
  const dock = document.querySelector<HTMLElement>(".seed-dock");
  if (dock) dock.style.display = s.showSeed ? "" : "none";
  const fixed = s.seedFixed.trim();
  if (!fixed) return;
  if (new URLSearchParams(location.search).has("seed")) return;
  const params = new URLSearchParams(location.search);
  params.set("seed", fixed);
  history.replaceState(null, "", `?${params}`);
  const inputNow = document.querySelector<HTMLInputElement>("#seed");
  if (inputNow) inputNow.value = fixed;
}
applySeedSettings(settingsNow);
applyCornerVisibility(settingsNow);
syncWeatherTitles();
applyFontStacks(settingsNow);
let engineId: string = settingsNow.engine;
let customEngines = settingsNow.customEngines;

/**
 * Preset name from the shared table; a custom engine keeps the name its author
 * typed, so a Chinese custom name stays Chinese in the menu, the chip and the
 * placeholder.
 */
function engineName(id: string): string {
  if (id in ENGINE_LABELS) return ENGINE_LABELS[id as EngineId];
  const custom = customEngines.find((e) => `${CUSTOM_PREFIX}${e.id}` === id);
  return custom?.name || ENGINE_LABELS.bing;
}

/** 选中项 → 搜索地址。自定义的用 `%s` 模板。 */
function engineUrl(id: string, query: string): string {
  const preset = SEARCH_URLS[id as EngineId];
  if (preset) return preset(query);
  const custom = customEngines.find((e) => `${CUSTOM_PREFIX}${e.id}` === id);
  if (custom) return custom.url.replace(/%s/g, encodeURIComponent(query));
  return SEARCH_URLS.bing(query);
}

/** 预设 + 自定义，全部铺进下拉；自定义的可以删，预设不行。 */
function buildEngineMenu() {
  if (!engineMenu) return;
  engineMenu.textContent = "";
  // 排序语义只保留一份：settings.ts 的 orderedEngineIds()（去重、丢弃失效 id、
  // 自定义追加在预设之后）。这里以前自己写了一遍，时间一长两边会走样。
  const order = orderedEngineIds(settingsNow.engineOrder, customEngines);
  const rows: { id: string; label: string }[] = order.map((id) => ({
    id,
    label: id in ENGINE_LABELS
      ? ENGINE_LABELS[id as EngineId]
      : customEngines.find((e) => `${CUSTOM_PREFIX}${e.id}` === id)?.name ?? id,
  }));
  for (const row of rows) {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.tabIndex = -1;
    li.dataset.engine = row.id;
    const span = document.createElement("span");
    span.textContent = row.label;
    li.append(span);
    engineMenu.append(li);
  }
}

function paintEngine() {
  // One name for all three surfaces (menu row, chip, placeholder). Presets are
  // English; a custom engine shows exactly what was typed.
  const name = engineName(engineId);
  const t = TXT[uiLang()];
  if (engineLabel) engineLabel.textContent = name;
  if (eyebrow) {
    // 收藏夹模式下 storage 事件也会跑到这里，不能把标题改回搜索
    eyebrow.textContent = document.documentElement.classList.contains("quick")
      ? t.quick
      : t.searchWith(name);
  }
  if (input) input.placeholder = t.placeholder(name);
  for (const item of engineMenu?.querySelectorAll<HTMLElement>("[data-engine]") ?? []) {
    item.setAttribute("aria-selected", String(item.dataset.engine === engineId));
  }
  syncImageButton();
}

buildEngineMenu();

function selectedEngineItem() {
  return engineMenu?.querySelector<HTMLElement>('[data-engine][aria-selected="true"]') ?? null;
}

// The selection lens glides after the pointer with a lerp instead of snapping
// between rows, so there is no notch between options. CSS has no top
// transition; this loop owns the motion.
let lensY = 4;
let lensTarget = 4;
let lensRaf = 0;
let lensHeight = 41;

function setLensRow(row: HTMLElement | null) {
  if (!engineMenu) return;
  for (const item of engineMenu.querySelectorAll<HTMLElement>("[data-engine]")) {
    item.classList.toggle("is-lens", item === row);
  }
}

function paintLens() {
  engineMenu?.style.setProperty("--lens-y", `${lensY.toFixed(2)}px`);
}

function lensStep() {
  lensRaf = 0;
  const delta = lensTarget - lensY;
  lensY += delta * 0.28;
  if (Math.abs(delta) < 0.5) lensY = lensTarget;
  paintLens();
  if (lensY !== lensTarget) lensRaf = requestAnimationFrame(lensStep);
}

function setLensTarget(y: number) {
  lensTarget = y;
  if (!lensRaf) lensRaf = requestAnimationFrame(lensStep);
}

function stopLens() {
  if (lensRaf) {
    cancelAnimationFrame(lensRaf);
    lensRaf = 0;
  }
}

function snapLensTo(row: HTMLElement | null) {
  if (!engineMenu || !row) return;
  const first = engineMenu.querySelector<HTMLElement>("[data-engine]");
  lensHeight = (first?.offsetHeight ?? 29) + 12;
  engineMenu.style.setProperty("--lens-hh", `${lensHeight}px`);
  lensY = row.offsetTop + row.offsetHeight / 2 - lensHeight / 2;
  lensTarget = lensY;
  paintLens();
  setLensRow(row);
}

function lensFollowPointer(clientY: number) {
  if (!engineMenu) return;
  const y = clientY - engineMenu.getBoundingClientRect().top;
  const maxTop = engineMenu.offsetHeight - lensHeight + 6;
  // Direct tracking under the cursor: no lerp lag while the pointer moves.
  stopLens();
  lensY = Math.max(-6, Math.min(maxTop, y - lensHeight / 2));
  lensTarget = lensY;
  paintLens();
  for (const row of engineMenu.querySelectorAll<HTMLElement>("[data-engine]")) {
    if (y >= row.offsetTop && y <= row.offsetTop + row.offsetHeight) {
      setLensRow(row);
      break;
    }
  }
}

const prefersReduced = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let menuClosing = false;

// Lift the menu out of the composer. The composer has a backdrop-filter, which
// makes every descendant's backdrop image translucent: the pill's displaced
// copy let the original, undisplaced row text show through underneath (the
// "double image" / ghost). As a body child the menu has no glass ancestor, so
// the displacement cleanly replaces the backdrop.
function positionEngineMenu() {
  if (!engineMenu || !engineButton) return;
  const rect = engineButton.getBoundingClientRect();
  engineMenu.style.position = "fixed";
  engineMenu.style.left = `${rect.left}px`;
  // 往下展开：和曲别针面板、历史面板同一个方向
  engineMenu.style.top = `${rect.bottom + 8}px`;
  engineMenu.style.bottom = "auto";
}

if (engineMenu) {
  document.body.append(engineMenu);
  engineMenu.style.zIndex = "40";
  window.addEventListener("resize", () => {
    if (!engineMenu.hidden) positionEngineMenu();
  });
}

function openEngineMenu() {
  if (!engineMenu || !engineButton) return;
  menuClosing = false;
  engineMenu.classList.remove("is-closing", "is-open");
  positionEngineMenu();
  engineMenu.hidden = false;
  // Build the displacement map at the menu's real size before it animates.
  refreshMenuLens();
  refreshSelectionLens();
  snapLensTo(selectedEngineItem());
  engineButton.setAttribute("aria-expanded", "true");
  // 下一帧再加类：从初态开始过渡（和曲别针面板、历史面板同一套弹簧）
  requestAnimationFrame(() => engineMenu?.classList.add("is-open"));
}

function closeEngineMenu() {
  if (!engineMenu || !engineButton) return;
  engineButton.setAttribute("aria-expanded", "false");
  stopLens();
  if (engineMenu.hidden || menuClosing) return;
  menuClosing = true;
  // 收回时不带 backdrop-filter：带滤镜的图层动画会每帧重算，读起来像卡顿
  engineMenu.classList.add("is-closing");
  engineMenu.classList.remove("is-open");
  window.setTimeout(() => {
    if (!menuClosing) return; // reopened while it was retracting
    engineMenu.hidden = true;
    engineMenu.classList.remove("is-closing");
    menuClosing = false;
  }, prefersReduced() ? 0 : 470);
}

// ── 曲别针面板：左边用浏览器打开文件，右边以图搜图 ──────────────────────
/**
 * 各引擎的识图能力。搜狗和 Yandex 用自己的上传接口；其余引擎（Bing 的反爬
 * 一直 400、Google 带 Origin 必 403、Baidu/360/Quark 没有可用入口）一律
 * fallback 到搜狗 —— 国内直连、不需要代理。
 */
type ImageHandler = (file: File, signal: AbortSignal) => Promise<string | null>;

/**
 * 搜狗：上传接口返回纯文本的 sogoucdn 地址，再拿它去 ris.sogou.com 出相似图。
 * 结果页在 ris.sogou.com，不是 pic.sogou.com（用错域名会得到"没有找到相关图片"）。
 * 传之前要先落地一下 pic.sogou.com，否则接口会回空包。
 */
async function uploadToSogou(file: File, signal: AbortSignal): Promise<string | null> {
  try {
    await fetch("https://pic.sogou.com/ris", { credentials: "include", signal });
  } catch {
    /* 拿不到也继续 */
  }
  const body = new FormData();
  body.append("pic_path", file, file.name || "image.png");
  try {
    const res = await fetch("https://pic.sogou.com/pic/upload_pic.jsp", {
      method: "POST",
      body,
      credentials: "include",
      signal,
    });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    const hit = text.match(/https?:\/\/[^\s"']+/);
    if (!hit) return null;
    return `https://ris.sogou.com/ris?flag=1&from=pic_result_list&query=${encodeURIComponent(hit[0])}`;
  } catch {
    return null;
  }
}

/**
 * Yandex：原始 Blob 直接 POST 到 apphost（FormData 会 400），拿回 cbir_id
 * 和预览图地址。必须用 yandex.ru —— yandex.com 在这个地区返回 under construction。
 */
async function uploadToYandex(file: File, signal: AbortSignal): Promise<string | null> {
  try {
    await fetch("https://yandex.ru/images/", { credentials: "include", signal });
  } catch {
    /* 拿不到 cookie 也继续 */
  }
  try {
    const res = await fetch(
      "https://yandex.ru/images-apphost/image-download?cbird=111&images_avatars_size=preview&images_avatars_namespace=images-cbir",
      { method: "POST", body: file, credentials: "include", signal },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      cbir_id?: string;
      url?: string;
      sizes?: { orig?: { path?: string } };
    };
    const preview = data?.sizes?.orig?.path ?? data?.url ?? "";
    if (!preview) return null;
    const q = new URLSearchParams({ rpt: "imageview", url: preview });
    if (data?.cbir_id) q.set("cbir_id", data.cbir_id);
    return `https://yandex.ru/images/search?${q.toString()}`;
  } catch {
    return null;
  }
}

const IMAGE_SEARCH: Partial<Record<EngineId, ImageHandler>> = {
  sogou: uploadToSogou,
  yandex: uploadToYandex,
};

/** 以图搜图默认关闭：图片要发给第三方，用户得先在设置页明确开启。 */
function imageProviderEnabled(id: EngineId): boolean {
  const s = loadSettings();
  if (id === "sogou") return s.imageSogou;
  if (id === "yandex") return s.imageYandex;
  return false;
}

/** 当前引擎搜图用谁：自己有就用自己，否则 fallback 到搜狗；两家都需用户开启。 */
function providerFor(id: string): EngineId | null {
  const own = id as EngineId;
  if (IMAGE_SEARCH[own]) return imageProviderEnabled(own) ? own : null;
  return IMAGE_SEARCH.sogou && imageProviderEnabled("sogou") ? "sogou" : null;
}

/**
 * Yandex 已从必需权限改成按需申请：第一次用的时候弹一次授权。
 * 搜狗仍在必需权限里，直接放行。
 */
async function ensureImageOrigin(provider: EngineId): Promise<boolean> {
  if (provider !== "yandex") return true;
  const origins = ["https://yandex.ru/*"];
  const api = (globalThis as { chrome?: ChromeLike }).chrome;
  if (!api?.permissions?.request) return true;
  try {
    if (api.permissions.contains && (await api.permissions.contains({ origins }))) return true;
    return await api.permissions.request({ origins });
  } catch {
    // 拿不到权限 API 就交给 fetch 自己报错，别把功能直接判死。
    return true;
  }
}

/** 还没开启任何识图服务时，把用户带到设置页对应区块。 */
function openImageSettings() {
  openTab(`${(globalThis as { chrome?: ChromeLike }).chrome?.runtime?.getURL?.("options.html") ?? "options.html"}#image-search`);
}

const imageBtn = document.querySelector<HTMLButtonElement>("#image-btn");
const imageSlot = document.querySelector<HTMLElement>("#image-slot");
const imagePanel = document.querySelector<HTMLElement>("#image-panel");
const zoneOpen = document.querySelector<HTMLElement>("#zone-open");
const zoneSearch = document.querySelector<HTMLElement>("#zone-search");
const fileOpen = document.querySelector<HTMLInputElement>("#file-open");
const imageFile = document.querySelector<HTMLInputElement>("#image-file");
const imageStatus = document.querySelector<HTMLElement>("#image-status");
const searchHint = document.querySelector<HTMLElement>("#search-hint");
const preview = document.querySelector<HTMLElement>("#preview");
const previewFrame = document.querySelector<HTMLIFrameElement>("#preview-frame");

/** 曲别针一直可点；只有右边的提示会随引擎换供应商。 */
function syncImageButton() {
  if (imageBtn) {
    imageBtn.disabled = false;
    imageBtn.removeAttribute("aria-disabled");
  }
  const provider = providerFor(engineId);
  if (searchHint) {
    searchHint.textContent = provider ? `via ${ENGINE_LABELS[provider] ?? provider}` : "";
  }
}

/** 官网手动上传：扩展不碰对方接口，只把用户送过去。 */
function manualImageUrl(): string {
  return engineId === "yandex" ? "https://yandex.ru/images/" : "https://pic.sogou.com/";
}

function openImageCard() {
  if (!imageSlot) return;
  document.querySelector<HTMLElement>("#history-slot")?.classList.remove("is-open");
  const hist = document.querySelector<HTMLElement>("#history");
  if (hist) hist.hidden = true;
  setCardState("idle");
  imageSlot.classList.add("is-open");
  imagePanel?.removeAttribute("inert");
  imagePanel?.setAttribute("aria-hidden", "false");
  imageBtn?.setAttribute("aria-expanded", "true");
  zoneOpen?.focus();
}

function closeImageCard() {
  imageSlot?.classList.remove("is-open");
  if (preview) preview.hidden = true;
  if (previewFrame) previewFrame.src = "about:blank";
  imagePanel?.setAttribute("aria-hidden", "true");
  // 关闭只撤 is-open，视觉上隐藏但两个 tabindex=0 的落点仍可聚焦；
  // inert 同时挡掉焦点和点击，避免 Tab 走进 aria-hidden 子树。
  imagePanel?.setAttribute("inert", "");
  imageBtn?.setAttribute("aria-expanded", "false");
  zoneOpen?.classList.remove("is-over");
  zoneSearch?.classList.remove("is-over");
}

let imageBusy = false;

function setCardState(state: "idle" | "busy" | "error", message = "") {
  imagePanel?.classList.toggle("is-busy", state === "busy");
  imagePanel?.classList.toggle("is-error", state === "error");
  if (imageStatus) imageStatus.textContent = message;
}

/**
 * 在页面外打开一个地址。
 *
 * 文件选择器的 change 事件不再携带用户激活，`window.open()` 在扩展页里经常
 * 被弹窗拦截（返回 null），旧代码于是落到 iframe 预览。扩展页有 `chrome.tabs`，
 * 它不受弹窗拦截影响，也不要求 user activation，所以优先用它。
 */
function openTab(url: string): boolean {
  const api = (globalThis as { chrome?: ChromeLike }).chrome;
  if (api?.tabs?.create) {
    try {
      api.tabs.create({ url });
      return true;
    } catch {
      /* 落回 window.open */
    }
  }
  const win = window.open(url, "_blank");
  if (win) win.opener = null;
  return Boolean(win);
}

/**
 * 左边：把文件交给浏览器自己打开，每个文件一个标签页。
 * blob URL 活着的前提是当前页面还在，所以开完给它留足时间再回收
 * （立刻 revoke 会让新标签页白屏）。
 */
function openInBrowser(files: File[]) {
  if (files.length === 0) return;
  const urls = files.map((file) => URL.createObjectURL(file));
  window.setTimeout(() => urls.forEach((url) => URL.revokeObjectURL(url)), 60_000);
  let opened = 0;
  for (const url of urls) if (openTab(url)) opened += 1;
  if (opened > 0) {
    closeImageCard();
    return;
  }
  // 非扩展环境且全部被拦：就地预览第一个（图片 / PDF / 文本 / 音视频浏览器都认）
  if (preview && previewFrame) {
    previewFrame.src = urls[0];
    preview.hidden = false;
    setCardState("idle", `${files[0].name} previewed below`);
  } else {
    setCardState("error", "Popup blocked — allow pop-ups and try again.");
  }
}

/** 上传最多等 20 秒：接口挂住时必须回到可操作状态，不能把整页锁死。 */
const UPLOAD_TIMEOUT = 20_000;

/** 右边：按引擎解析供应商，上传后开结果页。 */
async function searchByImage(file: File) {
  const provider = providerFor(engineId);
  const handler = provider ? IMAGE_SEARCH[provider] : null;
  if (!provider || !handler) {
    // 还没在设置页开启任何识图服务：直接带用户过去，不偷偷上传。
    if (!imageBusy) openImageSettings();
    return;
  }
  if (imageBusy) return;
  // Yandex 已改为按需权限：第一次用要当场授权，拒绝就带去设置页。
  if (!(await ensureImageOrigin(provider))) {
    openImageSettings();
    return;
  }
  imageBusy = true;
  setCardState("busy", `Uploading to ${ENGINE_LABELS[provider] ?? provider}…`);
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), UPLOAD_TIMEOUT);
  let url: string | null = null;
  try {
    url = await handler(file, ctrl.signal);
  } catch {
    url = null;
  } finally {
    window.clearTimeout(timer);
    imageBusy = false;
    // 清空 input，哪怕这次失败/超时也能用同一张图再试。
    if (imageFile) imageFile.value = "";
  }
  if (url) {
    if (!openTab(url)) {
      // 上传耗时通常已经超过用户手势有效期，弹窗会被拦；结果地址不能丢。
      setCardState("error", "Result blocked — allow pop-ups for this page and try again.");
      return;
    }
    setCardState("idle");
    closeImageCard();
  } else {
    setCardState(
      "error",
      ctrl.signal.aborted
        ? `${ENGINE_LABELS[provider] ?? provider} timed out — check the network and try again.`
        : `${ENGINE_LABELS[provider] ?? provider} blocked the upload — try again later.`,
    );
  }
}

if (imageBtn) {
  imageBtn.addEventListener("click", () => {
    // 附件按钮永远只负责打开面板；没开启识图时，等用户点「Search by image」再引导。
    if (imageSlot?.classList.contains("is-open")) closeImageCard();
    else openImageCard();
  });

  // 左：用浏览器打开
  zoneOpen?.addEventListener("click", () => fileOpen?.click());
  zoneOpen?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    fileOpen?.click();
  });
  fileOpen?.addEventListener("change", () => {
    const files = [...(fileOpen.files ?? [])];
    // 先清空再打开：下次还能选同一批文件。
    fileOpen.value = "";
    if (files.length) openInBrowser(files);
  });

  // 右：以图搜图
  // 第三格：直接打开官网，用户自己在网页里传图。
  const zoneManual = document.querySelector<HTMLElement>("#zone-manual");
  zoneManual?.addEventListener("click", () => openTab(manualImageUrl()));
  zoneManual?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openTab(manualImageUrl());
  });

  zoneSearch?.addEventListener("click", () => {
    if (!providerFor(engineId)) {
      openImageSettings();
      return;
    }
    imageFile?.click();
  });
  zoneSearch?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (!providerFor(engineId)) {
      openImageSettings();
      return;
    }
    imageFile?.click();
  });
  imageFile?.addEventListener("change", () => {
    const file = imageFile.files?.[0];
    // 先清空再上传：busy 时选同一个文件也必须能再次触发 change（重试）。
    imageFile.value = "";
    if (file) void searchByImage(file);
  });

  // 拖放：落在哪一格就做哪件事
  const zones: [HTMLElement | null, (files: File[]) => void][] = [
    [zoneOpen, openInBrowser],
    [zoneSearch, (files) => void searchByImage(files[0])],
  ];
  for (const [zone, action] of zones) {
    if (!zone) continue;
    for (const type of ["dragenter", "dragover"]) {
      zone.addEventListener(type, (event) => {
        event.preventDefault();
        zone.classList.add("is-over");
      });
    }
    for (const type of ["dragleave", "dragend"]) {
      zone.addEventListener(type, () => zone.classList.remove("is-over"));
    }
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      // 不要让事件继续冒泡到 document 的兜底 handler，否则同一次拖放会执行
      // 两遍（例如图片：既开标签页，又上传搜图）。
      event.stopPropagation();
      zone.classList.remove("is-over");
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length) action(files);
    });
  }

  // 面板开着时整页接住拖放，免得文件落在格子外面把当前页导航成那个文件。
  // 只拦"文件"拖放：把一段文字拖进搜索框时不能 preventDefault，否则文字被吞。
  const hasFiles = (event: DragEvent) =>
    event.dataTransfer?.types.includes("Files") ?? false;
  document.addEventListener("dragover", (event) => {
    if (!imageSlot?.classList.contains("is-open")) return;
    if (!hasFiles(event)) return;
    event.preventDefault();
  });
  document.addEventListener("drop", (event) => {
    if (!imageSlot?.classList.contains("is-open")) return;
    if (!hasFiles(event)) return;
    event.preventDefault();
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    // 单张图片默认当搜图；多文件一律交给浏览器逐页打开，别丢掉其余文件。
    if (files.length === 1 && files[0].type.startsWith("image/")) void searchByImage(files[0]);
    else openInBrowser(files);
  });

  // 粘贴：单张图片走搜图，其它（含多文件）逐个交给浏览器打开
  document.addEventListener("paste", (event) => {
    if (!imageSlot?.classList.contains("is-open")) return;
    const files = [...(event.clipboardData?.items ?? [])]
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (files.length === 0) return;
    event.preventDefault();
    if (files.length === 1 && files[0].type.startsWith("image/")) void searchByImage(files[0]);
    else openInBrowser(files);
  });

  // 点面板外面收起（原来那层遮罩没了）
  document.addEventListener("pointerdown", (event) => {
    if (!imageSlot?.classList.contains("is-open")) return;
    const target = event.target as Element | null;
    if (target?.closest(".composer-wrap")) return;
    closeImageCard();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!imageSlot?.classList.contains("is-open")) return;
    event.preventDefault();
    closeImageCard();
  });
}

if (form && input) {
  paintEngine();

  if (engineButton && engineMenu) {
    engineButton.addEventListener("click", (event) => {
      event.stopPropagation();
      if (engineMenu.hidden || menuClosing) openEngineMenu();
      else closeEngineMenu();
    });

    engineMenu.addEventListener("pointermove", (event) =>
      lensFollowPointer(event.clientY),
    );
    engineMenu.addEventListener("pointerleave", () => {
      const selected = selectedEngineItem();
      if (!selected) return;
      setLensRow(selected);
      setLensTarget(
        selected.offsetTop + selected.offsetHeight / 2 - lensHeight / 2,
      );
    });

    engineMenu.addEventListener("click", (event) => {
      const item = (event.target as Element).closest<HTMLElement>("[data-engine]");
      const id = item?.dataset.engine;
      if (!id) return;
      engineId = id;
      saveSettings({ ...loadSettings(), engine: engineId });
      paintEngine();
      closeEngineMenu();
      input.focus();
    });

    document.addEventListener("click", (event) => {
      if (event.target instanceof Element && !event.target.closest(".engine-wrap")) {
        closeEngineMenu();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !engineMenu.hidden) {
        closeEngineMenu();
        engineButton.focus();
      }
    });
  }

  let composing = false;
  /** When the last IME composition ended, so its confirming Enter is ignored. */
  let compositionEndedAt = 0;
  input.addEventListener("compositionstart", () => {
    composing = true;
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    compositionEndedAt = performance.now();
  });
  // A composition that ends without firing compositionend (focus moves, the IME
  // closes, the tab switches) used to leave `composing` stuck true and swallow
  // every later Enter.
  input.addEventListener("blur", () => {
    composing = false;
  });
  input.addEventListener("focus", () => {
    composing = false;
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const confirming =
        event.isComposing ||
        composing ||
        event.keyCode === 229 ||
        performance.now() - compositionEndedAt < 150;
      if (confirming) {
        // Confirm the IME candidate instead of navigating away mid-word.
        event.preventDefault();
        return;
      }
      // Submit explicitly. The implicit form submit depends on focus staying in
      // the field the whole time, and a swallowed key left the box dead.
      event.preventDefault();
      form.requestSubmit();
      return;
    }
    if (event.key === "Escape") {
      if (historyEl && !historyEl.hidden) {
        setHistoryOpen(false);
        return;
      }
      input.value = "";
      input.blur();
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (historyEl && !historyEl.hidden) {
        event.preventDefault();
        moveHistory(event.key === "ArrowDown" ? 1 : -1);
      }
    }
  });

  // Opened by the clock button, never by focus: the field stays clean.
  const historyToggle = document.querySelector<HTMLButtonElement>("#history-toggle");
  let historyHideTimer = 0;
  function setHistoryOpen(open: boolean) {
    if (!historyEl) return;
    window.clearTimeout(historyHideTimer);
    if (open) {
      closeImageCard();      // 两个面板占同一个位置，开一个就收另一个
      renderHistory();
      historySlot?.classList.toggle("is-open", !historyEl.hidden);
    } else {
      // 和曲别针面板同一套收回动画：先撤类让它弹回去，动画结束再 display:none
      historyEl.classList.remove("is-editing");
      historySlot?.classList.remove("is-open");
      historyHideTimer = window.setTimeout(() => {
        if (!historySlot?.classList.contains("is-open")) historyEl.hidden = true;
      }, 470);
    }
    historyToggle?.setAttribute("aria-expanded", open ? "true" : "false");
  }
  historyToggle?.addEventListener("click", (event) => {
    event.stopPropagation();
    setHistoryOpen(historyEl?.hidden ?? true);
  });
  document.addEventListener("keydown", (event) => {
    // The panel is a body child now, so focus is not necessarily in the field.
    if (event.key === "Escape" && historyEl && !historyEl.hidden) {
      setHistoryOpen(false);
      input.focus();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!historyEl || historyEl.hidden) return;
    const target = event.target as Node;
    if (historyEl.contains(target) || historyToggle?.contains(target)) return;
    setHistoryOpen(false);
  });
  input.addEventListener("input", () => {
    if (historyEl && !historyEl.hidden) setHistoryOpen(false);
  });

  // ── recent searches, listed inside the field ──────────────────────────
  const MANAGE_TRASH_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 10v6M14 10v6"/></svg>';
  const MANAGE_DONE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 10-11"/></svg>';

  const HISTORY_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 8v4l3 2"/></svg>';

  function historyLimit() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      const fallback = DEFAULT_SETTINGS.historyLimit;
      const n = raw ? Number((JSON.parse(raw) as { historyLimit?: number }).historyLimit) : fallback;
      return Number.isFinite(n) ? Math.min(20, Math.max(0, Math.round(n))) : fallback;
    } catch {
      return DEFAULT_SETTINGS.historyLimit;
    }
  }

  function readHistory(): string[] {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const arr = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }

  function writeHistory(list: string[]) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 20)));
    } catch {
      // Storage can be unavailable; the list just won't persist.
    }
  }

  function recordHistory(text: string) {
    writeHistory([text, ...readHistory().filter((x) => x !== text)]);
  }

  let historyIndex = -1;

  function renderHistory() {
    if (!historyEl) return;
    const limit = historyLimit();
    const list = readHistory().slice(0, limit);
    historyIndex = -1;
    if (!limit || inputEl.value.trim() !== "") {
      historyEl.hidden = true;
      historyEl.classList.remove("is-editing");
      historySlot?.classList.remove("is-open");
      return;
    }
    const listHost = historyEl.querySelector(".history-list") ?? historyEl;
    const editing = historyEl.classList.contains("is-editing");
    const zh = document.documentElement.lang !== "en";
    listHost.textContent = "";
    if (list.length === 0) {
      // 没有记录也占一行：点了要有反应，而不是什么都不弹。
      historyEl.classList.remove("is-editing");
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = zh ? "还没有搜索记录" : "No searches yet";
      listHost.append(empty);
      if (historyHeadEl) historyHeadEl.hidden = true;
    } else {
      list.forEach((text) => {
        const row = document.createElement("div");
        row.className = "history-item";
        row.setAttribute("role", "button");
        row.tabIndex = 0;
        row.innerHTML = `${HISTORY_ICON}<span class="history-label"></span><span class="row-del" role="button" tabindex="0" aria-label="删除这条记录" hidden>×</span>`;
        const label = row.querySelector<HTMLElement>(".history-label");
        if (label) label.textContent = text;
        const activate = () => {
          if (historyEl.classList.contains("is-editing")) return;
          inputEl.value = text;
          setHistoryOpen(false);
          formEl.requestSubmit();
        };
        // mousedown beats blur, so the click always lands.
        row.addEventListener("pointerdown", (e) => {
          if ((e.target as Element).closest(".row-del")) return;
          e.preventDefault();
        });
        row.addEventListener("click", activate);
        row.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            activate();
          }
        });
        const del = row.querySelector<HTMLElement>(".row-del");
        if (del) {
          del.hidden = !editing;
          del.addEventListener("pointerdown", (e) => e.stopPropagation());
          del.addEventListener("click", (event) => {
            event.stopPropagation();
            writeHistory(readHistory().filter((x) => x !== text));
            renderHistory();
          });
        }
        listHost.append(row);
      });
      if (historyHeadEl) historyHeadEl.hidden = false;
      if (historyManageEl) {
        historyManageEl.innerHTML = editing ? MANAGE_DONE_ICON : MANAGE_TRASH_ICON;
        historyManageEl.setAttribute(
          "aria-label",
          editing ? (zh ? "完成" : "Done") : zh ? "管理搜索记录" : "Manage searches",
        );
      }
    }
    historyEl.hidden = false;
    historySlot?.classList.add("is-open");
    updateHistoryCount();
  }

  function moveHistory(step: number) {
    if (!historyEl || historyEl.hidden) return;
    const items = [...historyEl.querySelectorAll<HTMLElement>(".history-item")];
    if (items.length === 0) return;
    historyIndex = (historyIndex + step + items.length + 1) % (items.length + 1);
    if (historyIndex === items.length) historyIndex = -1;
    items.forEach((el, i) => el.classList.toggle("is-active", i === historyIndex));
    if (historyIndex >= 0) {
      const label = items[historyIndex].querySelector<HTMLElement>(".history-label");
      inputEl.value = label?.textContent?.trim() ?? inputEl.value;
    }
  }

  const historyEl = document.querySelector<HTMLElement>("#history");
  const historyManageEl = document.querySelector<HTMLButtonElement>("#history-manage");
  const historyHeadEl = document.querySelector<HTMLElement>("#history-head");
  const historySlot = document.querySelector<HTMLElement>("#history-slot");
  const historyCountEl = document.querySelector<HTMLElement>("#history-count");
  const updateHistoryCount = moreCountFor(
    historyEl?.querySelector<HTMLElement>(".history-list") ?? null,
    historyCountEl,
  );

  // 垃圾桶 = 删除模式开关：打开后每行右上角出现叉号。
  historyManageEl?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!historyEl) return;
    historyEl.classList.toggle("is-editing");
    renderHistory();
  });

  // Selection pill: a lerp that follows the hovered row, like the menu's.
  let histY = 4;
  let histTargetY = 4;
  let histH = 32;
  let histRaf = 0;
  function histStep() {
    histRaf = 0;
    const delta = histTargetY - histY;
    histY += delta * 0.32;
    if (Math.abs(delta) < 0.5) histY = histTargetY;
    historyEl?.style.setProperty("--hist-y", `${histY.toFixed(2)}px`);
    historyEl?.style.setProperty("--hist-h", `${histH}px`);
    if (histY !== histTargetY) histRaf = requestAnimationFrame(histStep);
  }
  // 药丸挂在面板上、行住内层滚动列表里，位置一律用两者的 rect 差值算，
  // 这样滚动、换行、字号变化都不会算错。
  let hoveredItem: HTMLElement | null = null;
  const placeLens = (item: HTMLElement | null) => {
    if (!item || !historyEl) return;
    const hr = historyEl.getBoundingClientRect();
    const ir = item.getBoundingClientRect();
    // 药丸比行高出一圈（和引擎菜单那颗一个比例：行 29 → 41）
    histH = Math.round(ir.height) + 18;
    histTargetY = ir.top - hr.top + (ir.height - histH) / 2;
    if (!historyEl.hasAttribute("data-init")) {
      historyEl.setAttribute("data-init", "1");
      histY = histTargetY;
    }
    historyEl.classList.add("is-lens");
    if (!histRaf) histRaf = requestAnimationFrame(histStep);
  };
  historyEl?.addEventListener("pointermove", (event) => {
    const item = (event.target as Element).closest(".history-item") as HTMLElement | null;
    if (!item) return;
    hoveredItem = item;
    placeLens(item);
  });
  // 滚动时药丸跟着行走，否则会停在滚动前的位置
  historyEl?.querySelector(".history-list")?.addEventListener("scroll", () => {
    if (hoveredItem && historyEl?.classList.contains("is-lens")) placeLens(hoveredItem);
  });
  historyEl?.addEventListener("pointerleave", () => historyEl?.classList.remove("is-lens"));

  const formEl = form;
  const inputEl = input;
  const sendEl = formEl.querySelector<HTMLButtonElement>(".send");
  let submitSeq = 0;

  // 网速慢时 location.assign 之后本页会一直留着，什么都不会发生。
  // 所以先把按钮切进等待态（沿边扫一段强调色光弧），再交棒给浏览器。
  const markSearching = () => {
    sendEl?.classList.add("is-busy");
    formEl.setAttribute("aria-busy", "true");
  };
  const clearSearching = () => {
    sendEl?.classList.remove("is-busy");
    formEl.removeAttribute("aria-busy");
  };
  // 从 bfcache 回退：导航其实没发生，等待态要摘掉。
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) clearSearching();
  });

  formEl.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = inputEl.value.trim();
    if (!text) {
      input.focus();
      return;
    }
    recordHistory(text);
    if (historyEl) historyEl.hidden = true;
    // 只放行 http/https：javascript:、data: 这类协议不该从地址框里进去。
    const explicit = /^https?:\/\//i.test(text);
    const domain = /^[\w-]+(\.[\w-]+)+([/?#].*)?$/i.test(text);
    const url = explicit
      ? text
      : domain
        ? `https://${text}`
        : engineUrl(engineId, text);
    markSearching();
    // 两帧再导航：同一个任务里改完类名立刻跳转，浏览器可能一次都没画。
    // 两帧 ≈ 32ms，人手感觉不到，却保证光弧先亮起来。
    const seq = ++submitSeq;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (seq === submitSeq) location.assign(url);
      });
    });
  });

  // Clicking the composer's padding should still land in the input.
  form.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("button, .engine-menu")) {
      return;
    }
    input.focus();
  });
}

// ── quick access (search ⇄ favorites) ────────────────────────────────────
const modeToggle = document.querySelector<HTMLButtonElement>("#mode-toggle");
const quickPanel = document.querySelector<HTMLElement>("#quick-panel");
const quickGrid = document.querySelector<HTMLElement>("#quick-grid");
const quickCountEl = document.querySelector<HTMLElement>("#quick-count");
const updateQuickCount = moreCountFor(quickGrid, quickCountEl);
const quickForm = document.querySelector<HTMLFormElement>("#quick-form");
const quickName = document.querySelector<HTMLInputElement>("#quick-name");
const quickUrlInput = document.querySelector<HTMLInputElement>("#quick-url");
const quickCancel = document.querySelector<HTMLButtonElement>("#quick-cancel");
const quickError = document.querySelector<HTMLElement>("#quick-error");
const quickEmpty = document.querySelector<HTMLElement>("#quick-empty");

let quickLinks: QuickLink[] = settingsNow.quickLinks;
let editingQuick: QuickLink | null = null;

/** First visible character for the avatar; falls back to the host's initial. */
function quickInitial(name: string, url: string): string {
  const first = [...name.trim()][0];
  if (first) return first.toUpperCase();
  try {
    return new URL(url).hostname.replace(/^www\./, "").charAt(0).toUpperCase() || "?";
  } catch {
    return "?";
  }
}

/** 当前色系的强调色（--glow）的色相：图标和字母底板都跟着它走。 */
function accentHue(): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--glow");
  const parts = raw.split(/[\s,]+/).map(Number);
  if (parts.length < 3 || !parts.slice(0, 3).every(Number.isFinite)) return 223;
  const [h] = rgbToHsl(parts[0], parts[1], parts[2]);
  return h;
}

function newQuickId(): string {
  return `q${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

// ── site icons ────────────────────────────────────────────────────────────
// Chromium 自带 favicon 服务（manifest 的 "favicon" 权限）：从浏览器的图标
// 缓存里取，不发网络请求，也不依赖 Google 的 favicon 接口。取到后在 canvas
// 里把图标整体偏向站点主体色，再作为头像显示。
const ICON_SIZE = 64;
const iconCache = new Map<string, { src: string; hue: number } | null>();

/**
 * Chromium's favicon service returns the same generic "document" glyph for sites
 * it has never seen. Loading that glyph as if it were a site icon makes every
 * bookmark look identical, so finger-print the default once and treat a match
 * as "no icon" (the letter avatar is better).
 */
const DEFAULT_ICON_URL = "https://invalid.invalid/";
let defaultIconPromise: Promise<Uint8ClampedArray | null> | null = null;

function iconFingerprint(img: HTMLImageElement): Uint8ClampedArray | null {
  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, ICON_SIZE, ICON_SIZE);
  return ctx.getImageData(0, 0, ICON_SIZE, ICON_SIZE).data;
}

function defaultIconFingerprint(): Promise<Uint8ClampedArray | null> {
  if (defaultIconPromise) return defaultIconPromise;
  defaultIconPromise = new Promise((resolve) => {
    const api = (globalThis as ChromeRuntimeLike).chrome;
    if (!api?.runtime?.getURL) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(iconFingerprint(img));
    img.onerror = () => resolve(null);
    img.src = api.runtime.getURL(
      `_favicon/?pageUrl=${encodeURIComponent(DEFAULT_ICON_URL)}&size=${ICON_SIZE}`,
    );
    window.setTimeout(() => resolve(null), 3000);
  });
  return defaultIconPromise;
}

function sameIcon(a: Uint8ClampedArray | null, b: Uint8ClampedArray | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 4) {
    if (
      Math.abs(a[i] - b[i]) > 6 ||
      Math.abs(a[i + 1] - b[i + 1]) > 6 ||
      Math.abs(a[i + 2] - b[i + 2]) > 6 ||
      Math.abs(a[i + 3] - b[i + 3]) > 6
    ) {
      return false;
    }
  }
  return true;
}

interface ChromeRuntimeLike {
  chrome?: { runtime?: { getURL?: (path: string) => string } };
}

function faviconUrl(link: QuickLink): string | null {
  const api = (globalThis as ChromeRuntimeLike).chrome;
  if (!api?.runtime?.getURL) return null;
  return api.runtime.getURL(
    `_favicon/?pageUrl=${encodeURIComponent(link.url)}&size=${ICON_SIZE}`,
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s, l];
}

interface IconShape {
  /** 不透明像素占整块画布的比例。满幅徽标接近 1，镂空字形远低于它。 */
  coverage: number;
  /** 不透明像素里明显偏暗 / 明显偏亮的比例。 */
  dark: number;
  light: number;
}

/**
 * 量一下图标的形状特征：覆盖度 + 明暗两端的占比。
 *
 * 只看"有没有颜色"分不出两类图标——Kimi 是黑底白字的满幅徽标，几乎没有彩色，
 * 但直接按单色剪影整块染色会把白字吃掉；GitHub 是镂空的纯字形，剪影才对。
 * 差别在覆盖度和明暗分布：徽标满幅铺开且同时有暗底与亮字，字形则覆盖率低、
 * 只有一种明度。
 */
function iconShape(ctx: CanvasRenderingContext2D, size: number): IconShape {
  const data = ctx.getImageData(0, 0, size, size).data;
  const total = size * size;
  let opaque = 0;
  let dark = 0;
  let light = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    opaque += 1;
    const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    if (lum < 60) dark += 1;
    else if (lum > 200) light += 1;
  }
  if (!opaque) return { coverage: 0, dark: 0, light: 0 };
  return { coverage: opaque / total, dark: dark / opaque, light: light / opaque };
}

/** 满幅 + 暗底亮字 → 双色徽标，必须保留内部对比，不能整块染色。 */
function isTwoToneBadge(shape: IconShape): boolean {
  return shape.coverage > 0.6 && shape.light > 0.05 && shape.dark > 0.2;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
      : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/**
 * 双色徽标：按明度把暗部映射到强调色的深端、亮部映射到浅端。
 * 白字仍是亮的，黑底仍在暗端，形状没丢；色相跟着当前主题走。
 */
function tintTwoTone(ctx: CanvasRenderingContext2D, size: number, hue: number) {
  const image = ctx.getImageData(0, 0, size, size);
  const data = image.data;
  const [dr, dg, db] = hslToRgb(hue, 0.45, 0.3);
  const [lr, lg, lb] = hslToRgb(hue, 0.7, 0.93);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 8) continue;
    const t = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
    data[i] = dr + (lr - dr) * t;
    data[i + 1] = dg + (lg - dg) * t;
    data[i + 2] = db + (lb - db) * t;
  }
  ctx.putImageData(image, 0, 0);
}

/**
 * 大部分不透明像素是黑/白/灰 → 单色图标（GitHub、Apple…）。
 * 单色图标用实心强调色剪影；有颜色的图标保留明暗、只换色相。
 */
function isMonochromeIcon(ctx: CanvasRenderingContext2D, size: number): boolean {
  const data = ctx.getImageData(0, 0, size, size).data;
  let opaque = 0;
  let neutral = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    opaque += 1;
    const R = data[i];
    const G = data[i + 1];
    const B = data[i + 2];
    const max = Math.max(R, G, B);
    const min = Math.min(R, G, B);
    const sat = (max - min) / 255;
    const lum = R * 0.299 + G * 0.587 + B * 0.114;
    if (sat < 0.16 || lum < 24 || lum > 232) neutral += 1;
  }
  return opaque > 0 && neutral / opaque >= 0.7;
}

/**
 * 图标处理：
 *  - 单色图标 → 实心剪影（source-in 只保留 alpha 形状）
 *  - 彩色图标 → 保留原色，只轻降饱和并加一点顶部高光。
 *
 * 以前对彩色图标做 saturation 去色 + color 整体重染，结果是「白 logo + 彩色
 * 圆角底」这类图标（Kimi、B站、DeepSeek）logo 和底色变成同一色相、只剩明度
 * 差，32px 下糊成一团色块。保留原色即可分辨。
 *
 * 绘制尺寸不超过源图：从 32px 源图放大到 64 只会更糊。
 */
/**
 * 双色调 + 亮度归一化。
 *
 * 只做双色调还不够：「透明底 + 深色字形」的图标平均亮度低，「满幅彩底 + 白色图形」
 * 的图标平均亮度高，并排时后者明显更亮。所以先量出这个图标的平均亮度，
 * 再把整张图平移，让每个图标的平均亮度都落在 0.5，对比度按 gain 保留。
 */
function applyDuotone(ctx: CanvasRenderingContext2D, hue: number) {
  const { width, height } = ctx.canvas;
  const img = ctx.getImageData(0, 0, width, height);
  const px = img.data;

  let sum = 0;
  let count = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 8) continue;
    sum += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
    count += 1;
  }
  const mean = count ? sum / count : 0.5;
  const gain = 1.35;

  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 8) continue;
    const lum = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
    const l = Math.min(0.86, Math.max(0.18, 0.5 + (lum - mean) * gain));
    const [r, g, b] = hslToRgb(hue, 0.62, l);
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
}

function tintIcon(img: HTMLImageElement): { src: string; hue: number } | null {
  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const natural = Math.max(img.naturalWidth || ICON_SIZE, img.naturalHeight || ICON_SIZE);
  const drawSize = Math.min(ICON_SIZE, natural);
  const offset = (ICON_SIZE - drawSize) / 2;
  const draw = (filter: string) => {
    ctx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
    ctx.imageSmoothingQuality = "high";
    ctx.filter = filter;
    ctx.drawImage(img, offset, offset, drawSize, drawSize);
    ctx.filter = "none";
  };
  draw("none");
  const hue = accentHue();
  if (isMonochromeIcon(ctx, ICON_SIZE)) {
    if (isTwoToneBadge(iconShape(ctx, ICON_SIZE))) {
      // 黑底白字这类满幅徽标：整块染色会把字吃掉，按明度做双色映射
      tintTwoTone(ctx, ICON_SIZE, hue);
    } else {
      // 镂空字形：浅强调色剪影（不是一块实心深色）
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = `hsl(${hue} 62% 64%)`;
      ctx.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
    }
  } else {
    draw("saturate(0.85)");
    if (settingsNow.iconTint === "accent") {
      // 可选：把品牌色统一成强调色。用 color 混合只替换色相、保留原图明暗，
      // 盖半透明色会变成一层"膜"，色相其实没动。
      // 先灰度再把对比拉高，然后统一上主题色：色相只有一个，
      // 同时把"彩色底 + 白色图形"这类图标的明度差拉开，避免糊成一坨。
      // 双色调：饱和度固定，只让明度跟着原图走。
      // 混合模式做不到这一点——明度高的图标看着总是更淡。
      applyDuotone(ctx, hue);
    }
  }
  // 顶部高光：给图标一点玻璃/光感（只作用在已有像素上）
  const gloss = ctx.createLinearGradient(0, 0, 0, ICON_SIZE);
  gloss.addColorStop(0, "rgba(255, 255, 255, 0.30)");
  gloss.addColorStop(0.5, "rgba(255, 255, 255, 0.05)");
  gloss.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.globalCompositeOperation = "source-atop";
  ctx.fillStyle = gloss;
  ctx.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
  return { src: canvas.toDataURL("image/png"), hue };
}

function applyQuickIcon(avatar: HTMLElement, entry: { src: string; hue: number }) {
  if (!avatar.isConnected) return;
  const img = avatar.querySelector<HTMLImageElement>(".quick-icon");
  if (!img) return;
  avatar.style.setProperty("--h", String(Math.round(entry.hue)));
  img.src = entry.src;
  avatar.classList.add("has-icon");
}

function loadQuickIcon(link: QuickLink, avatar: HTMLElement) {
  const cached = iconCache.get(link.url);
  if (cached === null) return;
  if (cached) {
    applyQuickIcon(avatar, cached);
    return;
  }
  const src = faviconUrl(link);
  if (!src) return;
  const img = new Image();
  img.decoding = "async";
  img.onload = async () => {
    try {
      const fingerprint = iconFingerprint(img);
      const fallback = await defaultIconFingerprint();
      if (fallback && sameIcon(fingerprint, fallback)) {
        iconCache.set(link.url, null); // 浏览器没这个站点的图标：保留首字母
        return;
      }
      const tinted = tintIcon(img);
      iconCache.set(link.url, tinted);
      if (tinted) applyQuickIcon(avatar, tinted);
    } catch {
      iconCache.set(link.url, null);
    }
  };
  img.onerror = () => iconCache.set(link.url, null);
  img.src = src;
}

function renderQuickLinks() {
  if (!quickGrid) return;
  quickGrid.textContent = "";
  for (const link of quickLinks) {
    const cell = document.createElement("span");
    cell.className = "quick-cell";

    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "quick-tile";
    tile.dataset.id = link.id;
    tile.setAttribute("aria-label", link.name);

    const hue = accentHue();
    const avatar = document.createElement("span");
    avatar.className = "quick-avatar";
    avatar.style.setProperty("--h", String(hue));
    const letter = document.createElement("span");
    letter.className = "quick-letter";
    letter.textContent = quickInitial(link.name, link.url);
    const icon = document.createElement("img");
    icon.className = "quick-icon";
    icon.alt = "";
    icon.width = 32;
    icon.height = 32;
    avatar.append(letter, icon);

    const label = document.createElement("span");
    label.className = "quick-name";
    label.textContent = link.name;

    tile.append(avatar, label);
    // 拖拽结束时浏览器还会补一个 click；刚放下就先别开页面。
    tile.addEventListener("click", () => {
      if (performance.now() - quickDragMovedAt < 320) return;
      openTab(link.url);
    });
    // 键盘也能排序：Alt + ←/→ 把这一格往前/往后挪一位。
    tile.addEventListener("keydown", (event) => {
      if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      moveQuickLink(link.id, event.key === "ArrowLeft" ? -1 : 1);
    });

    const actions = document.createElement("span");
    actions.className = "quick-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "quick-edit";
    edit.setAttribute("aria-label", `Edit ${link.name}`);
    edit.textContent = "✎";
    edit.addEventListener("click", (event) => {
      event.stopPropagation();
      openQuickForm(link);
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "quick-del";
    del.setAttribute("aria-label", `Delete ${link.name}`);
    del.textContent = "×";
    del.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteQuickLink(link.id);
    });
    actions.append(edit, del);
    cell.append(tile, actions);
    quickGrid.append(cell);
    loadQuickIcon(link, avatar);
  }

  const addCell = document.createElement("span");
  addCell.className = "quick-cell";
  const add = document.createElement("button");
  add.type = "button";
  add.id = "quick-add";
  add.className = "quick-tile quick-add";
  add.setAttribute("aria-label", "Add shortcut");
  const plus = document.createElement("span");
  plus.className = "quick-add-plus";
  plus.setAttribute("aria-hidden", "true");
  plus.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
  add.append(plus);
  if (quickLinks.length >= QUICK_LINKS_MAX) {
    add.disabled = true;
    add.setAttribute("aria-disabled", "true");
    add.setAttribute("aria-label", `Add shortcut — up to ${QUICK_LINKS_MAX} shortcuts`);
  }
  add.addEventListener("click", () => openQuickForm(null));
  addCell.append(add);
  quickGrid.append(addCell);

  if (quickEmpty) quickEmpty.hidden = quickLinks.length > 0;
  updateQuickCount();
}

// ── quick links: drag to reorder ─────────────────────────────────────────
// 网格的 DOM 顺序就是 quickLinks 的顺序。按住移动超过 6px 才算拖拽，
// 否则仍然是一次普通点击；被拖的那格留在原位当占位框，跟手的是它的克隆件，
// 其余磁贴用 FLIP 平移让位。
const QUICK_DRAG_THRESHOLD = 6;
let quickDragMovedAt = 0;
let quickDragPending: {
  pointerId: number;
  tile: HTMLElement;
  cell: HTMLElement;
  startX: number;
  startY: number;
} | null = null;
let quickDrag: {
  pointerId: number;
  cell: HTMLElement;
  ghost: HTMLElement;
  startX: number;
  startY: number;
} | null = null;

function quickLinkCells(): HTMLElement[] {
  if (!quickGrid) return [];
  return [...quickGrid.querySelectorAll<HTMLElement>(".quick-cell")].filter((cell) =>
    Boolean(cell.querySelector(".quick-tile[data-id]")),
  );
}

/** 拖动时落点应该插到第几格（在「除去被拖那格」的序列里）。 */
function quickDropIndex(x: number, y: number, dragCell: HTMLElement): number {
  const others = quickLinkCells().filter((cell) => cell !== dragCell);
  if (!others.length) return 0;
  let best = 0;
  let bestDist = Infinity;
  others.forEach((cell, index) => {
    const r = cell.getBoundingClientRect();
    // 点到矩形的最短距离：落在格子里就是 0
    const dx = Math.max(r.left - x, 0, x - r.right);
    const dy = Math.max(r.top - y, 0, y - r.bottom);
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = index;
    }
  });
  const r = others[best].getBoundingClientRect();
  return x > r.left + r.width / 2 ? best + 1 : best;
}

function quickPlaceDragged(cell: HTMLElement, before: Element | null) {
  if (!quickGrid) return;
  if ((cell.nextElementSibling ?? null) === before) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cells = [...quickGrid.children] as HTMLElement[];
  const from = reduce ? null : new Map(cells.map((item) => [item, item.getBoundingClientRect()]));
  quickGrid.insertBefore(cell, before);
  if (!from) return;
  for (const item of cells) {
    if (item === cell) continue;
    const beforeRect = from.get(item);
    if (!beforeRect) continue;
    const afterRect = item.getBoundingClientRect();
    const dx = beforeRect.left - afterRect.left;
    const dy = beforeRect.top - afterRect.top;
    if (!dx && !dy) continue;
    item.style.transition = "none";
    item.style.transform = `translate(${dx}px, ${dy}px)`;
    requestAnimationFrame(() => {
      item.style.transition = "transform 170ms cubic-bezier(0.2, 0.7, 0.3, 1)";
      item.style.transform = "";
      window.setTimeout(() => {
        item.style.transition = "";
      }, 190);
    });
  }
}

/** 靠近网格上下边缘时自动滚，否则拖不到被裁掉的那几排。 */
function quickAutoScroll(clientY: number) {
  if (!quickGrid) return;
  const r = quickGrid.getBoundingClientRect();
  if (clientY < r.top + 28) quickGrid.scrollTop -= 12;
  else if (clientY > r.bottom - 28) quickGrid.scrollTop += 12;
}

function startQuickDrag(event: PointerEvent) {
  if (!quickDragPending || !quickGrid) return;
  const { tile, cell, pointerId, startX, startY } = quickDragPending;
  quickDragPending = null;
  const rect = tile.getBoundingClientRect();
  const ghost = tile.cloneNode(true) as HTMLElement;
  ghost.classList.add("quick-ghost");
  ghost.removeAttribute("data-id");
  ghost.style.left = `${rect.left}px`;
  ghost.style.top = `${rect.top}px`;
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  document.body.append(ghost);
  document.documentElement.classList.add("is-quick-dragging");
  cell.classList.add("is-dragging");
  quickDrag = { pointerId, cell, ghost, startX, startY };
  try {
    quickGrid.setPointerCapture(pointerId);
  } catch {
    // 某些浏览器在合成事件上拒绝捕获，不影响 window 上的监听
  }
}

function finishQuickDrag(commit: boolean) {
  quickDragPending = null;
  const drag = quickDrag;
  if (!drag) return;
  quickDrag = null;
  quickDragMovedAt = performance.now();
  drag.ghost.remove();
  document.documentElement.classList.remove("is-quick-dragging");
  drag.cell.classList.remove("is-dragging");
  try {
    quickGrid?.releasePointerCapture(drag.pointerId);
  } catch {
    // 已经自动释放
  }
  if (!commit) {
    renderQuickLinks();
    return;
  }
  const byId = new Map(quickLinks.map((link) => [link.id, link]));
  const ordered = quickLinkCells()
    .map((cell) => cell.querySelector<HTMLElement>(".quick-tile[data-id]")?.dataset.id ?? "")
    .map((id) => byId.get(id))
    .filter((link): link is QuickLink => Boolean(link));
  const changed =
    ordered.length === quickLinks.length &&
    ordered.some((link, index) => link.id !== quickLinks[index].id);
  if (!changed) return;
  quickLinks = saveSettings({ ...loadSettings(), quickLinks: ordered }).quickLinks;
}

window.addEventListener("pointermove", (event) => {
  if (quickDragPending && event.pointerId === quickDragPending.pointerId) {
    const dx = event.clientX - quickDragPending.startX;
    const dy = event.clientY - quickDragPending.startY;
    if (Math.hypot(dx, dy) >= QUICK_DRAG_THRESHOLD) startQuickDrag(event);
  }
  if (!quickDrag || event.pointerId !== quickDrag.pointerId) return;
  event.preventDefault();
  quickDrag.ghost.style.transform = `translate3d(${event.clientX - quickDrag.startX}px, ${
    event.clientY - quickDrag.startY
  }px, 0) scale(1.04)`;
  quickAutoScroll(event.clientY);
  const index = quickDropIndex(event.clientX, event.clientY, quickDrag.cell);
  const others = quickLinkCells().filter((cell) => cell !== quickDrag!.cell);
  const before = others[index] ?? quickGrid?.lastElementChild ?? null;
  quickPlaceDragged(quickDrag.cell, before);
});

window.addEventListener("pointerup", (event) => {
  if (quickDragPending && event.pointerId === quickDragPending.pointerId) {
    quickDragPending = null;
    return;
  }
  if (quickDrag && event.pointerId === quickDrag.pointerId) finishQuickDrag(true);
});

window.addEventListener("pointercancel", (event) => {
  if (quickDragPending && event.pointerId === quickDragPending.pointerId) {
    quickDragPending = null;
    return;
  }
  if (quickDrag && event.pointerId === quickDrag.pointerId) finishQuickDrag(false);
});

quickGrid?.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  const target = event.target as Element | null;
  if (!target || target.closest(".quick-actions, #quick-add")) return;
  const tile = target.closest<HTMLElement>(".quick-tile[data-id]");
  const cell = tile?.closest<HTMLElement>(".quick-cell");
  if (!tile || !cell) return;
  quickDragPending = {
    pointerId: event.pointerId,
    tile,
    cell,
    startX: event.clientX,
    startY: event.clientY,
  };
});

// 头像 <img> 会触发原生拖图，把 pointer 拖拽抢走。
quickGrid?.addEventListener("dragstart", (event) => event.preventDefault());

function moveQuickLink(id: string, delta: number) {
  const index = quickLinks.findIndex((link) => link.id === id);
  const next = index + delta;
  if (index < 0 || next < 0 || next >= quickLinks.length) return;
  const arr = [...quickLinks];
  const [item] = arr.splice(index, 1);
  arr.splice(next, 0, item);
  quickLinks = saveSettings({ ...loadSettings(), quickLinks: arr }).quickLinks;
  renderQuickLinks();
  quickGrid
    ?.querySelector<HTMLElement>(`.quick-tile[data-id="${id}"]`)
    ?.focus();
}

function openQuickForm(link: QuickLink | null) {
  editingQuick = link;
  if (!quickForm) return;
  quickForm.hidden = false;
  if (quickName) quickName.value = link?.name ?? "";
  if (quickUrlInput) quickUrlInput.value = link?.url ?? "";
  if (quickError) quickError.textContent = "";
  quickName?.focus();
}

function closeQuickForm() {
  editingQuick = null;
  if (quickForm) quickForm.hidden = true;
  if (quickError) quickError.textContent = "";
  if (quickName) quickName.value = "";
  if (quickUrlInput) quickUrlInput.value = "";
}

function commitQuickForm() {
  const name = (quickName?.value ?? "").trim().slice(0, 24);
  const url = normalizeQuickUrl(quickUrlInput?.value ?? "");
  const zh = document.documentElement.lang !== "en";
  if (!name) {
    if (quickError) quickError.textContent = zh ? "请填写名称" : "Name is required";
    return;
  }
  if (!url) {
    if (quickError)
      quickError.textContent = zh ? "网址要以 http(s):// 开头" : "Enter an http(s) URL";
    return;
  }
  const next = [...quickLinks];
  let targetId = "";
  if (editingQuick) {
    const index = next.findIndex((item) => item.id === editingQuick!.id);
    if (index >= 0) {
      next[index] = { ...next[index], name, url };
      targetId = next[index].id;
    } else {
      targetId = newQuickId();
      next.push({ id: targetId, name, url });
    }
  } else {
    if (next.length >= QUICK_LINKS_MAX) {
      if (quickError)
        quickError.textContent = zh
          ? `最多 ${QUICK_LINKS_MAX} 个快捷入口`
          : `Up to ${QUICK_LINKS_MAX} shortcuts`;
      return;
    }
    targetId = newQuickId();
    next.push({ id: targetId, name, url });
  }
  // 以 saveSettings 的规范化结果为准：去重、截断都在那里发生。
  quickLinks = saveSettings({ ...loadSettings(), quickLinks: next }).quickLinks;
  closeQuickForm();
  renderQuickLinks();
  const tile =
    quickGrid?.querySelector<HTMLElement>(`.quick-tile[data-id="${targetId}"]`) ??
    quickGrid?.querySelector<HTMLElement>("#quick-add");
  tile?.focus();
}

function deleteQuickLink(id: string) {
  if (editingQuick?.id === id) closeQuickForm();
  quickLinks = saveSettings({
    ...loadSettings(),
    quickLinks: quickLinks.filter((item) => item.id !== id),
  }).quickLinks;
  renderQuickLinks();
}

/** 切换键的图标与提示：点击瞬间就切到目标态，不等小字/大字动画。 */
function syncModeToggle(on: boolean) {
  modeToggle?.setAttribute("aria-pressed", String(on));
  modeToggle?.setAttribute("aria-label", on ? "Search" : "Shortcuts");
}

function applyQuickMode(on: boolean) {
  document.documentElement.classList.toggle("quick", on);
  syncModeToggle(on);
  quickPanel?.toggleAttribute("inert", !on);
  quickPanel?.setAttribute("aria-hidden", on ? "false" : "true");
  // 隐藏的搜索框也必须 inert，否则 Tab 会落进看不见的输入框
  form?.toggleAttribute("inert", on);
  // View Transitions 共享元素：同一时刻只有一个元素带 view-transition-name
  form?.classList.toggle("is-mode-active", !on);
  quickPanel?.classList.toggle("is-mode-active", on);
  const eyebrowEl = document.querySelector<HTMLElement>("#eyebrow");
  closeQuickForm();
  if (on) {
    // 两个模式共用中央区域，切过去时把正在展开的搜索面板收掉。
    closeImageCard();
    requestAnimationFrame(updateQuickCount);
    const hist = document.querySelector<HTMLElement>("#history");
    if (hist) hist.hidden = true;
    document.querySelector<HTMLElement>("#history-slot")?.classList.remove("is-open");
    if (eyebrowEl) eyebrowEl.textContent = "QUICK ACCESS";
    // 切换时大字退格比刷新键快 1.5 倍，让切换更利落。
    paintHint(true, true, 1.5);
    input?.blur();
    renderQuickLinks();
    quickPanel?.focus();
  } else {
    paintEngine();
    paintHint(true, true, 1.5);
  }
}

/** 设置里选的是单档或随机；random 每次都重新抽。 */
function switchPreference(): SwitchAnimId {
  const pref = loadSettings().switchAnim;
  if (pref !== "random") return pref as SwitchAnimId;
  return SWITCH_ANIMS[Math.floor(Math.random() * SWITCH_ANIMS.length)];
}

function setSwitchAttr(effect: SwitchAnimId) {
  document.documentElement.dataset.switch = effect;
}

async function switchQuickMode(on: boolean) {
  // 图标即刻翻面；html.quick 仍等小字退场后再切，整个面板的过渡节奏不变。
  syncModeToggle(on);
  if (prefersReducedMotion()) {
    setSwitchAttr("scale");
    applyQuickMode(on);
    return;
  }
  const effect = switchPreference();
  setSwitchAttr(effect);
  // 切换键 = 刷新键：小字先退场，换过模式后再入场；大字在 apply 里退格重打。
  const textStart = await textFxOut();
  const apply = () => {
    applyQuickMode(on);
    textFxIn(textStart);
  };
  if (effect === "vt" || effect === "vt-morph") {
    if (document.hidden || typeof document.startViewTransition !== "function") {
      apply();
      return;
    }
    try {
      document.startViewTransition(apply);
    } catch {
      apply();
    }
    return;
  }
  apply();
}

/* 初次加载先按设置摆好 CSS 方案（random 先用 fade，真正抽取在每次切换时） */
setSwitchAttr(settingsNow.switchAnim === "random" ? "scale" : settingsNow.switchAnim);

modeToggle?.addEventListener("click", () => {
  void switchQuickMode(!document.documentElement.classList.contains("quick"));
});

quickForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  commitQuickForm();
});
quickCancel?.addEventListener("click", () => closeQuickForm());

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  // Esc 是取消中文输入法候选词的常用键，不能顺手把整个表单关掉
  if (event.isComposing || event.keyCode === 229) return;
  if (!document.documentElement.classList.contains("quick")) return;
  event.preventDefault();
  if (quickForm && !quickForm.hidden) closeQuickForm();
  else void switchQuickMode(false);
});

quickLinks = settingsNow.quickLinks;
renderQuickLinks();

// ── corner actions ───────────────────────────────────────────────────────
type ChromeLike = {
  runtime?: {
    openOptionsPage?: () => void;
    getURL?: (path: string) => string;
  };
  tabs?: {
    create?: (details: { url: string }) => void;
  };
  permissions?: {
    contains?: (p: { origins?: string[] }) => Promise<boolean>;
    request?: (p: { origins?: string[] }) => Promise<boolean>;
  };
};
const chromeApi = (globalThis as { chrome?: ChromeLike }).chrome;

document.querySelector("#open-settings")?.addEventListener("click", () => {
  // Open the options page beside the new tab, never replace it.
  const url = chromeApi?.runtime?.getURL?.("options.html") ?? "./options.html";
  if (chromeApi?.tabs?.create) chromeApi.tabs.create({ url });
  else if (chromeApi?.runtime?.openOptionsPage) chromeApi.runtime.openOptionsPage();
  else window.open(url, "_blank");
});

// ── battlefield species switch (?bare=1) ──────────────────────────────────
// The bare page keeps one control: pick the species and the ocean is reseeded
// with nothing but that animal. The mix lives in the URL (?species=…), which
// the world reads once at boot, so a choice is a reload — instant at this size.
//
// theme.js sets this class early, but a cached copy of that script would leave
// the whole UI on screen; repeating it here makes the mode self-healing.
document.documentElement.classList.toggle(
  "bare",
  new URLSearchParams(location.search).get("bare") === "1",
);
const speciesBar = document.querySelector<HTMLElement>("#species-bar");
const speciesCountEl = document.querySelector<HTMLElement>("#species-count");
// 横条固定在底部正中：胶囊用视口坐标贴住它的右上角，不参与横向滚动。
const placeSpeciesCount = () => {
  if (!speciesBar || !speciesCountEl) return;
  const r = speciesBar.getBoundingClientRect();
  speciesCountEl.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
  speciesCountEl.style.bottom = `${Math.round(window.innerHeight - r.top + 8)}px`;
};
const updateSpeciesCount = moreCountFor(speciesBar, speciesCountEl, {
  horizontal: true,
  place: placeSpeciesCount,
});

if (speciesBar && document.documentElement.classList.contains("bare")) {
  const raw = new URLSearchParams(location.search).get("species");
  const weights = raw ? raw.split(",").map(Number) : [];
  const live = weights.filter((n) => Number.isFinite(n) && n > 0);
  // Only a single-species mix lights a species button; anything else is 全部.
  const activeIndex = raw && live.length === 1 ? weights.findIndex((n) => n > 0) : -1;

  function spawn(index: number | null) {
    const next = new URL(location.href);
    next.searchParams.set("bare", "1");
    if (index === null) {
      // Explicit "all": write every weight as 1 rather than dropping the param,
      // because the bare page fills an empty mix with the squid on boot.
      next.searchParams.set("species", SPECIES_LABELS.map(() => "1").join(","));
    } else {
      next.searchParams.set(
        "species",
        SPECIES_LABELS.map((_, i) => (i === index ? "1" : "0")).join(","),
      );
    }
    location.search = next.search;
  }

  const makeButton = (label: string, index: number | null, className?: string) => {
    const btn = document.createElement("button");
    btn.type = "button";
    if (className) btn.className = className;
    btn.textContent = label;
    btn.setAttribute("aria-pressed", String((index ?? -1) === activeIndex));
    btn.addEventListener("click", () => spawn(index));
    speciesBar.append(btn);
  };

  makeButton("全部", null, "is-all");
  SPECIES_LABELS.forEach((label, i) => makeButton(label, i));
  updateSpeciesCount();
  window.addEventListener("resize", updateSpeciesCount);
}

// Refresh the ocean in place: a soft rounded-rectangle white frame closes in
// from the edges, reseeds while the background is fully white, then the ocean
// returns from the centre. The search UI stays above the veil.
const refreshButton = document.querySelector<HTMLButtonElement>("#reload");
const refreshIcon = refreshButton?.querySelector("svg") ?? null;
const seedGoIcon =
  document.querySelector<SVGElement>("#seed-go svg") ?? null;
const seedInput = document.querySelector<HTMLInputElement>("#seed");

/**
 * 角上的种子输入框决定刷新用哪颗种子：
 *   有值 → 复现它；留空 → 每次换新的。
 * 页面载入时如果 URL 上钉了 ?seed=，会填进这个框里，方便分享。
 */
function seedFromInput(): number | undefined {
  return seedFromText(seedInput?.value ?? "");
}

/** 载入时把 URL 上的种子原样填进输入框（没有就不填，保持"每次随机"）。 */
function seedFromUrl(): string | undefined {
  const raw = new URLSearchParams(location.search).get("seed");
  return raw === null ? undefined : raw;
}
if (seedInput) {
  const fromUrl = seedFromUrl();
  if (fromUrl !== undefined) seedInput.value = fromUrl;

  // 有内容才拉长；空着就缩回方块
  const dock = seedInput.closest<HTMLElement>(".seed-dock");
  const syncSeedShape = () =>
    dock?.classList.toggle("is-wide", seedInput.value.trim() !== "");
  seedInput.addEventListener("input", syncSeedShape);
  syncSeedShape();

  document
    .getElementById("seed-go")
    ?.addEventListener("click", () => refreshOcean());
  // 回车即按这颗种子重新开海
  seedInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    seedInput.blur();
    refreshOcean();
  });
}

const veil = document.querySelector<HTMLElement>(".refresh-veil");
const hole = document.querySelector<SVGRectElement>("#refresh-hole");
let refreshing = false;

/** Rounded-rectangle radius before the capsule morph begins. */
const HOLE_RADIUS = 64;
/** Fraction of the close at which the hole has become a full capsule. */
const CAPSULE_AT = 0.62;

/**
 * p = -0.2 (hole beyond the viewport) … 1 (hole closed at the centre).
 *
 * The corner radius grows towards half the short side as the hole shrinks, so
 * the frame starts as a rounded rectangle and turns into a capsule (stadium)
 * shape on the way in — and back out on the way home. The morph completes
 * before the hole disappears behind the composer, otherwise the capsule only
 * exists where nobody can see it.
 */
function setHole(p: number) {
  if (!hole) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const insetX = (p * w) / 2;
  const insetY = (p * h) / 2;
  const width = Math.max(0, w - insetX * 2);
  const height = Math.max(0, h - insetY * 2);
  const shortHalf = Math.min(width, height) / 2;
  const t = Math.min(1, Math.max(0, p) / CAPSULE_AT);
  const morph = t * t * (3 - 2 * t);
  // `shortHalf` collapses to 0 at the centre, so the lerp ends there too and
  // the shape stays continuous through the fully-white hold.
  const radius = HOLE_RADIUS + (shortHalf - HOLE_RADIUS) * morph;
  hole.setAttribute("x", String(insetX));
  hole.setAttribute("y", String(insetY));
  hole.setAttribute("width", String(width));
  hole.setAttribute("height", String(height));
  hole.setAttribute("rx", String(Math.max(0, Math.min(shortHalf, radius))));
}

function finishRefresh() {
  refreshing = false;
  refreshButton?.classList.remove("is-refreshing");
  if (!veil) return;
  veil.classList.remove("is-active");
  veil.style.removeProperty("-webkit-mask");
  veil.style.removeProperty("mask");
  setHole(-0.2);
}

function animateHole(from: number, to: number, duration: number) {
  return new Promise<void>((resolve) => {
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      setHole(from + (to - from) * eased);
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

async function refreshOcean() {
  if (refreshing) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || !veil || !hole) {
    if (input) input.value = "";
    engine?.reseed(seedFromInput());
    paintHint(true, true);
    return;
  }
  refreshing = true;
  refreshButton?.classList.add("is-refreshing");
  // 点下去立刻开始退字：大字逐字退格、搜索框逐字清空、小字回刷，
  // 和背景刷新同时进行，不用等白幕拉开。
  void retreatInputText();
  void retreatHintText();
  const smallFx = textFxOut();
  veil.classList.add("is-active");
  // 角落的刷新键和种子框旁边的刷新键一起转
  const spin = (icon: SVGElement | null) =>
    icon?.animate(
      [{ transform: "rotate(0deg)" }, { transform: "rotate(720deg)" }],
      { duration: 1400, easing: "cubic-bezier(.22,.61,.36,1)" },
    );
  spin(refreshIcon);
  spin(seedGoIcon);

  try {
    // Edge → centre.
    await animateHole(-0.2, 1, 800);
    // Drop the mask for the hold so the whole background is solid white.
    veil.style.setProperty("-webkit-mask", "none");
    veil.style.setProperty("mask", "none");
    engine?.reseed(seedFromInput());
    await new Promise((resolve) => window.setTimeout(resolve, 300));
    // Restore the mask with the hole closed, then let it grow back out.
    veil.style.removeProperty("-webkit-mask");
    veil.style.removeProperty("mask");
    setHole(1);
    await animateHole(1, -0.2, 1000);
  } finally {
    finishRefresh();
    // 背景刷新完再把新字打回来（搜索 / 收藏夹各用自己那套），
    // 撤场是在按下刷新键时就做过的。
    paintHint(true, false);
    void smallFx.then((start) => textFxIn(start, false));
  }
}

// ── liquid-glass edge lens ────────────────────────────────────────────────
// Per-size displacement maps in the style of shuding/liquid-glass: neutral in
// the centre, pulling the backdrop inward within a band at the rounded edge.
// Applied to the element's own backdrop-filter (blur first, then displace), so
// the refraction is present at every opacity while the centre stays untouched.
// 全局「边缘扭曲」倍率，来自设置页。只影响位移强度，不改磨砂与填色。
const initialGain = loadSettings().lensGain;
let lensGain = Number.isFinite(initialGain) ? initialGain : 1;

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

interface Lens {
  url: string;
  refresh(el: HTMLElement): void;
  refreshSize(width: number, height: number): void;
  /** Drop the cached size so the next refresh rebuilds the map. */
  invalidate(): void;
}

function lensSdf(x: number, y: number, w: number, h: number, r: number) {
  const qx = Math.abs(x - w / 2) - (w / 2 - r);
  const qy = Math.abs(y - h / 2) - (h / 2 - r);
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

type LensMode = "edge" | "magnify" | "progressive" | "convex";

function createLens(
  id: string,
  radius: number,
  band: number,
  baseDepth: number,
  mode: LensMode = "edge",
): Lens {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute(
    "style",
    "position:fixed;left:0;top:0;width:0;height:0;pointer-events:none",
  );
  const defs = document.createElementNS(SVG_NS, "defs");
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.id = id;
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("colorInterpolationFilters", "sRGB");
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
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
  canvas.style.display = "none";
  let w = 0;
  let h = 0;

  function build(width: number, height: number) {
    // 真正生效的位移深度：倍率在这里乘，改设置只需重建贴图
    const depth = baseDepth * lensGain;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(width, height);
    const data = img.data;
    const raw = new Float32Array(width * height * 2);
    let p = 0;
    let max = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        let dx = 0;
        let dy = 0;
        if (mode === "magnify") {
          // Sample toward the centre: a plain magnifier, uniform all the way out.
          dx = (width / 2 - px) * depth;
          dy = (height / 2 - py) * depth;
        } else if (mode === "convex") {
          // A real lens bends harder at the rim than at the axis: the sampling
          // scale grows with radius squared, so the centre magnifies and the
          // outer ring squeezes. Without the rim term the effect only reads as
          // a uniform scale-up, which the eye barely notices.
          const rx = (px - width / 2) / (width / 2);
          const ry = (py - height / 2) / (height / 2);
          const r = Math.min(1, Math.hypot(rx, ry));
          const k = Math.min(0.78, depth * (0.55 + 1.1 * r * r));
          dx = (width / 2 - px) * k;
          dy = (height / 2 - py) * k;
        } else if (mode === "progressive") {
          // Vertical-only lens: every point on the same horizontal line gets
          // the same magnification; strongest at the row centre, easing to 1x
          // at the top/bottom edges.
          const ry = (py - height / 2) / (height / 2);
          const d = Math.min(1, Math.abs(ry));
          const s = 1 - depth * (1 - d);
          dx = 0;
          dy = (height / 2 - py) * (1 - s);
        } else {
          const s = lensSdf(px, py, width, height, radius);
          let t = (s + band) / band;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          t = t * t * (3 - 2 * t);
          const pull = t * depth;
          // Inward normal of the rounded rect (the SDF grows outward).
          const gx =
            lensSdf(x + 1.5, y + 0.5, width, height, radius) -
            lensSdf(x - 0.5, y + 0.5, width, height, radius);
          const gy =
            lensSdf(x + 0.5, y + 1.5, width, height, radius) -
            lensSdf(x + 0.5, y - 0.5, width, height, radius);
          const gl = Math.hypot(gx, gy) || 1;
          dx = (-gx / gl) * pull;
          dy = (-gy / gl) * pull;
        }
        raw[p++] = dx;
        raw[p++] = dy;
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        if (m > max) max = m;
      }
    }
    const scale = Math.max(1e-3, 2 * max);
    p = 0;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.round((raw[p++] / scale + 0.5) * 255);
      data[i + 1] = Math.round((raw[p++] / scale + 0.5) * 255);
      data[i + 2] = 128;
      data[i + 3] = 255;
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

  function refreshSize(width: number, height: number) {
    if (width < 8 || height < 8) return;
    if (width === w && height === h) return;
    w = width;
    h = height;
    build(width, height);
  }

  return {
    url: `url(#${id})`,
    invalidate() {
      w = 0;
      h = 0;
    },
    refreshSize,
    refresh(el: HTMLElement) {
      // offsetWidth/Height are the layout size, unaffected by the menu's
      // scale animation.
      refreshSize(el.offsetWidth, el.offsetHeight);
    },
  };
}

const composerEl = document.querySelector<HTMLElement>(".composer");
const composerLens = createLens("composer-lens-filter", 28, 26, 22);
// 以图搜图的面板要"和搜索框一模一样"，所以走同一条路：自己的位移图 + 内联
// backdrop-filter。用 CSS 变量那套是给其它磨砂面的，这里的口径得逐字对齐。
const imagePanelEl = document.querySelector<HTMLElement>("#image-panel");
const imagePanelLens = createLens("image-panel-lens-filter", 22, 9, 8);

function refreshComposerLens() {
  // Blur first, then displace: the edge warps the frosted backdrop, so the
  // refraction is present at every opacity (at 0 the blur terms collapse to
  // identity and only the edge bend remains).
  // --panel-a 是面板自己的磨砂透明度：暗色低透明度时给它一个 14% 下限，
  // 让填色和模糊一起上来（0 仍是 0），避免 ASCII 横条清晰地透出来。
  const base =
    "blur(calc(var(--panel-a) * 163.64px)) " +
    "saturate(calc(1 + var(--panel-a) * 2.273)) " +
    "brightness(calc(1 + var(--panel-a) * 0.545)) " +
    "contrast(calc(1 - var(--panel-a) * 0.227))";
  if (composerEl) {
    composerLens.refresh(composerEl);
    const value = `${base} ${composerLens.url}`;
    composerEl.style.setProperty("-webkit-backdrop-filter", value);
    composerEl.style.setProperty("backdrop-filter", value);
  }
  if (imagePanelEl) {
    imagePanelLens.refresh(imagePanelEl);
    const value = `${base} ${imagePanelLens.url}`;
    imagePanelEl.style.setProperty("-webkit-backdrop-filter", value);
    imagePanelEl.style.setProperty("backdrop-filter", value);
  }
}

// Rebuilding a lens map walks every pixel of the surface and PNG-encodes the
// result. ResizeObserver, window.resize and fonts.ready all used to trigger it,
// so dragging a window re-encoded the map dozens of times a second. Coalesce
// them into one rebuild after the size settles.
let lensRefreshTimer = 0;
function scheduleComposerLens() {
  window.clearTimeout(lensRefreshTimer);
  lensRefreshTimer = window.setTimeout(refreshComposerLens, 120);
}
refreshComposerLens();
new ResizeObserver(scheduleComposerLens).observe(composerEl ?? document.body);
window.addEventListener("resize", scheduleComposerLens);
document.fonts?.ready.then(scheduleComposerLens);

const menuLens = createLens("engine-menu-lens-filter", 12, 12, 6);

function refreshMenuLens() {
  if (!engineMenu) return;
  menuLens.refresh(engineMenu);
  // The pane's blur + edge lens live on the ::after glass layer, not on the
  // menu itself (a filter on the menu would make it a backdrop root and stop
  // the selection pill from sampling the row text).
  engineMenu.style.setProperty("--menu-lens-filter", menuLens.url);
}

window.addEventListener("resize", () => {
  if (engineMenu && !engineMenu.hidden) refreshMenuLens();
});

const selLens = createLens("engine-menu-selection-lens", 15, 0, 0.3, "progressive");

function refreshSelectionLens() {
  if (!engineMenu) return;
  const row = engineMenu.querySelector<HTMLElement>("[data-engine]");
  if (!row) return;
  selLens.refreshSize(engineMenu.clientWidth + 12, row.offsetHeight + 12);
  engineMenu.style.setProperty("--sel-lens-filter", selLens.url);
}

// ── frosted-surface lenses ────────────────────────────────────────────────
// The plain-frosted panes carry the same edge lens as the composer now, so
// every piece of glass reads as a lens rather than a blurred rectangle. The
// frost itself still scales with --glass-a / --button-a: at 0 the blur terms
// collapse to identity and only the edge bend is left.
const frostLenses: Array<{ lens: Lens; el: HTMLElement }> = [];

function attachFrostLens(
  id: string,
  el: Element | null,
  setOn: HTMLElement | null,
  radius: number,
  band: number,
  depth: number,
): void {
  if (!el || !setOn) return;
  const lens = createLens(id, radius, band, depth);
  frostLenses.push({ lens, el: el as HTMLElement });
  const apply = () => {
    lens.refresh(el as HTMLElement);
    setOn.style.setProperty("--glass-lens", lens.url);
  };
  apply();
  new ResizeObserver(apply).observe(el);
}

{
  // One map serves every corner key: same 36x36 box, same 11px radius.
  const corner = document.querySelector<HTMLElement>(".corner");
  const firstKey = corner?.querySelector<HTMLElement>("button") ?? null;
  attachFrostLens("corner-lens-filter", firstKey, corner, 11, 7, 6);
}

for (const [sel, id, radius, band, depth] of [
  [".weather", "weather-lens-filter", 11, 8, 7],
  [".species-bar", "species-lens-filter", 16, 9, 8],
  [".history", "history-lens-filter", 12, 14, 11],
  [".send", "send-lens-filter", 17, 7, 6],
] as const) {
  const el = document.querySelector<HTMLElement>(sel);
  attachFrostLens(id, el, el, radius, band, depth);
}

/** Rebuild every lens map after the 边缘扭曲 slider moves. */
function applyLensGain(next: number): void {
  const g = Number.isFinite(next) ? Math.max(0, Math.min(2.5, next)) : 1;
  if (g === lensGain) return;
  lensGain = g;
  composerLens.invalidate();
  imagePanelLens.invalidate();
  menuLens.invalidate();
  selLens.invalidate();
  for (const { lens } of frostLenses) lens.invalidate();
  refreshComposerLens();
  if (engineMenu && !engineMenu.hidden) refreshMenuLens();
  refreshSelectionLens();
  for (const { lens, el } of frostLenses) lens.refresh(el);
}

// Options lives in another tab; a storage write is what brings the change here.
window.addEventListener("storage", (event) => {
  if (event.key === SETTINGS_KEY) applyLensGain(loadSettings().lensGain);
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) applyLensGain(loadSettings().lensGain);
});

// ── weather (top-right) ───────────────────────────────────────────────────
// Current IP by ipip.net (domestic, so it is not the proxy exit), geocoding by
// Photon, forecast by Open-Meteo. Icons are inlined Lucide paths.
const WEATHER_KEY = "ascii-ocean-home:weather:v6";
/** Pre-forecast cache, kept as a fallback so an upgrade never blanks the pill. */
const WEATHER_KEY_OLD = "ascii-ocean-home:weather:v5";
const WEATHER_TTL = 30 * 60 * 1000;

const weatherEl = document.querySelector<HTMLElement>("#weather");
const weatherIcon = document.querySelector<HTMLElement>("#weather-icon");
const weatherCity = document.querySelector<HTMLElement>("#weather-city");
const weatherTemp = document.querySelector<HTMLElement>("#weather-temp");
const weatherDetail = document.querySelector<HTMLElement>("#weather-detail");

const WEATHER_SVG: Record<string, string> = {
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg>',
  partly:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="M20 12h2"/><path d="m19.07 4.93-1.41 1.41"/><path d="M15.947 12.65a4 4 0 0 0-5.925-4.128"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/></svg>',
  cloud:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>',
  rain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/></svg>',
  snow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M8 15h.01"/><path d="M8 19h.01"/><path d="M12 17h.01"/><path d="M12 21h.01"/><path d="M16 15h.01"/><path d="M16 19h.01"/></svg>',
  storm:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973"/><path d="m13 12-3 5h4l-3 5"/></svg>',
  fog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 17H7"/><path d="M17 21H9"/></svg>',
};

interface PhotonFeature {
  properties?: {
    name?: string;
    city?: string;
    district?: string;
    county?: string;
    state?: string;
    country?: string;
    osm_key?: string;
    osm_value?: string;
    osm_type?: string;
    osm_id?: number;
  };
  geometry?: { coordinates?: [number, number] };
}

interface Photon {
  features?: PhotonFeature[];
}

interface Meteo {
  current?: {
    /** 地点当地时间，形如 "2026-11-29T14:15"（无时区偏移）。 */
    time?: string;
    temperature_2m?: number;
    weather_code?: number;
    is_day?: number;
    relative_humidity_2m?: number;
    apparent_temperature?: number;
    wind_speed_10m?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    weather_code?: number[];
    is_day?: number[];
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
  };
}

interface WeatherHour {
  /** Local hour label, e.g. "14时". */
  label: string;
  /** 24h clock hour; 用来按语言重排标签（缓存里可能没有）。 */
  hour?: number;
  temp: number;
  code: number;
  isDay: boolean;
}

interface WeatherDay {
  /** "今天" / "明天" / weekday. */
  label: string;
  /** 距离今天的天数（0=今天）；与 dow 一起按语言重排标签。 */
  idx?: number;
  dow?: number;
  code: number;
  max: number;
  min: number;
}

interface WeatherData {
  /** 缓存结构版本；5 起小时条按地点当地时间取锚点，旧缓存的小时不可信。 */
  schema?: number;
  at: number;
  temp: number;
  code: number;
  isDay: boolean;
  city: string;
  cityZh?: string;
  /** 生成这份缓存时天气卡用的语言；切换语言后旧缓存作废。 */
  lang?: "zh" | "en";
  /** 请求时设置里的城市；用于换城市后让旧缓存失效。 */
  req?: string;
  /** 解析出来的坐标；下次取天气可以跳过 IP 定位与地理编码。 */
  lon?: number;
  lat?: number;
  /** 坐标解析时间：IP 定位的坐标只在 6 小时内复用。 */
  geoAt?: number;
  feels?: number;
  humidity?: number;
  wind?: number;
  /** Next few hours, already sliced to what the card shows. */
  hours?: WeatherHour[];
  /** The coming days, today first. */
  days?: WeatherDay[];
}

/** 天气卡当前语言：设置页「天气语言」，默认中文。 */
function weatherLang(): "zh" | "en" {
  return loadSettings().weatherLang === "en" ? "en" : "zh";
}

function weatherLook(code: number, isDay: boolean) {
  if (code === 0)
    return { icon: isDay ? "sun" : "moon", label: isDay ? "晴" : "晴夜", en: isDay ? "Clear" : "Clear night" };
  if (code === 1 || code === 2) return { icon: "partly", label: "多云", en: "Partly cloudy" };
  if (code === 3) return { icon: "cloud", label: "阴", en: "Overcast" };
  if (code === 45 || code === 48) return { icon: "fog", label: "雾", en: "Fog" };
  if (
    (code >= 51 && code <= 57) ||
    (code >= 61 && code <= 67) ||
    (code >= 80 && code <= 82)
  ) {
    return { icon: "rain", label: "雨", en: "Rain" };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { icon: "snow", label: "雪", en: "Snow" };
  }
  if (code >= 95) return { icon: "storm", label: "雷雨", en: "Thunderstorm" };
  return { icon: "cloud", label: "多云", en: "Partly cloudy" };
}

/** 按当前语言取条目标签。 */
function lookText(look: { label: string; en: string }): string {
  return weatherLang() === "en" ? look.en : look.label;
}

const DOW_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const DOW_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** 面板里两行小标题也跟着语言走。 */
function syncWeatherTitles() {
  const en = weatherLang() === "en";
  const titles = document.querySelectorAll<HTMLElement>(".wx-title");
  if (titles[0]) titles[0].textContent = en ? "Next hours" : "未来几小时";
  if (titles[1]) titles[1].textContent = en ? "Next days" : "未来几天";
}

function hourText(h: WeatherHour): string {
  const en = weatherLang() === "en";
  if (typeof h.hour === "number") {
    return en ? `${String(h.hour).padStart(2, "0")}:00` : `${h.hour}时`;
  }
  return h.label;
}

function dayText(d: WeatherDay): string {
  const en = weatherLang() === "en";
  if (typeof d.idx === "number") {
    if (d.idx === 0) return en ? "Today" : "今天";
    if (d.idx === 1) return en ? "Tomorrow" : "明天";
    const dow = typeof d.dow === "number" ? d.dow : 0;
    return (en ? DOW_EN : DOW_ZH)[dow] ?? d.label;
  }
  return d.label;
}

async function fetchJson<T>(url: string, timeout: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: "omit" });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchText(url: string, timeout: number): Promise<string> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      credentials: "omit",
      cache: "no-store",
    });
    if (!res.ok) throw new Error(String(res.status));
    return await res.text();
  } finally {
    window.clearTimeout(timer);
  }
}

/** "当前 IP：… 来自于：中国 辽宁 大连 移动" → "大连". */
function ipipCity(text: string): string {
  const m = text.match(/来自于[:：]\s*(.+)/);
  if (!m) return "";
  const parts = m[1].trim().split(/\s+/).filter(Boolean);
  if (parts[0] === "中国") parts.shift();
  const isp =
    /移动|联通|电信|铁通|教育网|广电|长城宽带|鹏博士|歌华|中信|方正|科技网|网通|有线|宽带/;
  if (parts.length && isp.test(parts[parts.length - 1])) parts.pop();
  return parts[parts.length - 1] ?? "";
}

const wxNow = document.querySelector<HTMLElement>("#weather-now");
const wxHours = document.querySelector<HTMLElement>("#weather-hours");
const wxDays = document.querySelector<HTMLElement>("#weather-days");

/** "2026-11-07T14:00" → 14 (local, as Open-Meteo returns location-local time). */
function hourOf(stamp: string) {
  const m = stamp.match(/T(\d{1,2})/);
  return m ? Number(m[1]) : 0;
}

function buildForecast(
  meteo: Meteo,
  /** 地点当地时间（`current.time`）。不能拿 Date.parse 按浏览器时区解释它。 */
  nowLocal?: string,
): { hours: WeatherHour[]; days: WeatherDay[] } {
  const hours: WeatherHour[] = [];
  const h = meteo.hourly;
  const anchor = nowLocal ? `${nowLocal.slice(0, 13)}:00` : "";
  if (h?.time && h.temperature_2m) {
    const start = anchor ? h.time.findIndex((t) => t >= anchor) : 0;
    const from = start < 0 ? 0 : start;
    for (let i = from; i < h.time.length && hours.length < 7; i += 1) {
      const temp = h.temperature_2m[i];
      if (typeof temp !== "number") continue;
      const hourNum = hourOf(h.time[i]);
      hours.push({
        label: `${hourNum}时`,
        hour: hourNum,
        temp,
        code: Number(h.weather_code?.[i]) || 0,
        isDay: h.is_day?.[i] !== 0,
      });
    }
  }
  const days: WeatherDay[] = [];
  const d = meteo.daily;
  if (d?.time && d.temperature_2m_max && d.temperature_2m_min) {
    for (let i = 0; i < d.time.length && days.length < 6; i += 1) {
      const max = d.temperature_2m_max[i];
      const min = d.temperature_2m_min[i];
      if (typeof max !== "number" || typeof min !== "number") continue;
      const date = new Date(`${d.time[i]}T12:00:00`);
      const dow = date.getDay();
      const label = i === 0 ? "今天" : i === 1 ? "明天" : DOW_ZH[dow] ?? "";
      days.push({ label, idx: i, dow, code: Number(d.weather_code?.[i]) || 0, max, min });
    }
  }
  return { hours, days };
}

function paintForecast(data: WeatherData) {
  const hoursBlock = wxHours?.parentElement;
  const daysBlock = wxDays?.parentElement;
  if (hoursBlock) hoursBlock.toggleAttribute("hidden", !data.hours?.length);
  if (daysBlock) daysBlock.toggleAttribute("hidden", !data.days?.length);
  if (wxHours && data.hours?.length) {
    wxHours.innerHTML = data.hours
      .map((h) => {
        const look = weatherLook(h.code, h.isDay);
        return `<div class="wx-hour"><small>${hourText(h)}</small>${WEATHER_SVG[look.icon] ?? ""}<span>${Math.round(h.temp)}°</span></div>`;
      })
      .join("");
  }
  if (wxDays && data.days?.length) {
    wxDays.innerHTML = data.days
      .map((d) => {
        const look = weatherLook(d.code, true);
        return `<div class="wx-day"><span class="wx-dow">${dayText(d)}</span>${WEATHER_SVG[look.icon] ?? ""}<span>${Math.round(d.max)}°</span><span class="wx-lo">${Math.round(d.min)}°</span></div>`;
      })
      .join("");
  }
}

function paintWeather(data: WeatherData) {
  if (!weatherEl || !weatherIcon || !weatherTemp) return;
  const look = weatherLook(data.code, data.isDay);
  const en = weatherLang() === "en";
  const city = (data.city || "").trim();
  // 城市名始终保持英文大写（旧样式）；天气语言只影响下面的标签与详情。
  weatherIcon.innerHTML = WEATHER_SVG[look.icon] ?? "";
  if (weatherCity) weatherCity.textContent = city.toUpperCase();
  weatherTemp.textContent = `${Math.round(data.temp)}°`;
  const parts: string[] = [];
  if (typeof data.feels === "number")
    parts.push(en ? `Feels like ${Math.round(data.feels)}°` : `体感 ${Math.round(data.feels)}°`);
  if (typeof data.humidity === "number")
    parts.push(en ? `Humidity ${Math.round(data.humidity)}%` : `湿度 ${Math.round(data.humidity)}%`);
  if (typeof data.wind === "number")
    parts.push(en ? `Wind ${Math.round(data.wind)} km/h` : `风 ${Math.round(data.wind)} km/h`);
  const lookLabel = lookText(look);
  const summary = parts.length ? `${lookLabel} · ${parts.join(" · ")}` : lookLabel;
  if (wxNow) wxNow.textContent = summary;
  else if (weatherDetail) weatherDetail.textContent = summary;
  syncWeatherTitles();
  try {
    paintForecast(data);
  } catch {
    // A broken forecast payload still shows the current reading.
  }
  const place =
    data.cityZh && data.cityZh !== city ? `${city} (${data.cityZh})` : city;
  // No title/tooltip: the hover panel already shows the details. aria-label
  // keeps the reading available to screen readers.
  weatherEl.removeAttribute("title");
  weatherEl.setAttribute("aria-label", `${place} · ${lookLabel} ${Math.round(data.temp)}°C`);
  weatherEl.classList.remove("is-loading", "is-error");
  weatherEl.classList.add("is-ready");
  // Next frame: the icon SVG and the web font need one layout pass before
  // their intrinsic widths are meaningful.
  requestAnimationFrame(applyWeatherCompact);
}

interface GeoPlace {
  lat: number;
  lon: number;
  name: string;
}

/** Open-Meteo geocoding 的返回结构（只用得到名字与经纬度）。 */
interface OpenMeteoGeo {
  results?: Array<{
    name?: string;
    latitude?: number;
    longitude?: number;
    country?: string;
    admin1?: string;
  }>;
}

/** 行政区层级：city 最像“城市”，村庄/机场/车站一律不选。 */
const SETTLEMENT_RANK: Record<string, number> = {
  city: 0,
  municipality: 0,
  town: 1,
  region: 2,
  county: 3,
  state: 4,
  province: 4,
  village: 5,
  hamlet: 6,
  suburb: 7,
  neighbourhood: 8,
  locality: 9,
  district: 10,
};

const normalizePlace = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Photon: 城市名 → 坐标。只收 `place` 类型、且名字和查询对得上的候选，
 * 再按行政层级排序——这样「大连」不会落到同名火车站，「zzzz」也不会
 * 撞到地球另一头的某个 City。查不到返回 null（调用方回退到 IP 城市）。
 */
interface GeoCandidate {
  lat: number;
  lon: number;
  name: string;
  rank: number;
  osmType?: string;
  osmId?: number;
}

/** 卡片上只用英文（城市会被转成大写），中文城市名再查一次英文名。 */
async function englishPlaceName(q: string, best: GeoCandidate): Promise<string | null> {
  const url =
    "https://photon.komoot.io/api/" +
    `?q=${encodeURIComponent(q)}&limit=12&lang=en`;
  const photon = await fetchJson<Photon>(url, 10000);
  let nearest: { name: string; d: number } | null = null;
  for (const feat of photon?.features ?? []) {
    const p = feat?.properties ?? {};
    if (p.osm_key !== "place") continue;
    const coords = feat?.geometry?.coordinates;
    if (!coords) continue;
    if (
      best.osmType &&
      best.osmId != null &&
      p.osm_type === best.osmType &&
      p.osm_id === best.osmId
    ) {
      return (p.name ?? "").trim() || null;
    }
    const d = Math.hypot(coords[0] - best.lon, coords[1] - best.lat);
    if (d < 0.25 && (!nearest || d < nearest.d)) {
      nearest = { name: (p.name ?? "").trim(), d };
    }
  }
  return nearest?.name || null;
}

async function geocodePhoton(name: string): Promise<GeoPlace | null> {
  const q = name.trim();
  if (!q) return null;
  const url =
    "https://photon.komoot.io/api/" + `?q=${encodeURIComponent(q)}&limit=8`;
  const photon = await fetchJson<Photon>(url, 10000);
  const qn = normalizePlace(q);
  // Photon 的返回语言跟着浏览器走：同一句「大连」在中文环境回来是「大连」，
  // 在英文环境回来是「Dalian」。所以中文查询不做字面比对（交给 Photon 的
  // 相关度 + 行政层级），英文查询才用名字互含来挡掉「zzzz」这类噪声。
  const asciiQuery = /^[\x00-\x7f]*$/.test(q);
  const cands: GeoCandidate[] = [];
  for (const feat of photon?.features ?? []) {
    const p = feat?.properties ?? {};
    if (p.osm_key !== "place") continue;
    const coords = feat?.geometry?.coordinates;
    if (!coords || typeof coords[0] !== "number" || typeof coords[1] !== "number") {
      continue;
    }
    const nm = (p.name ?? "").trim();
    const cityName = (p.city ?? "").trim();
    if (asciiQuery) {
      const local = normalizePlace(nm);
      const parent = normalizePlace(cityName);
      const related =
        (local && (local.includes(qn) || qn.includes(local))) ||
        (parent && (parent.includes(qn) || qn.includes(parent)));
      if (!related) continue;
    }
    cands.push({
      lat: coords[1],
      lon: coords[0],
      name: nm || cityName || q,
      rank: SETTLEMENT_RANK[String(p.osm_value ?? "")] ?? 20,
      osmType: p.osm_type,
      osmId: p.osm_id,
    });
  }
  if (cands.length === 0) return null;
  cands.sort((a, b) => a.rank - b.rank);
  const best = cands[0];
  let display = best.name;
  if (/[^\x00-\x7f]/.test(display)) {
    try {
      display = (await englishPlaceName(q, best)) || display;
    } catch {
      // 英文名查不到就保留原名，别为了一行标签把整张卡片拖失败
    }
  }
  return { lat: best.lat, lon: best.lon, name: display };
}

/**
 * 备用地理编码：Open-Meteo 自己的 geocoding 接口。
 * Photon 是境外服务，国内直连时偶尔很慢或不通；天气、天气详情的城市名解析
 * 都要经过这一步，所以留一条同源（都在 open-meteo 名下）的退路。
 * language=en 直接要英文名，省掉一次「中文名转英文」的往返。
 */
/**
 * 备用接口只会回中文名；按坐标反向问一次 Photon，换回英文。
 * 卡片上的城市名按拉丁字母排版，中文名放上去会显得格格不入。
 */
async function englishNameAt(lat: number, lon: number): Promise<string | null> {
  const url =
    "https://photon.komoot.io/reverse" +
    `?lat=${lat}&lon=${lon}&limit=1&lang=en`;
  const photon = await fetchJson<Photon>(url, 5000);
  // reverse 回来的第一个结果往往是最近的一条街（名字还是中文），
  // 真正的城市名在 city / county / district 这些字段里。
  for (const feat of photon?.features ?? []) {
    const p = feat?.properties ?? {};
    for (const key of ["city", "county", "district", "name"] as const) {
      const value = String((p as Record<string, unknown>)[key] ?? "").trim();
      if (value && !/[^ -]/.test(value)) return value;
    }
  }
  return null;
}

async function geocodeOpenMeteo(name: string): Promise<GeoPlace | null> {
  const q = name.trim();
  if (!q) return null;
  // 这个接口按 language 过滤结果：用中文查必须 language=zh，用英文查必须
  // language=en，否则一律返回空。ipip 给的是中文城市名，所以两种都要照顾。
  const ascii = /^[\x00-\x7f]*$/.test(q);
  const url =
    "https://geocoding-api.open-meteo.com/v1/search" +
    `?name=${encodeURIComponent(q)}&count=8&language=${ascii ? "en" : "zh"}&format=json`;
  const data = await fetchJson<OpenMeteoGeo>(url, 8000);
  for (const hit of data?.results ?? []) {
    const lat = hit?.latitude;
    const lon = hit?.longitude;
    const label = (hit?.name ?? "").trim();
    if (typeof lat !== "number" || typeof lon !== "number" || !label) continue;
    return { lat, lon, name: label };
  }
  return null;
}

/**
 * 两家同时发，Photon 最多等 4.5 秒。
 * Photon 的名字是英文（卡片显示大写英文城市名），备用接口用中文查会回中文，
 * 所以只要 Photon 在窗口内回来就用它；超时或查不到才用已经跑到一半的备用结果。
 * 这样正常情况下观感不变，而 Photon 抽风时最坏等待从 10 秒降到 4.5 秒。
 */
async function geocodeCity(name: string): Promise<GeoPlace | null> {
  const photon = geocodePhoton(name).catch(() => null);
  const meteo = geocodeOpenMeteo(name).catch(() => null);
  const photonFirst = await Promise.race([
    photon,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4500)),
  ]);
  if (photonFirst) return photonFirst;
  return meteo;
}

/** 没有读数时也别让整块消失：显示加载中 / 加载失败（可点按重试）。 */
function setWeatherStatus(state: "loading" | "error") {
  if (!weatherEl) return;
  weatherEl.classList.remove("is-ready");
  weatherEl.classList.toggle("is-loading", state === "loading");
  weatherEl.classList.toggle("is-error", state === "error");
  const en = weatherLang() === "en";
  if (weatherIcon) weatherIcon.innerHTML = WEATHER_SVG.cloud ?? "";
  if (weatherCity)
    weatherCity.textContent = state === "error" ? (en ? "Failed" : "加载失败") : "";
  if (weatherTemp) weatherTemp.textContent = "—°";
  if (state === "error") {
    weatherEl.setAttribute("aria-label", en ? "Weather failed to load, press to retry" : "天气加载失败，点按重试");
  } else {
    weatherEl.setAttribute("aria-label", en ? "Loading weather" : "天气加载中");
  }
  syncWeatherTitles();
  requestAnimationFrame(applyWeatherCompact);
}

/** 读缓存 → 需要时联网刷新。返回是否已经画出一张卡片（缓存或新数据）。 */
async function loadWeatherOnce(): Promise<boolean> {
  let cached: WeatherData | null = null;
  try {
    const raw =
      localStorage.getItem(WEATHER_KEY) ?? localStorage.getItem(WEATHER_KEY_OLD);
    if (raw) cached = JSON.parse(raw) as WeatherData;
  } catch {
    cached = null;
  }
  const wantCity = loadSettings().weatherCity.trim();
  let painted = false;
  if (
    cached &&
    cached.schema === 6 &&
    typeof cached.temp === "number" &&
    (cached.req ?? "") === wantCity &&
    // 语言变了就重取：旧缓存里的星期与详情是按另一种语言生成的。
    (cached.lang ?? "zh") === weatherLang() &&
    // 旧版缓存里是中文城市名：不再拿来直接显示，重新取一次英文名。
    /^[\x00-\x7f]*$/.test(cached.city ?? "")
  ) {
    paintWeather(cached);
    painted = true;
    // A v3 cache has no forecast; keep going rather than serving a bare pill.
    if (Date.now() - cached.at < WEATHER_TTL && cached.hours) return true;
  }
  // 第一次安装没有缓存：先把「加载中」的落点画出来，别让右上角空着。
  if (!painted) setWeatherStatus("loading");
  try {
    // 上次解析过的坐标可以直接复用，省掉 IP 定位与地理编码两次跨域建连：
    // 固定城市看 req 是否还对得上，IP 定位给 6 小时保鲜期（换了网络就重解析）。
    const cachedLon = cached?.lon;
    const cachedLat = cached?.lat;
    // 缓存里的城市名和坐标是一起写进去的，不能只留一半：
    // 名字是中文说明这条缓存来自「备用接口」，坐标也跟着重新解析，
    // 免得出现「名字是 A、温度取的是 B 的坐标」这种对不上的情况。
    const geoReusable =
      typeof cachedLon === "number" &&
      typeof cachedLat === "number" &&
      /^[ -]*$/.test(cached?.city ?? "") &&
      (wantCity
        ? (cached?.req ?? "") === wantCity
        : // IP 定位只保鲜 30 分钟：开/关代理会改变出口 IP，城市跟着变，
          // 6 小时内不重解析的话，卡片会一直停在旧城市上。
          Date.now() - (cached?.geoAt ?? 0) < 30 * 60 * 1000);
    let lon: number;
    let lat: number;
    let cityZh = wantCity || (geoReusable ? (cached?.cityZh ?? "") : "");
    let cityEn: string;
    if (geoReusable) {
      lon = cachedLon;
      lat = cachedLat;
      cityEn = cached?.city ?? "";
    } else {
      // 设置里指定的城市优先；没填或查不到，再退回 IP 定位的当前城市。
      let place: GeoPlace | null = null;
      if (wantCity) {
        try {
          place = await geocodeCity(wantCity);
        } catch {
          place = null; // 网络不好也走回退，不让固定城市拖垮整张卡片
        }
      }
      if (!place) {
        // Real IP location: ipip.net is domestic, so the proxy usually routes it
        // directly and it sees the current IP instead of the proxy exit.
        const ipText = await fetchText("https://myip.ipip.net", 6000);
        const ipCity = ipipCity(ipText);
        if (!ipCity) throw new Error("ip");
        cityZh = ipCity;
        place = await geocodeCity(ipCity);
        if (!place) throw new Error("geo");
      }
      lon = place.lon;
      lat = place.lat;
      cityEn = place.name || cityZh;
    }
    // 城市已经定下来了，先写上去；温度还要再等一次请求，别让牌子一直是空的。
    if (weatherCity && (cityEn || cityZh))
      weatherCity.textContent = (cityEn || cityZh).toUpperCase();
    // 备用接口回的是中文名：并行补一次反向查询，等天气预报的同时把它换掉。
    // 不单独等待——它和下面的 forecast 请求同时跑，最多多等 2 秒。
    const englishPending =
      cityEn && /[^ -]/.test(cityEn)
        ? englishNameAt(lat, lon).catch(() => null)
        : null;
    const url =
      "https://api.open-meteo.com/v1/forecast" +
      `?latitude=${lat}&longitude=${lon}` +
      "&current=temperature_2m,relative_humidity_2m,apparent_temperature," +
      "weather_code,wind_speed_10m,is_day" +
      "&hourly=temperature_2m,weather_code,is_day&daily=weather_code," +
      "temperature_2m_max,temperature_2m_min&forecast_days=7&timezone=auto";
    let meteo = await fetchJson<Meteo>(url, 12000);
    if (!meteo?.hourly?.time || !meteo?.daily?.time) {
      // Some edges return only the current block for a combined query; ask for
      // the forecast on its own rather than shipping an empty panel.
      const forecastUrl =
        "https://api.open-meteo.com/v1/forecast" +
        `?latitude=${lat}&longitude=${lon}` +
        "&hourly=temperature_2m,weather_code,is_day" +
        "&daily=weather_code,temperature_2m_max,temperature_2m_min" +
        "&forecast_days=7&timezone=auto";
      try {
        const extra = await fetchJson<Meteo>(forecastUrl, 12000);
        meteo = { ...meteo, hourly: extra?.hourly, daily: extra?.daily };
      } catch (err) {
        console.warn("[weather] forecast request failed", err);
      }
    }
    // 英文名和预报同时要，谁先回来都不影响读数。
    if (englishPending) {
      const english = await Promise.race([
        englishPending,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2000)),
      ]);
      if (english) cityEn = english;
    }
    const cur = meteo?.current;
    if (!cur || typeof cur.temperature_2m !== "number") throw new Error("weather");
    const data: WeatherData = {
      at: Date.now(),
      temp: cur.temperature_2m,
      code: Number(cur.weather_code) || 0,
      isDay: cur.is_day !== 0,
      schema: 6,
      city: cityEn || cityZh,
      cityZh,
      lang: weatherLang(),
      req: wantCity,
      lon,
      lat,
      geoAt: geoReusable ? (cached?.geoAt ?? Date.now()) : Date.now(),
      feels: cur.apparent_temperature,
      humidity: cur.relative_humidity_2m,
      wind: cur.wind_speed_10m,
      ...buildForecast(meteo, cur.time),
    };
    try {
      localStorage.setItem(WEATHER_KEY, JSON.stringify(data));
    } catch {
      // Storage can be unavailable; the reading still shows for this tab.
    }
    paintWeather(data);
    return true;
  } catch {
    // Offline / blocked: keep the cached pill, or stay hidden on first run.
    return painted;
  }
}

let weatherBusy = false;
let weatherRetry: number | null = null;

/**
 * 开页那一刻网络抖一下（DNS 慢、请求超时）时别把卡片永久留空：
 * 一次失败后退避重试几次；回到前台 / 恢复联网时也再试一次。
 */
/** 首次使用前的同意：同意前一次定位请求都不发。 */
function showWeatherConsent() {
  if (!weatherEl || !weatherDetail) return;
  const box = document.querySelector<HTMLElement>("#wx-consent");
  if (!box) return;
  box.hidden = false;
  weatherEl.classList.add("is-consent", "is-ready");
  // 展开卡片，否则同意文案藏在收起的胶囊里。
  setWeatherOpen(true);
}

function settleWeatherConsent(allow: boolean) {
  const box = document.querySelector<HTMLElement>("#wx-consent");
  if (box) box.hidden = true;
  weatherEl?.classList.remove("is-consent");
  saveSettings({ ...loadSettings(), weatherConsent: allow, showWeather: allow });
  if (allow) void loadWeather();
  else {
    weatherEl?.classList.remove("is-ready", "is-loading", "is-error");
    weatherEl?.style.setProperty("display", "none");
  }
}

document.querySelector("#wx-consent-yes")?.addEventListener("click", (event) => {
  event.stopPropagation();
  settleWeatherConsent(true);
});
document.querySelector("#wx-consent-no")?.addEventListener("click", (event) => {
  event.stopPropagation();
  settleWeatherConsent(false);
});

async function loadWeather(attempt = 0) {
  const weatherSettings = loadSettings();
  if (!weatherSettings.showWeather) return;
  if (!weatherSettings.weatherConsent) {
    showWeatherConsent();
    return;
  }
  if (weatherBusy) return;
  if (weatherRetry !== null) {
    window.clearTimeout(weatherRetry);
    weatherRetry = null;
  }
  weatherBusy = true;
  try {
    const painted = await loadWeatherOnce();
    if (!painted && attempt < 3) {
      // 1.5s → 3s → 6s，大约 10s 内补齐；再失败就等下次开页 / 回到前台。
      weatherRetry = window.setTimeout(
        () => void loadWeather(attempt + 1),
        1500 * 2 ** attempt,
      );
    } else if (!painted) {
      // 重试用完仍没数据：显示「加载失败」，点一下可再来。
      setWeatherStatus("error");
    }
  } finally {
    weatherBusy = false;
  }
}

// Hover expansion: fixed compact/expanded sizes, animated with a spring-like
// WAAPI curve. Fixed sizes keep the animation from depending on auto width.
const WEATHER_COMPACT = { width: 150, height: 36, radius: 11 };
const WEATHER_EXPANDED = { width: 300, height: 254, radius: 14 };
const WEATHER_SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";
let weatherAnims: Animation[] = [];
let weatherOpenState = false;

// The collapsed pill hugs its content (icon + city + temperature) instead of
// reserving a fixed width. Clamped so a long city name still ellipsises rather
// than stretching across the corner.
function measureWeatherCompact() {
  if (!weatherEl) return WEATHER_COMPACT.width;
  // Measure intrinsic content, not the (possibly already ellipsised) rendered
  // widths: summing the rendered children made each pass 8px smaller than the
  // last, because the city was clipped by the previous, too-narrow pill.
  const iconWidth = weatherIcon?.getBoundingClientRect().width || 18;
  const measure = (el: HTMLElement | null, fallback: number) =>
    el ? Math.max(el.scrollWidth, el.getBoundingClientRect().width) : fallback;
  // 城市名必须完整显示：元素被 ellipsis 截断时 scrollWidth 不再可信，
  // 用离屏克隆量真实文字宽度。
  const cityWidth = weatherCity ? measureCityWidth(weatherCity) : 0;
  const tempWidth = measure(weatherTemp, 24);
  // Two 8px flex gaps, 10px left / 12px right padding, plus a 4px cushion so
  // the last letter's tracking never trips text-overflow: ellipsis.
  const needed = iconWidth + 16 + cityWidth + tempWidth + 34;
  // 上限跟视口走：名字再长也完整显示，但不许把窗口撑出横向滚动。
  const ceiling = Math.max(240, window.innerWidth * 0.62);
  return Math.round(Math.max(96, Math.min(ceiling, needed)));
}

/** 量一段被截断文本的真实宽度：复制一份离屏、不限宽、nowrap 再量。 */
function measureCityWidth(el: HTMLElement): number {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.style.cssText =
    "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;max-width:none;overflow:visible;text-overflow:clip;width:auto";
  document.body.appendChild(clone);
  const width = clone.getBoundingClientRect().width;
  clone.remove();
  return Math.ceil(width);
}

function applyWeatherCompact() {
  if (!weatherEl || weatherOpenState) return;
  const width = measureWeatherCompact();
  // A finished close animation fills forwards and would keep overriding the
  // inline width; dropping it lets the freshly measured width take hold.
  weatherAnims.forEach((a) => a.cancel());
  weatherAnims = [];
  weatherEl.style.width = `${width}px`;
}

function setWeatherOpen(open: boolean) {
  if (!weatherEl || !weatherDetail) return;
  // 还没读数（加载中 / 失败）时没有可展开的详情
  if (open && !weatherEl.classList.contains("is-ready")) return;
  weatherOpenState = open;
  weatherEl.classList.toggle("is-open", open);
  // 同意卡只需要装一段话和两个按钮，撑到展开尺寸会显得空荡荡。
  const consentOpen = weatherEl.classList.contains("is-consent");
  const target = open
    ? consentOpen
      ? { ...WEATHER_EXPANDED, height: 176 }
      : WEATHER_EXPANDED
    : {
        width: measureWeatherCompact(),
        height: WEATHER_COMPACT.height,
        radius: WEATHER_COMPACT.radius,
      };
  // Read the *current visual* size before cancelling. The open animation fills
  // forwards, and cancel() drops it back to the compact CSS size in the same
  // frame — reading afterwards made the retract a no-op (from == to), so the
  // pill only ever popped open and never shrank back.
  const rect = weatherEl.getBoundingClientRect();
  const fromRadius = getComputedStyle(weatherEl).borderRadius;
  weatherAnims.forEach((a) => a.cancel());
  weatherAnims = [];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || typeof weatherEl.animate !== "function") {
    weatherEl.style.width = `${target.width}px`;
    weatherEl.style.height = `${target.height}px`;
    weatherEl.style.borderRadius = `${target.radius}px`;
    weatherDetail.style.opacity = open ? "1" : "0";
    weatherDetail.style.transform = open ? "none" : "translateY(4px)";
    return;
  }
  weatherAnims.push(
    weatherEl.animate(
      [
        {
          width: `${rect.width}px`,
          height: `${rect.height}px`,
          borderRadius: fromRadius,
        },
        {
          width: `${target.width}px`,
          height: `${target.height}px`,
          borderRadius: `${target.radius}px`,
        },
      ],
      {
        duration: open ? 440 : 340,
        easing: WEATHER_SPRING,
        fill: "forwards",
      },
    ),
  );
  weatherAnims.push(
    weatherDetail.animate(
      open
        ? [
            { opacity: 0, transform: "translateY(4px)" },
            { opacity: 1, transform: "none" },
          ]
        : [
            { opacity: 1, transform: "none" },
            { opacity: 0, transform: "translateY(4px)" },
          ],
      { duration: open ? 220 : 160, easing: "ease-out", fill: "forwards" },
    ),
  );
}
weatherEl?.addEventListener("pointerenter", () => setWeatherOpen(true));
weatherEl?.addEventListener("pointerleave", () => setWeatherOpen(false));
// 失败状态下点一下就能重试
weatherEl?.addEventListener("click", () => {
  if (weatherEl.classList.contains("is-error")) void loadWeather();
});

// 数据来源：悬停由 CSS 处理，这里补触摸与键盘——点一下 i 展开，再点收起。
const wxInfo = document.querySelector<HTMLButtonElement>("#wx-info");
const wxCredit = document.querySelector<HTMLElement>("#wx-credit");
wxInfo?.addEventListener("click", (event) => {
  event.stopPropagation();
  const open = wxCredit?.classList.toggle("is-open") ?? false;
  wxInfo.setAttribute("aria-expanded", String(open));
});
// 点卡片别处或按 Esc 收起，避免浮层留在屏幕上。
weatherEl?.addEventListener("pointerdown", (event) => {
  if (event.target === wxInfo) return;
  wxCredit?.classList.remove("is-open");
  wxInfo?.setAttribute("aria-expanded", "false");
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!wxCredit?.classList.contains("is-open")) return;
  wxCredit.classList.remove("is-open");
  wxInfo?.setAttribute("aria-expanded", "false");
});

loadWeather();
// 开页瞬间失败、或断网恢复后再试：别让天气卡片一直空着。
/** 换了网络（WiFi ⇄ 移动数据等）就先丢掉坐标缓存：IP 变了，城市也该重算。 */
function dropGeoCache() {
  if (loadSettings().weatherCity.trim()) return; // 固定城市不受网络影响
  try {
    const raw = localStorage.getItem(WEATHER_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as WeatherData;
    data.geoAt = 0;
    localStorage.setItem(WEATHER_KEY, JSON.stringify(data));
  } catch {
    /* 缓存坏了就让它自然过期 */
  }
}

window.addEventListener("online", () => {
  dropGeoCache();
  void loadWeather();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void loadWeather();
});
// The Latin city name renders in ASCII Sans; remeasure once the font has
// loaded so the collapsed pill is neither clipped nor loose.
document.fonts?.ready.then(applyWeatherCompact);

// (The send key is a plain glass key again: no hover lens.)
refreshButton?.addEventListener("click", refreshOcean);
setHole(-0.2);

// ── 首次引导 ──────────────────────────────────────────────────
// 第一次打开自动出现；设置页底部的「使用引导」用 ?guide=1 重新唤起。
const ONBOARD_KEY = "ascii-ocean-home:onboarded";

interface GuideStep {
  /** 相对扩展根目录的图示（截图或 GIF）。 */
  media: string;
  zh: [title: string, body: string];
  en: [title: string, body: string];
}

const GUIDE_STEPS: GuideStep[] = [
  {
    media: "guide/home.png",
    zh: [
      "这是你的新标签页",
      "中间是搜索框；左上角三个按钮分别是设置、重新布景和收藏夹，右下角的圆钮临时切换明暗。所有改动随改随存。",
    ],
    en: [
      "This is your new tab",
      "The search box sits in the middle. The three buttons top-left open settings, reshuffle the scene, and switch to favorites; the dial bottom-right flips light and dark. Everything saves as you go.",
    ],
  },
  {
    media: "guide/favorites.png",
    zh: [
      "收藏夹就在同一页",
      "点左上角的书签按钮，搜索框会换成快捷入口。圆形 + 随手添加站点，拖动磁贴可以排序。",
    ],
    en: [
      "Favorites live on the same page",
      "Press the bookmark button top-left and the composer turns into shortcuts. Use the + tile to add a site, and drag tiles to reorder them.",
    ],
  },
  {
    media: "guide/ai.png",
    zh: [
      "新标签页里的 AI 帮搜",
      "点搜索框里的 AI search，用大白话描述你要找什么，它会变成搜索词；也可以直接用 ? 开头提问。",
    ],
    en: [
      "AI search on the new tab",
      "Tap AI search in the composer and describe what you want in plain words; it turns into search terms. You can also start a query with ?.",
    ],
  },
  {
    media: "guide/overview.png",
    zh: [
      "设置页长什么样",
      "设置分成外观 / 首页 / 性能 / 背景鱼群 / 开发者选项 / 备份 六块，左边是索引。所有改动自动保存，没有保存按钮。",
    ],
    en: [
      "Inside settings",
      "Settings is split into Appearance, Home, Performance, Ocean life, Developer options and Backup, with an index on the left. Everything saves automatically — there is no save button.",
    ],
  },
  {
    media: "guide/look.png",
    zh: [
      "外观 · 主题与配色",
      "主题可以跟随系统，或固定浅色 / 暗色；色系一键换，自定义色能填自己的强调色。首页右下角的圆钮只在「跟随系统」时临时切换。",
    ],
    en: [
      "Appearance · theme and palette",
      "Follow the system or pin light/dark, switch palettes, or set your own accent color. The new-tab dial only switches temporarily while the theme is set to follow the system.",
    ],
  },
  {
    media: "guide/fonts.png",
    zh: [
      "外观 · 字体与语言",
      "英文字体决定大标题和界面文字，中文字体只用本机已装的；主页语言和设置页语言各自独立，设置页右上角还有中 / EN 开关。",
    ],
    en: [
      "Appearance · fonts and language",
      "The Latin font sets headings and UI text; the Chinese font uses only fonts installed on this machine. Home and settings languages are independent, and the settings page has its own language switch.",
    ],
  },
  {
    media: "guide/motion.png",
    zh: [
      "外观 · 动效",
      "搜索与收藏夹的切换动画、小字刷新特效都有实时预览：悬停磁贴就能看，点选后保存生效。",
    ],
    en: [
      "Appearance · motion",
      "The search/favorites switch animation and the small-text refresh effect both preview live: hover a tile to see it, click to apply.",
    ],
  },
  {
    media: "guide/engines.png",
    zh: [
      "首页 · 搜索引擎可以拖着排",
      "把常用引擎拖进「当前使用」排序，拖回下方目录就关掉。点磁贴只是选中，不会打乱顺序。",
    ],
    en: [
      "Home · rearrange your search engines",
      "Drag engines into the top row to order them, drag them back down to switch them off. A click only selects; it never reorders.",
    ],
  },
  {
    media: "guide/history.png",
    zh: [
      "首页 · 历史与 AI 接口",
      "搜索历史只存在本机，显示条数可调、一键清空；AI 帮搜的接口地址、模型和 Key 也在这栏，Key 只保存在扩展自己这里。",
    ],
    en: [
      "Home · history and AI endpoint",
      "Search history stays on this device, with an adjustable length and one-click clear. The AI endpoint, model and key live here too — the key is stored only in the extension.",
    ],
  },
  {
    media: "guide/perf.png",
    zh: [
      "性能",
      "格子越小越清晰、帧率越高越流畅，也越吃性能。大屏建议「性能」或「均衡」，改动立刻生效。",
    ],
    en: [
      "Performance",
      "Smaller cells look sharper and higher frame rates move smoother, both cost more. Performance or Balanced is a good fit on large screens; changes apply instantly.",
    ],
  },
  {
    media: "guide/ocean.gif",
    zh: [
      "背景鱼群",
      "速度、屏幕体量、交叠避让都能调。Ctrl + 滚轮只缩放显示，不会重排格子；左上角的刷新按钮换一批鱼。",
    ],
    en: [
      "Ocean life",
      "Speed, screen population and overlap avoidance are adjustable. Ctrl + wheel only zooms the view, and the refresh button top-left reshuffles the scene.",
    ],
  },
  {
    media: "guide/oceanadv.png",
    zh: [
      "背景鱼群 · 高级",
      "除了档位，还能直接填精确数值、调物种与阶段权重；权重设为 0 表示不出现。",
    ],
    en: [
      "Ocean life · advanced",
      "Beyond the presets you can type exact values and tune species and life-stage weights; a weight of 0 hides that entry.",
    ],
  },
  {
    media: "guide/dev.png",
    zh: [
      "开发者选项",
      "调试用：显示 seed 框、固定种子、保存常用种子。种子全部由你自己填，普通使用不需要动。",
    ],
    en: [
      "Developer options",
      "Debug-only: show the seed box, pin a fixed seed, and save seeds you reuse. Seeds are entirely yours; normal use needs none of this.",
    ],
  },
  {
    media: "guide/backup.png",
    zh: [
      "数据与备份",
      "导出 / 导入只包含外观、首页与鱼群设置，不含 AI Key；「恢复默认」只重置本页设置，不清搜索历史。",
    ],
    en: [
      "Data & backup",
      "Export/import covers appearance, home and ocean settings only, never the AI key. Reset restores this page's defaults and keeps search history.",
    ],
  },
  {
    media: "guide/privacy.png",
    zh: [
      "数据只留在本机",
      "没有账号、没有统计、不上传。只有天气、以图搜图和 AI 帮搜会联网；AI Key 只存在本机，不写进导出文件。完整说明见设置页底部的隐私政策。",
    ],
    en: [
      "Everything stays on this device",
      "No accounts, no analytics, no uploads. Only weather, reverse image search and AI search go online; the AI key stays local and is never exported. The full policy is linked at the bottom of settings.",
    ],
  },
];

{
  const el = document.getElementById("guide");
  if (el) {
    // 引导默认中文，不跟随首页语言；右上角的小开关只影响这个弹窗。
    let guideLang: "zh" | "en" = "zh";
    const titleEl = document.getElementById("guide-title");
    const bodyEl = document.getElementById("guide-body");
    const imgEl = document.getElementById("guide-img") as HTMLImageElement | null;
    const stepEl = document.getElementById("guide-step");
    const stageEl = document.getElementById("guide-stage");
    const dotsEl = document.getElementById("guide-dots");
    const prevBtn = document.getElementById("guide-prev") as HTMLButtonElement | null;
    const nextBtn = document.getElementById("guide-next") as HTMLButtonElement | null;
    const skipBtn = document.getElementById("guide-skip") as HTMLButtonElement | null;
    const closeBtn = document.getElementById("guide-close") as HTMLButtonElement | null;
    const langBtns = [...document.querySelectorAll<HTMLButtonElement>("[data-guide-lang]")];

    let index = 0;
    const dots = GUIDE_STEPS.map((_, i) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.addEventListener("click", () => paint(i));
      dotsEl?.append(dot);
      return dot;
    });

    let lastIndex = -1;
    let paintToken = 0;
    /** 渐隐期间再次翻页时的目标步（否则连点会被吞掉）。 */
    let pendingTarget: number | null = null;

    /** 把某一步的内容写进 DOM（不含过场）。 */
    function render(target: number) {
      const en = guideLang === "en";
      index = Math.min(GUIDE_STEPS.length - 1, Math.max(0, target));
      const step = GUIDE_STEPS[index];
      const [title, body] = en ? step.en : step.zh;
      if (imgEl) {
        imgEl.src = step.media;
        imgEl.alt = title;
      }
      if (titleEl) titleEl.textContent = title;
      if (bodyEl) bodyEl.textContent = body;
      if (stepEl) {
        const pad = (n: number) => String(n).padStart(2, "0");
        stepEl.textContent = `${pad(index + 1)} / ${pad(GUIDE_STEPS.length)}`;
      }
      if (prevBtn) {
        prevBtn.disabled = index === 0;
        prevBtn.textContent = en ? "Back" : "上一步";
      }
      if (skipBtn) skipBtn.textContent = en ? "Skip" : "跳过";
      if (closeBtn) closeBtn.setAttribute("aria-label", en ? "Close guide" : "关闭引导");
      if (nextBtn) {
        const last = index === GUIDE_STEPS.length - 1;
        nextBtn.textContent = last ? (en ? "Get started" : "开始使用") : en ? "Next" : "下一步";
      }
      dots.forEach((dot, i) => {
        dot.classList.toggle("is-on", i === index);
        dot.setAttribute("aria-label", en ? `Step ${i + 1}` : `第 ${i + 1} 步`);
      });
      for (const btn of langBtns) {
        const on = btn.dataset.guideLang === guideLang;
        btn.classList.toggle("is-on", on);
        btn.setAttribute("aria-pressed", String(on));
      }
      lastIndex = index;
    }

    function paint(target: number) {
      const clamped = Math.min(GUIDE_STEPS.length - 1, Math.max(0, target));
      const from = pendingTarget ?? index;
      // 同一页（比如切换语言）直接换文字；换页才做渐隐渐显。
      if (!stageEl || lastIndex === -1 || clamped === from) {
        pendingTarget = null;
        render(clamped);
        return;
      }
      pendingTarget = clamped;
      const token = ++paintToken;
      stageEl.classList.add("is-fading");
      window.setTimeout(() => {
        // 连续翻页时只认最后一次，避免中间步骤闪一下。
        if (token !== paintToken) return;
        pendingTarget = null;
        render(clamped);
        stageEl.classList.remove("is-fading");
      }, 140);
    }

    /** 相对当前（含渐隐中的目标）前后翻一页。 */
    function stepBy(delta: number) {
      paint((pendingTarget ?? index) + delta);
    }

    for (const btn of langBtns) {
      btn.addEventListener("click", () => {
        const nextLang = btn.dataset.guideLang === "en" ? "en" : "zh";
        if (nextLang === guideLang) return;
        guideLang = nextLang;
        paint(index);
      });
    }

    const close = () => {
      localStorage.setItem(ONBOARD_KEY, "1");
      el.hidden = true;
      (engine as OceanEngine | null)?.resume();
      document.querySelector<HTMLInputElement>("#q")?.focus();
    };

    prevBtn?.addEventListener("click", () => stepBy(-1));
    nextBtn?.addEventListener("click", () => {
      if (index >= GUIDE_STEPS.length - 1) close();
      else stepBy(1);
    });
    skipBtn?.addEventListener("click", close);
    closeBtn?.addEventListener("click", close);
    el.addEventListener("click", (event) => {
      if (event.target === el) close();
    });
    document.addEventListener("keydown", (event) => {
      if (el.hidden) return;
      if (event.key === "Escape") close();
      else if (event.key === "ArrowRight") {
        if (index >= GUIDE_STEPS.length - 1) close();
        else stepBy(1);
      } else if (event.key === "ArrowLeft") stepBy(-1);
    });

    const forced = new URLSearchParams(location.search).get("guide") === "1";
    if (forced || !localStorage.getItem(ONBOARD_KEY)) {
      el.hidden = false;
      (engine as OceanEngine | null)?.pause();
      paint(0);
      requestAnimationFrame(() => nextBtn?.focus());
    }
  }
}
