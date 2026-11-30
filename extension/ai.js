// ── AI 帮搜：新标签页的附加层 ────────────────────────────────────────────
// 页面本体、样式、海洋引擎来自 newtab.ts / newtab.html；这里只加：
//   1) composer 底部的「AI search」键；2) 搜索框下方的分析面板；3) 引擎切换动效。
// key 不写进源码：设置页保存到扩展自己的 localStorage（ascii-ocean-home:ai-lab）。
(() => {
  const DEFAULTS = {
    base: "https://api.deepseek.com",
    model: "",
    key: "",
  };
  /** base → origin 通配符，例如 https://api.deepseek.com → https://api.deepseek.com/* */
  function originPattern(base) {
    try {
      const u = new URL(base);
      return /^https?:$/.test(u.protocol) ? `${u.origin}/*` : null;
    } catch {
      return null;
    }
  }

  /**
   * 端点权限改成按需申请（manifest 里不再常驻 api.deepseek.com）。
   * 第一次连某个服务商时弹一次授权；已授权则静默通过。
   */
  async function ensureEndpointPermission(base) {
    const pattern = originPattern(base);
    const perms = globalThis.chrome?.permissions;
    if (!pattern || !perms?.request) return true;
    try {
      if (perms.contains && (await perms.contains({ origins: [pattern] }))) return true;
      return await perms.request({ origins: [pattern] });
    } catch {
      // 拿不到权限 API 就让 fetch 自己去报错，别把功能直接判死。
      return true;
    }
  }

  const CFG_KEY = "ascii-ocean-home:ai-lab";
  const MY_KEY = "ascii-ocean-home:ai-lab:engines";
  const SETTINGS_KEY = "ascii-ocean-home:settings";

  /** 旧版默认是 Anthropic 兼容地址（/anthropic）；0.4.74 起走原生 OpenAI 格式。 */
  function normalizeCfg(raw) {
    const next = { ...DEFAULTS, ...(raw || {}) };
    next.base = String(next.base || DEFAULTS.base).trim().replace(/\/+$/, "");
    if (/\/anthropic$/i.test(next.base)) next.base = next.base.replace(/\/anthropic$/i, "");
    return next;
  }

  /** 只有 DeepSeek 认 `thinking` 字段；发给别家会被严格实现直接判 400。 */
  function isDeepSeekBase(base) {
    try {
      return /(^|\.)deepseek\.com$/i.test(new URL(base).hostname);
    } catch {
      return false;
    }
  }

  const form = document.querySelector("#search");
  const input = document.querySelector("#q");
  if (!form || !input) return;
  const sendBtn = form.querySelector(".send");
  const foot = form.querySelector(".composer-foot");
  const wrap = form.closest(".composer-wrap") || form.parentElement;
  if (!sendBtn || !foot || !wrap) return;

  const cfg = (() => {
    try {
      return normalizeCfg(JSON.parse(localStorage.getItem(CFG_KEY) || "{}"));
    } catch {
      return normalizeCfg();
    }
  })();

  const today = new Date();
  const todayText = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const SYSTEM =
    `你是搜索助手。今天是 ${todayText}。你的知识可能不覆盖最近的信息；遇到「最新 / 今年 / 最近」这类需求时，` +
    "关键词必须使用当前年份，并先用半句话提醒用户结果可能不是最新的、点开后先核对发布日期。" +
    "用与用户提问相同的语言作答：用户用中文问就用中文，用英文问就用英文；站名保持它自己的写法。" +
    "用户知道自己想找什么，但不知道用什么关键词。先用一句话说明你的理解。" +
    "然后给出若干组搜索关键词——组数由你按需求复杂度自己判断：简单需求 2–3 组就够，角度多、需要交叉验证的可以给 6–8 组，不要为了凑数。" +
    "每组一行，格式严格为：" +
    "- 关键词 | 站点名=搜索结果URL模板; 站点名2=搜索结果URL模板\n" +
    "规则：你可以自由选择任何最合适的站点，不限于常见搜索引擎——代码/技术可以选 GitHub、Stack Overflow，" +
    "视频可以选 B站、YouTube，生活经验与种草可以选小红书、知乎，购物可以选淘宝、京东，电影书籍可以选豆瓣，" +
    "也可以选任何你认为更合适的站。每组 1 到 2 个站，第一个是首选。" +
    "URL 模板必须 https:// 开头，用 {q} 代表查询词，例如 https://search.bilibili.com/all?keyword={q}。" +
    "只写你确定存在的搜索结果页；不确定的站不要写。不要编号，不要解释。";

  const KNOWN = [
    { domain: "bing.com", label: "Bing", url: "https://www.bing.com/search?q={q}" },
    { domain: "google.com", label: "Google", url: "https://www.google.com/search?q={q}" },
    { domain: "baidu.com", label: "百度", url: "https://www.baidu.com/s?wd={q}" },
    { domain: "github.com", label: "GitHub", url: "https://github.com/search?type=repositories&q={q}" },
    { domain: "stackoverflow.com", label: "Stack Overflow", url: "https://stackoverflow.com/search?q={q}" },
    { domain: "bilibili.com", label: "B站", url: "https://search.bilibili.com/all?keyword={q}" },
    { domain: "youtube.com", label: "YouTube", url: "https://www.youtube.com/results?search_query={q}" },
    { domain: "zhihu.com", label: "知乎", url: "https://www.zhihu.com/search?type=content&q={q}" },
    { domain: "xiaohongshu.com", label: "小红书", url: "https://www.xiaohongshu.com/search_result?keyword={q}" },
    { domain: "douban.com", label: "豆瓣", url: "https://www.douban.com/search?q={q}" },
    { domain: "taobao.com", label: "淘宝", url: "https://s.taobao.com/search?q={q}" },
    { domain: "jd.com", label: "京东", url: "https://search.jd.com/Search?keyword={q}" },
    { domain: "weibo.com", label: "微博", url: "https://s.weibo.com/weibo?q={q}" },
  ];

  const BUILT_IN = new Set([
    "bing.com", "google.com", "baidu.com", "sogou.com", "so.com", "quark.sm.cn", "github.com", "yandex.ru",
  ]);

  // 首页设置里存的引擎 id → 搜索地址。通用搜索（非站内搜索）用它当首选。
  const ENGINE_MAP = {
    baidu: { name: "Baidu", url: "https://www.baidu.com/s?wd={q}", host: "baidu.com" },
    google: { name: "Google", url: "https://www.google.com/search?q={q}", host: "google.com" },
    so: { name: "360", url: "https://www.so.com/s?q={q}", host: "so.com" },
    bing: { name: "Bing", url: "https://www.bing.com/search?q={q}", host: "bing.com" },
    quark: { name: "Quark", url: "https://quark.sm.cn/s?q={q}", host: "quark.sm.cn" },
    yandex: { name: "Yandex", url: "https://yandex.ru/search/?text={q}", host: "yandex.ru" },
    sogou: { name: "Sogou", url: "https://www.sogou.com/web?query={q}", host: "sogou.com" },
  };
  const GENERAL_HOSTS = new Set(Object.values(ENGINE_MAP).map((item) => item.host));

  function currentEngine() {
    let id = "bing";
    try {
      const raw = JSON.parse(localStorage.getItem("ascii-ocean-home:settings") || "{}");
      if (raw && typeof raw.engine === "string" && ENGINE_MAP[raw.engine]) id = raw.engine;
    } catch {
      // 设置读不出来就用 Bing。
    }
    const item = ENGINE_MAP[id] ?? ENGINE_MAP.bing;
    return { ...item, builtIn: true };
  }

  /** 读新标签页共享设置；「我的引擎」真正的存储位置就在这里。 */
  function loadSharedSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return raw && typeof raw === "object" ? raw : {};
    } catch {
      return {};
    }
  }

  /** 写回共享设置；storage 事件默认只发给别的标签页，同页手动补一发。 */
  function saveSharedSettings(raw) {
    const text = JSON.stringify(raw);
    localStorage.setItem(SETTINGS_KEY, text);
    try {
      window.dispatchEvent(
        new StorageEvent("storage", { key: SETTINGS_KEY, newValue: text, storageArea: localStorage }),
      );
    } catch {
      // 合成事件失败不影响已经写入的 localStorage。
    }
  }

  function cleanEngines(list) {
    return (Array.isArray(list) ? list : []).filter(
      (item) =>
        item &&
        typeof item.name === "string" &&
        typeof item.url === "string" &&
        /^https?:\/\//i.test(item.url) &&
        item.url.includes("%s"),
    );
  }

  /** 0.4.77 之前 ＋ 只写 ai-lab:engines；首次升级时并进真实自定义引擎。 */
  function mergeLegacyEngines(raw) {
    let legacy = [];
    try {
      legacy = JSON.parse(localStorage.getItem(MY_KEY) || "[]");
    } catch {
      legacy = [];
    }
    if (!Array.isArray(legacy) || !legacy.length) return raw;
    const list = cleanEngines(raw.customEngines);
    const seen = new Set(list.map((item) => `${item.name}|${item.url}`));
    for (const item of legacy) {
      if (!item || typeof item.name !== "string" || typeof item.url !== "string") continue;
      if (!/^https?:\/\//i.test(item.url) || !item.url.includes("%s")) continue;
      const key = `${item.name}|${item.url}`;
      if (seen.has(key) || list.length >= 12) continue;
      seen.add(key);
      list.push({
        id: `c${Date.now().toString(36)}${list.length}`,
        name: item.name.slice(0, 24),
        url: item.url.slice(0, 400),
      });
    }
    raw.customEngines = list;
    try {
      localStorage.removeItem(MY_KEY);
    } catch {
      // 清不掉也不影响并库结果。
    }
    return raw;
  }

  let myEngines = (() => {
    const raw = mergeLegacyEngines(loadSharedSettings());
    if (Array.isArray(raw.customEngines) && raw.customEngines.length) {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(raw));
      } catch {
        // 存储不可用时只影响本次会话。
      }
    }
    return cleanEngines(raw.customEngines);
  })();

  // ── 注入 DOM ────────────────────────────────────────────────────────────
  // 设置页的「显示 AI 帮搜」；关掉后入口与 ? 前缀都不再工作。
  const aiEnabled = (() => {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return raw.showAiSearch !== false;
    } catch {
      return true;
    }
  })();

  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "ai-chip";
  chip.id = "ai-chip";
  chip.setAttribute("aria-pressed", "false");
  chip.innerHTML =
    '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">' +
    '<path d="M12 3.5Q13 11 20.5 12Q13 13 12 20.5Q11 13 3.5 12Q11 11 12 3.5Z" fill="currentColor"/></svg>AI search';
  foot.insertBefore(chip, foot.querySelector(".foot-right"));
  if (!aiEnabled) chip.style.display = "none";

  // AI 模式里只露一个 v 的引擎选择键；默认占着位置但透明，避免切换时布局跳。
  const aiEngine = document.createElement("button");
  aiEngine.type = "button";
  aiEngine.className = "ai-engine";
  aiEngine.id = "ai-engine";
  aiEngine.setAttribute("aria-label", "Choose search engine");
  aiEngine.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  chip.after(aiEngine);
  if (!aiEnabled) aiEngine.style.display = "none";

  wrap.insertAdjacentHTML(
    "beforeend",
    `<section class="ai-reply" id="ai-reply" hidden aria-live="polite">
      <div class="reply-head">
        <span class="dot" aria-hidden="true"></span>
        <span id="ai-status">Analyzing</span>
        <span class="model" id="ai-model"></span>
      </div>
      <p class="reply-text" id="ai-text"></p>
      <div class="ai-setup" id="ai-setup" hidden></div>
      <div class="suggest-wrap">
        <div class="suggest" id="ai-suggest" hidden></div>
        <div class="ai-more" id="ai-more" hidden aria-hidden="true"></div>
      </div>
      <div class="reply-foot">
        <button id="ai-again" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>
          <span>Regenerate</span>
        </button>
        <button id="ai-copy" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5"/></svg>
          <span>Copy all</span>
        </button>
        <button id="ai-close" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
          <span>Close</span>
        </button>
        <button id="ai-settings" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
          <span>Settings</span>
        </button>
        <span class="meta" id="ai-meta"></span>
      </div>
    </section>`,
  );

  const reply = document.getElementById("ai-reply");
  const setupEl = document.getElementById("ai-setup");
  const statusEl = document.getElementById("ai-status");
  const modelEl = document.getElementById("ai-model");
  const textEl = document.getElementById("ai-text");
  const suggestEl = document.getElementById("ai-suggest");
  const moreEl = document.getElementById("ai-more");
  const metaEl = document.getElementById("ai-meta");
  const engineButton = document.getElementById("engine");
  const engineMenu = document.getElementById("engine-menu");
  const stageEl = document.querySelector(".stage");

  let aiMode = false;
  let controller = null;
  /** 每次提问自增；只有最新一次请求允许改 UI 与清 busy。 */
  let askSeq = 0;
  let lastQuestion = "";
  let lastSuggestions = [];
  let streamedRows = 0;

  // DeepSeek 手册的取模型方式：GET /models（Bearer key），返回 data[].id。
  // 不再把 "deepseek-flash[1M]" 这种展示名写死在请求里。
  let modelPromise = null;
  async function resolveModel() {
    if (!cfg.key) return;
    if (!modelPromise) {
      modelPromise = (async () => {
        try {
          // 用字符串拼接而不是 new URL("/models", base)：后者会丢掉 base 里的路径（如 /v1）。
          const res = await fetch(`${cfg.base}/models`, {
            headers: { authorization: `Bearer ${cfg.key}` },
          });
          if (!res.ok) {
            modelPromise = null; // 失败不缓存，下次提问再试一次
            return;
          }
          const data = await res.json();
          const ids = (data?.data ?? []).map((item) => item?.id).filter(Boolean);
          if (!ids.length) {
            modelPromise = null;
            return;
          }
          // 配置里的模型若仍在列表里就保留，否则用 /models 返回的第一个——不写死模型名。
          const wanted = String(cfg.model || "").split("[")[0];
          cfg.model = ids.includes(wanted) ? wanted : ids[0];
          if (!reply.hidden) modelEl.textContent = cfg.model;
        } catch {
          // 拉不到就继续用配置里的名字，但别把失败结果缓存一整个会话。
          modelPromise = null;
        }
      })();
    }
    return modelPromise;
  }
  void resolveModel();

  // 设置页保存后，已经打开的新标签页也能立刻用新配置。
  window.addEventListener("storage", (event) => {
    if (event.key !== CFG_KEY) return;
    try {
      Object.assign(cfg, normalizeCfg(JSON.parse(event.newValue || "{}")));
      modelPromise = null;
      void resolveModel();
    } catch {
      // 配置坏了就继续用旧值。
    }
  });

  // 引擎选择器收窄动画需要以真实宽度为起点，否则前 1/3 不动、最后才突然塌。
  const engineWrap = form.querySelector(".engine-wrap");
  function syncEngineWidth() {
    if (!engineWrap || aiMode) return;
    engineWrap.style.setProperty("--engine-w", `${engineWrap.offsetWidth}px`);
  }
  syncEngineWidth();
  if (engineButton) new ResizeObserver(syncEngineWidth).observe(engineButton);

  // 接口与「我的引擎」统一交给设置页；这里只负责跳过去。
  // TODO: 设置页需要补一块 AI 接口 / 我的引擎区域（后续优化）。
  const openSettings = () => document.getElementById("open-settings")?.click();

  // ── AI 模式：大字的黑 → 焕彩扫入 ──────────────────────────────────────
  // 在 hint-inner 里叠两层与 hint 同字形的副本：一层填色、一层描边光。
  // 打字机改的是 .hint-type，所以用 MutationObserver 把当前文字同步过来。
  const hintEl = document.querySelector(".hint");
  const hintInner = hintEl?.querySelector(".hint-inner");
  const hintType = hintEl?.querySelector(".hint-type");
  if (hintEl && hintInner) {
    const hintFx = document.createElement("span");
    hintFx.className = "hint-ai-fx";
    hintFx.setAttribute("aria-hidden", "true");
    const hintEdge = document.createElement("span");
    hintEdge.className = "hint-ai-edge";
    hintEdge.setAttribute("aria-hidden", "true");
    hintInner.append(hintFx, hintEdge);
    if (hintType) {
      const syncHintAi = () => {
        const text = hintType.textContent ?? "";
        hintFx.textContent = text;
        hintEdge.textContent = text;
      };
      new MutationObserver(syncHintAi).observe(hintType, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      syncHintAi();
    }
  }

  // ── AI 模式：小字解码 ──────────────────────────────────────────────────
  // AI 开启时 eyebrow / kbd 先乱码滚动、再解析回原文，总时长约 0.72s，
  // 与大字焕彩的 0.8s 扫入对齐；关闭时直接还原，不播退场乱码。
  const SMALL_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+=<>";
  const smallTextTargets = [
    document.getElementById("eyebrow"),
    document.querySelector(".kbd"),
  ].filter(Boolean);
  const smallTextOrig = new WeakMap();
  let smallTextToken = 0;
  let smallWaveAt = 0;

  /** 解码解析完后，逐字包成 span 做轻微波浪；空格保留为文本节点。 */
  function startWave(el) {
    const text = el.textContent ?? "";
    el.textContent = "";
    el.classList.add("is-ai-wave");
    [...text].forEach((ch, i) => {
      if (ch === " ") {
        el.append(document.createTextNode(" "));
        return;
      }
      const span = document.createElement("span");
      span.className = "ai-char";
      span.style.setProperty("--i", String(i));
      span.textContent = ch;
      el.append(span);
    });
  }

  function stopWave(el) {
    el.classList.remove("is-ai-wave");
  }

  function decodeSmallText(on) {
    const token = ++smallTextToken;
    for (const el of smallTextTargets) el.classList.toggle("is-ai-small", on);
    if (!on) {
      for (const el of smallTextTargets) {
        stopWave(el);
        const orig = smallTextOrig.get(el);
        if (orig !== undefined) {
          el.textContent = orig;
          smallTextOrig.delete(el);
        }
      }
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const el of smallTextTargets) smallTextOrig.set(el, el.textContent ?? "");
    const total = 16;
    let frame = 0;
    const tick = () => {
      if (token !== smallTextToken) return;
      frame += 1;
      for (const el of smallTextTargets) {
        const orig = smallTextOrig.get(el) ?? "";
        const reveal = Math.floor((frame / total) * orig.length);
        el.textContent = [...orig]
          .map((ch, i) =>
            ch === " " || i < reveal
              ? ch
              : SMALL_GLYPHS[Math.floor(Math.random() * SMALL_GLYPHS.length)],
          )
          .join("");
      }
      if (frame < total) {
        window.setTimeout(tick, 45);
      } else {
        smallWaveAt = performance.now();
        for (const el of smallTextTargets) {
          const orig = smallTextOrig.get(el);
          if (orig !== undefined) {
            el.textContent = orig;
            startWave(el);
          }
        }
      }
    };
    tick();
  }

  // ── AI 后缀「with AI」：沿用设置里选的小字出场特效 ──────────────────────
  // 行宽由 CSS 负责（原文字先左移），这里只负责字样本身怎么出现。
  const suffixEl = document.querySelector(".eyebrow-ai");
  const SUFFIX_TEXT = " with AI";
  const SMALL_FX = ["slash", "split", "fade", "blur", "decrypt", "type", "shine", "slide", "glitch"];
  const SUFFIX_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*";
  let suffixToken = 0;
  let suffixEffect = "slash";

  /** 只取消自己做过的 WAAPI 动画，别误杀 CSS 过渡（max-width 的展开/收窄）。 */
  function cancelSuffixAnims() {
    for (const anim of suffixEl.getAnimations()) {
      if (typeof CSSTransition !== "undefined" && anim instanceof CSSTransition) continue;
      anim.cancel();
    }
  }

  function readTextFx() {
    try {
      const raw = localStorage.getItem("ascii-ocean-home:settings");
      const fx = raw ? JSON.parse(raw).textFx : "";
      if (fx === "random") return SMALL_FX[Math.floor(Math.random() * SMALL_FX.length)];
      return SMALL_FX.includes(fx) ? fx : "slash";
    } catch {
      return "slash";
    }
  }

  function splitSuffix() {
    const spans = [];
    suffixEl.textContent = "";
    for (const ch of SUFFIX_TEXT) {
      if (ch === " ") {
        suffixEl.append(document.createTextNode(" "));
        continue;
      }
      const span = document.createElement("span");
      span.textContent = ch;
      span.style.display = "inline-block";
      span.style.willChange = "transform, opacity, filter";
      suffixEl.append(span);
      spans.push(span);
    }
    return spans;
  }

  /** 进入波浪：索引接在 eyebrow 之后，并用 --wave-shift 对齐相位。 */
  function startSuffixWave() {
    if (!suffixEl) return;
    const eyeb = document.getElementById("eyebrow");
    const base = [...(eyeb.textContent ?? "")].length;
    const shift = smallWaveAt ? Math.max(0, performance.now() - smallWaveAt) : 0;
    cancelSuffixAnims();
    suffixEl.textContent = "";
    suffixEl.style.opacity = "1";
    suffixEl.style.setProperty("--wave-shift", `-${Math.round(shift)}ms`);
    [...SUFFIX_TEXT].forEach((ch, i) => {
      if (ch === " ") {
        suffixEl.append(document.createTextNode(" "));
        return;
      }
      const span = document.createElement("span");
      span.className = "ai-char";
      span.style.setProperty("--i", String(base + i));
      span.textContent = ch;
      suffixEl.append(span);
    });
    suffixEl.classList.add("is-ai-wave");
  }

  function hideSuffix() {
    const token = ++suffixToken;
    if (!suffixEl) return;
    const effect = suffixEffect;
    suffixEl.classList.remove("is-ai-wave");
    cancelSuffixAnims();
    suffixEl.textContent = SUFFIX_TEXT;
    suffixEl.style.cssText = "";
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    suffixEl.style.opacity = "1";

    const done = (delay) => {
      window.setTimeout(() => {
        if (token !== suffixToken) return;
        cancelSuffixAnims();
        suffixEl.textContent = SUFFIX_TEXT;
        suffixEl.style.cssText = "";
      }, delay);
    };

    // 用进来时的特效反向退出，别一刀切淡出。
    if (effect === "slash") {
      suffixEl.animate(
        [
          { clipPath: "polygon(0 0, 125% 0, 100% 100%, 0 100%)", opacity: 1, transform: "none" },
          { clipPath: "polygon(0 0, 0% 0, -25% 100%, 0 100%)", opacity: 0, transform: "translateX(-4px) skewX(-12deg)" },
        ],
        { duration: 300, easing: "cubic-bezier(.55,0,.8,.4)", fill: "both" },
      );
      done(340);
      return;
    }
    if (effect === "type") {
      let i = SUFFIX_TEXT.length;
      const tick = () => {
        if (token !== suffixToken) return;
        i -= 1;
        suffixEl.textContent = SUFFIX_TEXT.slice(0, Math.max(0, i));
        if (i > 0) window.setTimeout(tick, 22);
        else done(80);
      };
      tick();
      return;
    }
    if (effect === "decrypt") {
      const total = 7;
      let frame = 0;
      const tick = () => {
        if (token !== suffixToken) return;
        frame += 1;
        suffixEl.textContent = [...SUFFIX_TEXT]
          .map((ch) => (ch === " " ? " " : SUFFIX_GLYPHS[Math.floor(Math.random() * SUFFIX_GLYPHS.length)]))
          .join("");
        if (frame < total) window.setTimeout(tick, 35);
        else {
          suffixEl.textContent = "";
          done(60);
        }
      };
      tick();
      return;
    }
    if (effect === "shine" || effect === "slide") {
      const anim = effect === "slide"
        ? suffixEl.animate(
            [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(8px)" }],
            { duration: 380, easing: "cubic-bezier(.22,.61,.36,1)", fill: "both" },
          )
        : suffixEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 340, easing: "ease", fill: "both" });
      anim.finished.then(() => done(0)).catch(() => {});
      return;
    }

    const spans = splitSuffix();
    spans.forEach((span, i) => {
      if (effect === "split") {
        span.animate(
          [
            { opacity: 1, transform: "none" },
            { opacity: 0, transform: "translateY(9px)" },
          ],
          { duration: 380, delay: i * 16, easing: "cubic-bezier(.55,0,.8,.4)", fill: "both" },
        );
      } else if (effect === "blur") {
        span.animate(
          [
            { opacity: 1, filter: "blur(0px)", transform: "none" },
            { opacity: 0, filter: "blur(6px)", transform: "translateY(5px)" },
          ],
          { duration: 400, delay: i * 14, easing: "cubic-bezier(.55,0,.8,.4)", fill: "both" },
        );
      } else if (effect === "glitch") {
        const dx = (Math.random() - 0.5) * 4;
        const dy = (Math.random() - 0.5) * 2;
        span.animate(
          [
            { opacity: 1, transform: "none", textShadow: "none" },
            { opacity: 0, transform: `translate(${dx}px, ${dy}px)`, textShadow: "1px 0 rgba(255,0,80,.7), -1px 0 rgba(0,200,255,.7)" },
          ],
          { duration: 320 + Math.random() * 160, delay: i * 8, easing: "steps(4)", fill: "both" },
        );
      } else {
        span.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 320,
          delay: i * 12,
          easing: "ease-in",
          fill: "both",
        });
      }
    });
    done(820);
  }

  function playSuffixFx() {
    if (!suffixEl) return;
    const token = ++suffixToken;
    const effect = readTextFx();
    suffixEffect = effect;
    cancelSuffixAnims();
    suffixEl.textContent = SUFFIX_TEXT;
    suffixEl.style.cssText = "";
    suffixEl.style.opacity = "0";
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      suffixEl.style.opacity = "1";
      return;
    }

    const finish = (delay) => {
      window.setTimeout(() => {
        if (token !== suffixToken) return;
        cancelSuffixAnims();
        suffixEl.textContent = SUFFIX_TEXT;
        suffixEl.style.cssText = "";
        startSuffixWave();
      }, delay);
    };

    // 等原文字先左移一段，再播字样出场。
    window.setTimeout(() => {
      if (token !== suffixToken) return;
      suffixEl.style.opacity = "1";
      if (effect === "slash") {
        suffixEl.animate(
          [
            { clipPath: "polygon(0 0, 0% 0, -25% 100%, 0 100%)", opacity: 0, transform: "translateX(-4px) skewX(-12deg)" },
            { clipPath: "polygon(0 0, 125% 0, 100% 100%, 0 100%)", opacity: 1, transform: "none" },
          ],
          { duration: 640, easing: "cubic-bezier(.16,1,.3,1)", fill: "both" },
        );
        finish(760);
        return;
      }
      if (effect === "decrypt") {
        const total = 14;
        let frame = 0;
        const tick = () => {
          if (token !== suffixToken) return;
          frame += 1;
          const reveal = Math.floor((frame / total) * SUFFIX_TEXT.length);
          suffixEl.textContent = [...SUFFIX_TEXT]
            .map((ch, i) =>
              ch === " " || i < reveal
                ? ch
                : SUFFIX_GLYPHS[Math.floor(Math.random() * SUFFIX_GLYPHS.length)],
            )
            .join("");
          if (frame < total) window.setTimeout(tick, 35);
          else finish(120);
        };
        tick();
        return;
      }
      if (effect === "type") {
        suffixEl.textContent = "";
        let i = 0;
        const tick = () => {
          if (token !== suffixToken) return;
          i += 1;
          suffixEl.textContent = SUFFIX_TEXT.slice(0, i);
          if (i < SUFFIX_TEXT.length) window.setTimeout(tick, 24);
          else finish(140);
        };
        tick();
        return;
      }
      if (effect === "shine") {
        const color = getComputedStyle(suffixEl).color;
        suffixEl.style.backgroundImage = `linear-gradient(100deg, ${color} 30%, #fff 50%, ${color} 70%)`;
        suffixEl.style.backgroundSize = "250% 100%";
        suffixEl.style.webkitBackgroundClip = "text";
        suffixEl.style.backgroundClip = "text";
        suffixEl.style.color = "transparent";
        suffixEl.animate(
          [
            { opacity: 0, backgroundPosition: "150% 0" },
            { opacity: 1, backgroundPosition: "-50% 0" },
          ],
          { duration: 760, easing: "cubic-bezier(.22,.61,.36,1)", fill: "both" },
        );
        finish(900);
        return;
      }
      if (effect === "slide") {
        suffixEl.animate(
          [
            { opacity: 0, transform: "translateY(8px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 460, easing: "cubic-bezier(.22,.61,.36,1)", fill: "both" },
        );
        finish(600);
        return;
      }
      const spans = splitSuffix();
      spans.forEach((span, i) => {
        if (effect === "split") {
          span.animate(
            [
              { opacity: 0, transform: "translateY(9px)" },
              { opacity: 1, transform: "none" },
            ],
            { duration: 420, delay: i * 20, easing: "cubic-bezier(.22,.61,.36,1)", fill: "both" },
          );
        } else if (effect === "blur") {
          span.animate(
            [
              { opacity: 0, filter: "blur(6px)", transform: "translateY(5px)" },
              { opacity: 1, filter: "blur(0px)", transform: "none" },
            ],
            { duration: 520, delay: i * 16, easing: "cubic-bezier(.22,.61,.36,1)", fill: "both" },
          );
        } else if (effect === "glitch") {
          const dx = (Math.random() - 0.5) * 4;
          const dy = (Math.random() - 0.5) * 2;
          span.animate(
            [
              { opacity: 0, transform: `translate(${dx}px, ${dy}px)`, textShadow: "1px 0 rgba(255,0,80,.7), -1px 0 rgba(0,200,255,.7)" },
              { opacity: 1, transform: "none", textShadow: "none" },
            ],
            { duration: 340 + Math.random() * 180, delay: i * 10, easing: "steps(4)", fill: "both" },
          );
        } else {
          // fade：纯透明度逐字淡入
          span.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: 480,
            delay: i * 18,
            easing: "ease-out",
            fill: "both",
          });
        }
      });
      finish(700);
    }, 180);
  }

  // ── 模式 ────────────────────────────────────────────────────────────────
  /** 与首页同一套语言规则：设置里的 lang 优先，auto 跟随浏览器。 */
  function uiLang() {
    try {
      const raw = JSON.parse(localStorage.getItem("ascii-ocean-home:settings") || "{}");
      // 主页语言默认英文；旧的单一 lang 字段兼容读取。
      const lang = raw.langHome ?? raw.lang;
      if (lang === "zh" || lang === "en") return lang;
      if (lang !== "auto") return "en";
    } catch {
      // 设置读不出来就跟随浏览器。
    }
    return (navigator.language || "en").toLowerCase().startsWith("zh") ? "zh" : "en";
  }

  /** 未配置 Key 时的图形化三步提示：钥匙图标 + 编号步骤。 */
  function renderSetupHint() {
    if (!setupEl) return;
    const zh = uiLang() === "zh";
    const steps = zh
      ? ["打开设置，找到「AI 帮搜」", "粘上 API Key（只存在本机）", "回到这里再问一次"]
      : ["Open Settings → AI search", "Paste your API key (stays local)", "Come back and ask again"];
    setupEl.innerHTML =
      '<div class="setup-art" aria-hidden="true">' +
      '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.6" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="16" cy="32" r="6"/><path d="M20.5 27.5 33 15"/>' +
      '<path d="M29 19l3 3M32 16l3 3"/>' +
      '<path d="M36.5 29.5l1.2 3.2 3.2 1.2-3.2 1.2-1.2 3.2-1.2-3.2-3.2-1.2 3.2-1.2z"/>' +
      "</svg></div>" +
      '<ol class="setup-steps">' +
      steps.map((t, i) => '<li><span class="n">' + (i + 1) + "</span><span>" + t + "</span></li>").join("") +
      "</ol>";
    setupEl.hidden = false;
  }

  function placeholderFor(on) {
    const lang = uiLang();
    if (on) {
      return lang === "zh"
        ? "描述你想找什么，AI 会把它变成搜索词"
        : "Describe what you're looking for — AI will turn it into search terms";
    }
    const name = document.querySelector("#engine-label")?.textContent?.trim() || "Bing";
    return lang === "zh" ? `使用 ${name} 搜索或输入网址` : `Search ${name} or enter a URL`;
  }

  function setAiMode(on, { focus = true } = {}) {
    if (!aiEnabled && on) return;
    aiMode = on;
    chip.setAttribute("aria-pressed", String(on));
    form.classList.toggle("is-ai", on);
    wrap.classList.toggle("is-ai", on);
    hintEl?.classList.toggle("is-ai-hint", on);
    decodeSmallText(on);
    if (on) playSuffixFx();
    else hideSuffix();
    // 切换时把可能开着的引擎菜单收掉，避免它悬在已淡出的选择器旁边。
    if (engineMenu && !engineMenu.hidden) engineButton?.click();
    input.placeholder = placeholderFor(on);
    // 退出只隐藏卡片，不清结果；下次进来还能原样显示。
    if (!on) hideReply();
    if (focus) input.focus();
  }
  chip.addEventListener("click", () => {
    const next = !aiMode;
    setAiMode(next);
    // 再次点 AI：有上次结果就直接亮出来，不重新请求。
    if (next) showPreservedReply();
  });
  input.addEventListener("input", () => {
    if (!aiEnabled) return;
    if (/^[?？]/.test(input.value) && !aiMode) setAiMode(true, { focus: false });
  });

  // ── 回复面板 ────────────────────────────────────────────────────────────
  function openReply() {
    reply.hidden = false;
    reply.classList.remove("is-error");
    syncReplyHeight();
    // 首页自己的历史面板会挡在下面，打开分析面板时先收掉。
    const hist = document.getElementById("history");
    if (hist && !hist.hidden) {
      hist.hidden = true;
      document.getElementById("history-slot")?.classList.remove("is-open");
    }
    // 卡片先出现，下一帧再让整块上移；反转时在 hideReply 里落回。
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!reply.hidden) stageEl?.classList.add("is-ai");
      });
    });
    // 整块上移动画结束后，按新的顶部位置重算一次面板高度。
    window.setTimeout(() => {
      if (!reply.hidden) syncReplyHeight(false);
    }, 500);
  }

  // 结果卡片固定高度：内容在卡片内部滚动，卡片不随结果多少伸缩。
  // 44vh 让「搜索框 + 卡片」在整块上移后大致落在视觉中心附近。
  function replyHeight() {
    return Math.min(420, Math.max(260, Math.round(window.innerHeight * 0.4)));
  }
  function syncReplyHeight() {
    if (reply.hidden) return;
    const h = replyHeight();
    reply.style.height = `${h}px`;
    reply.style.maxHeight = `${h}px`;
    reply.style.transition = "";
    // 高度落定后再数一次「还有几条没露出来」。
    requestAnimationFrame(updateMoreHint);
  }

  // 隐藏（保留内容）：退出 AI 模式 / Close / 普通搜索时用。
  function hideReply() {
    controller?.abort();
    controller = null;
    stageEl?.classList.remove("is-ai");
    reply.hidden = true;
    setBusy(false);
  }

  function hasPreservedReply() {
    return (
      Boolean(lastQuestion) &&
      (lastSuggestions.length > 0 ||
        textEl.textContent.trim() !== "" ||
        suggestEl.textContent.trim() !== "")
    );
  }

  // 重新点开 AI 键时原样亮出上一次的结果，不重新请求。
  function showPreservedReply() {
    if (!hasPreservedReply()) return;
    reply.hidden = false;
    syncReplyHeight();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!reply.hidden) stageEl?.classList.add("is-ai");
      });
    });
  }

  function setBusy(on) {
    sendBtn.classList.toggle("is-busy", on);
    sendBtn.setAttribute("aria-label", on ? "Stop" : "Search");
  }

  function scrollCardIntoView() {
    requestAnimationFrame(() => reply.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  // ── 站点识别与解析 ──────────────────────────────────────────────────────
  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      return "";
    }
  }
  function knownFor(host) {
    return KNOWN.find((item) => host === item.domain || host.endsWith(`.${item.domain}`));
  }
  function engineFrom(rawName, rawUrl) {
    const url = rawUrl.trim().replace(/[`<>]/g, "").replace(/%s/g, "{q}");
    if (!/^https:\/\//i.test(url) || !url.includes("{q}")) return null;
    const host = hostOf(url);
    if (!host) return null;
    const known = knownFor(host);
    const name = known?.label ?? (rawName.trim().replace(/[`*]/g, "") || host);
    return {
      name,
      url: known?.url ?? url,
      host,
      builtIn: BUILT_IN.has(host) || Boolean(known && BUILT_IN.has(known.domain)),
    };
  }

  function parseSuggestions(text) {
    const out = [];
    for (const raw of text.split(/\n+/)) {
      const m = raw.match(/^\s*(?:[-•*]|\d+[.、)])\s*(.+)$/);
      if (!m) continue;
      const [queryPart, rest] = m[1].replace(/\*\*/g, "").split("|");
      const query = (queryPart || "").replace(/^[「『"']|[」』"']$/g, "").trim();
      if (!query) continue;
      const engines = [];
      for (const piece of (rest || "").split(/[;；\n]/)) {
        const pieceText = piece.trim();
        if (!pieceText) continue;
        let name = "";
        let url = "";
        const md = pieceText.match(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/);
        if (md) {
          name = md[1];
          url = md[2];
        } else {
          const sep = pieceText.search(/[=＝]/);
          const colon = pieceText.search(/[：:]/);
          if (sep >= 0) {
            name = pieceText.slice(0, sep);
            url = pieceText.slice(sep + 1);
          } else if (colon >= 0 && /https?:\/\//i.test(pieceText.slice(colon + 1))) {
            name = pieceText.slice(0, colon);
            url = pieceText.slice(colon + 1);
          } else {
            const hit = pieceText.match(/https?:\/\/\S+/i);
            if (hit) {
              url = hit[0];
              name = pieceText.slice(0, hit.index).replace(/[（(：:=\-–—\s]+$/, "");
            }
          }
        }
        url = url.trim().replace(/[)）.,，。]+$/, "");
        const engine = engineFrom(name, url);
        if (engine) engines.push(engine);
        if (engines.length >= 2) break;
      }
      if (query.length <= 80) out.push({ q: query, engines });
    }
    return out;
  }

  const FALLBACK = {
    name: "Bing",
    url: "https://www.bing.com/search?q={q}",
    host: "bing.com",
    builtIn: true,
  };

  function openEngine(engine, query) {
    const target = engine?.url?.includes("{q}") ? engine : FALLBACK;
    window.open(target.url.replace("{q}", encodeURIComponent(query)), "_blank");
  }

  const GENERIC_SUBDOMAIN = new Set([
    "www", "search", "s", "m", "so", "detail", "list", "bbs",
    "ks", "ask", "shop", "item", "product", "www2",
  ]);
  function siteKey(host) {
    const known = knownFor(host);
    if (known) return known.domain;
    const labels = host.split(".");
    return labels.find((label) => !GENERIC_SUBDOMAIN.has(label)) || labels[0] || host;
  }
  function siteDot(engine) {
    const host = engine.host || hostOf(String(engine.url || "").replace(/%s/g, "q"));
    const key = siteKey(host);
    const dot = document.createElement("span");
    dot.className = "site-dot";
    dot.textContent = (key[0] || "?").toUpperCase();
    return dot;
  }
  function myHosts() {
    return new Set(myEngines.map((mine) => hostOf(mine.url.replace(/%s/g, "q"))));
  }

  // ── 结果磁贴 ────────────────────────────────────────────────────────────
  function appendSuggestionRow(item, index) {
    suggestEl.querySelector(".suggest-empty")?.remove();
    const added = myHosts();
    const row = document.createElement("div");
    row.className = "suggest-row";
    row.style.opacity = "0";
    row.style.transform = "translateY(4px)";

    let engines = item.engines.length ? item.engines : [FALLBACK];
    // 模型如果推荐的是通用搜索（Bing / 百度 / Google…），以首页当前选中的引擎为首选。
    if (engines.some((engine) => GENERAL_HOSTS.has(engine.host))) {
      const current = currentEngine();
      // 通用搜索交给当前引擎；模型给的其他站（知乎/B站…）保留。
      engines = [
        current,
        ...engines.filter((engine) => !GENERAL_HOSTS.has(engine.host)),
      ].slice(0, 2);
    }
    const primary = engines[0];

    const qBtn = document.createElement("button");
    qBtn.type = "button";
    qBtn.className = "suggest-q";
    qBtn.setAttribute("aria-label", `Search with ${primary.name}`);
    qBtn.innerHTML = '<span class="n"></span><span class="q-text"></span><span class="go">↗</span>';
    qBtn.querySelector(".n").textContent = String(index + 1).padStart(2, "0");
    qBtn.querySelector(".q-text").textContent = item.q;
    qBtn.addEventListener("click", () => openEngine(primary, item.q));

    const pillRow = document.createElement("div");
    pillRow.className = "engines";
    engines.forEach((engine, engineIndex) => {
      const isPrimary = engineIndex === 0;
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = isPrimary ? "eng is-primary" : "eng";
      pill.append(siteDot(engine));
      const label = document.createElement("span");
      label.textContent = engine.name;
      pill.append(label);
      if (isPrimary) {
        const arrow = document.createElement("span");
        arrow.className = "arrow";
        arrow.textContent = "↗";
        pill.append(arrow);
      }
      pill.addEventListener("click", () => openEngine(engine, item.q));

      if (engine.builtIn) {
        pillRow.append(pill);
        return;
      }

      const group = document.createElement("span");
      group.className = "eng-group";
      if (added.has(engine.host)) group.classList.add("is-added");
      group.append(pill);
      if (added.has(engine.host)) {
        const ok = document.createElement("span");
        ok.className = isPrimary ? "eng-ok is-primary" : "eng-ok";
        ok.textContent = "✓";
        ok.setAttribute("role", "img");
        ok.setAttribute("aria-label", "Already in my engines");
        group.append(ok);
      } else {
        const add = document.createElement("button");
        add.type = "button";
        add.className = isPrimary ? "eng-add is-primary" : "eng-add";
        add.textContent = "+";
        add.setAttribute("aria-label", `Add to my engines: ${engine.name}`);
        add.addEventListener("click", () => addEngine(engine, group, isPrimary));
        group.append(add);
      }
      pillRow.append(group);
    });

    row.append(qBtn, pillRow);
    suggestEl.append(row);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        row.style.transition =
          "opacity 380ms ease, transform 380ms cubic-bezier(0.22, 0.61, 0.36, 1)";
        row.style.opacity = "1";
        row.style.transform = "none";
        window.setTimeout(() => {
          if (row.isConnected) {
            row.style.transition = "";
            updateMoreHint();
          }
        }, 400);
      });
    });
  }

  function renderSuggestions(list, { reset = true } = {}) {
    lastSuggestions = list;
    if (reset) {
      suggestEl.textContent = "";
      streamedRows = 0;
    }
    while (streamedRows < list.length) {
      appendSuggestionRow(list[streamedRows], streamedRows);
      streamedRows += 1;
    }
    if (list.length > 0) suggestEl.hidden = false;
    updateMoreHint();
    requestAnimationFrame(updateMoreHint);
  }

  function resetSuggestions() {
    lastSuggestions = [];
    streamedRows = 0;
    suggestEl.textContent = "";
    suggestEl.hidden = true;
    updateMoreHint();
  }

  function showSuggestPlaceholder(text) {
    suggestEl.hidden = false;
    suggestEl.textContent = "";
    const p = document.createElement("p");
    p.className = "suggest-empty";
    p.textContent = text;
    suggestEl.append(p);
    updateMoreHint();
    syncReplyHeight();
  }

  async function drainRows() {
    const rows = [...suggestEl.querySelectorAll(".suggest-row")];
    if (!rows.length) {
      suggestEl.textContent = "";
      streamedRows = 0;
      return;
    }
    const step = 55;
    const tasks = rows.map((row, index) => {
      const delay = (rows.length - 1 - index) * step;
      row.style.transition = `opacity 200ms ease ${delay}ms, transform 200ms ease ${delay}ms`;
      row.style.opacity = "0";
      row.style.transform = "translateY(-5px)";
      return new Promise((resolve) => {
        window.setTimeout(() => {
          row.remove();
          syncReplyHeight();
          resolve();
        }, delay + 210);
      });
    });
    await Promise.all(tasks);
    suggestEl.textContent = "";
    streamedRows = 0;
    updateMoreHint();
  }

  // 和首页三处隐藏滚动区同一套提示：只报「下面还有几条没完整露出来」。
  function updateMoreHint() {
    if (suggestEl.hidden) {
      moreEl.hidden = true;
      return;
    }
    const box = suggestEl.getBoundingClientRect();
    let rest = 0;
    for (const row of suggestEl.querySelectorAll(".suggest-row")) {
      if (row.getBoundingClientRect().bottom > box.bottom + 2) rest += 1;
    }
    moreEl.hidden = rest === 0;
    if (rest > 0) moreEl.textContent = `${rest} more ↓`;
  }

  function updateStreamingView(answer, final) {
    const lines = answer.split("\n");
    const complete = final ? lines : lines.slice(0, -1);
    const intro = complete
      .filter((line) => line.trim() && !/^\s*(?:[-•*]|\d+[.、)])\s/.test(line))
      .join("\n")
      .trim();
    if (intro) {
      textEl.classList.remove("is-waiting");
      textEl.textContent = intro;
    }
    const rows = parseSuggestions(complete.join("\n"));
    renderSuggestions(rows, { reset: false });
    syncReplyHeight();
    return rows;
  }

  const ENGINE_LIMIT = 12;
  // ── 添加引擎的水波纹：从按钮位置向外扩散，全屏一圈圈散开 ────────────
  // 用一块临时 canvas 画，不碰 DOM 布局；结束后自己移除。
  function rippleFrom(el) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const canvas = document.createElement("canvas");
    canvas.className = "ai-ripple";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText =
      "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:80;opacity:1";
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    document.body.append(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      return;
    }
    ctx.scale(dpr, dpr);

    // 比 + 按钮大三倍左右：直径 = 按钮尺寸 × 3，边缘渐隐，不铺满全屏。
    const size = Math.max(rect.width, rect.height, 18);
    const maxR = (size * 3) / 2;
    const dark = document.documentElement.classList.contains("dark");
    const rgb = dark ? "255, 255, 255" : "45, 90, 160";
    const rings = [
      { delay: 0, strength: 1 },
      { delay: 90, strength: 0.65 },
    ];
    const DURATION = 620;
    const start = performance.now();

    const frame = (now) => {
      const t = now - start;
      ctx.clearRect(0, 0, w, h);
      // 落点的小水花
      if (t < 160) {
        const p = t / 160;
        const r = size * 0.3 + p * size * 0.6;
        const a = (1 - p) * (dark ? 0.45 : 0.35);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, `rgba(${rgb}, ${a})`);
        g.addColorStop(0.6, `rgba(${rgb}, ${(a * 0.5).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const ring of rings) {
        const p = (t - ring.delay) / (DURATION - ring.delay);
        if (p <= 0 || p >= 1) continue;
        const eased = 1 - Math.pow(1 - p, 2);
        const r = Math.max(1, eased * maxR);
        const fade = Math.pow(1 - p, 1.4) * ring.strength;

        // 软带：中段有颜色，内外两侧都渐隐到透明。
        const band = 2.5 + 6 * (1 - p);
        const grad = ctx.createRadialGradient(
          cx, cy, Math.max(0, r - band),
          cx, cy, r + band,
        );
        grad.addColorStop(0, `rgba(${rgb}, 0)`);
        grad.addColorStop(0.55, `rgba(${rgb}, ${(fade * 0.55).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r + band, 0, Math.PI * 2);
        ctx.fill();

        // 波峰细边
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb}, ${(fade * 0.5).toFixed(3)})`;
        ctx.lineWidth = (1 - p) * 1.4 + 0.4;
        ctx.stroke();
      }
      if (t < DURATION) requestAnimationFrame(frame);
      else canvas.remove();
    };
    requestAnimationFrame(frame);
  }

  function addEngine(engine, group, primary) {
    if (myEngines.length >= ENGINE_LIMIT) {
      statusEl.textContent = `My engines is full (${ENGINE_LIMIT})`;
      return;
    }
    const key = siteKey(engine.host);
    if (myEngines.some((mine) => siteKey(hostOf(mine.url.replace(/%s/g, "q"))) === key)) return;
    const addBtn = group.querySelector(".eng-add");
    if (addBtn) rippleFrom(addBtn);
    // 真正写入首页共享设置，这样引擎下拉和设置页的「自定义引擎」都能看到。
    const raw = loadSharedSettings();
    const list = cleanEngines(raw.customEngines);
    const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    list.push({
      id,
      name: engine.name.slice(0, 24),
      url: engine.url.replace(/\{q\}/g, "%s").slice(0, 400),
    });
    raw.customEngines = list;
    // engineOrder 现在就是「启用的引擎」：新加的自定义引擎要显式追加，
    // 否则设置页的拖拽板和首页下拉都不会出现它。
    // 从没写过设置时 engineOrder 是空的：这时要从默认三件套起步，
    // 否则归一化看到「非空但只有自定义项」，默认引擎会被吞掉。
    const order =
      Array.isArray(raw.engineOrder) && raw.engineOrder.length
        ? raw.engineOrder.filter((item) => typeof item === "string")
        : ["bing", "baidu", "google"];
    const customKey = `custom:${id}`;
    if (!order.includes(customKey)) order.push(customKey);
    raw.engineOrder = order;
    saveSharedSettings(raw);
    myEngines = list;
    group.classList.add("is-added");
    const add = group.querySelector(".eng-add");
    if (add) {
      const ok = document.createElement("span");
      ok.className = primary ? "eng-ok is-primary" : "eng-ok";
      ok.textContent = "✓";
      ok.setAttribute("role", "img");
      ok.setAttribute("aria-label", "Already in my engines");
      add.replaceWith(ok);
    }
    statusEl.textContent = `Added "${engine.name}" to my engines`;
  }

  // ── 请求 ────────────────────────────────────────────────────────────────
  async function ask(question, { again = false } = {}) {
    if (!question) return;
    if (!cfg.key) {
      openReply();
      reply.classList.remove("is-streaming");
      reply.classList.add("is-error");
      const zh = uiLang() === "zh";
      statusEl.textContent = zh ? "还差一步" : "One step left";
      textEl.classList.remove("is-waiting");
      textEl.textContent = zh
        ? "AI 帮搜需要一个 API Key。点下面的「设置」→「AI 帮搜」填上就能用，Key 只存在这台电脑上，不会上传。"
        : "AI search needs an API key. Open Settings → AI search and paste your key — it stays on this machine.";
      showSuggestPlaceholder(zh ? "填好 Key 后回来试一次" : "Add your key, then try again");
      renderSetupHint();
      return;
    }
    // 该端点还没授权时当场申请；拒绝就提示用户重新试一次。
    if (!(await ensureEndpointPermission(cfg.base))) {
      openReply();
      reply.classList.remove("is-streaming");
      reply.classList.add("is-error");
      const zhPerm = uiLang() === "zh";
      statusEl.textContent = zhPerm ? "需要授权" : "Permission needed";
      textEl.classList.remove("is-waiting");
      textEl.textContent = zhPerm
        ? `要访问 ${cfg.base}，扩展需要这个域名的访问权限。再试一次，在弹出提示里点「允许」即可。`
        : `The extension needs access to ${cfg.base}. Try again and choose "Allow" in the prompt.`;
      showSuggestPlaceholder(zhPerm ? "授权后重试" : "Allow, then retry");
      setBusy(false);
      return;
    }

    controller?.abort();
    const mySeq = ++askSeq;
    const myCtrl = new AbortController();
    controller = myCtrl;
    lastQuestion = question;
    setBusy(true);

    const avoid = again && lastSuggestions.length
      ? `\n不要再重复这些上次已经给过的搜索词：${lastSuggestions.map((item) => item.q).join("；")}。换一组角度不同、侧重点不同的，引擎可以换。`
      : "";

    openReply();
    if (setupEl) setupEl.hidden = true;
    reply.classList.remove("is-error", "is-streaming");
    reply.classList.add("is-streaming");
    statusEl.textContent = "Analyzing";
    await resolveModel();
    if (mySeq !== askSeq) return; // 已被更新的请求取代
    if (!cfg.model) {
      reply.classList.remove("is-streaming");
      reply.classList.add("is-error");
      statusEl.textContent = "Missing model";
      textEl.classList.remove("is-waiting");
      textEl.textContent = "Couldn't load the model list. Check Base URL and API Key in Settings.";
      showSuggestPlaceholder("Model list unavailable");
      setBusy(false);
      return;
    }
    modelEl.textContent = cfg.model;
    textEl.textContent = again ? "Reworking…" : "Understanding your request…";
    textEl.classList.remove("is-waiting");
    textEl.classList.add("is-waiting");

    if (again) await drainRows();
    if (mySeq !== askSeq) return;
    resetSuggestions();
    showSuggestPlaceholder(again ? "Reworking keywords…" : "Breaking down keywords…");
    metaEl.textContent = "";
    syncReplyHeight(false);

    // DeepSeek 原生接口 = OpenAI 兼容格式：POST {base}/chat/completions
    // `thinking` 是 DeepSeek 专属字段，只在它家发送，免得别的兼容服务拒收。
    const body = {
      model: cfg.model,
      temperature: again ? 1 : 0.7,
      max_tokens: 900,
      ...(isDeepSeekBase(cfg.base) ? { thinking: { type: "disabled" } } : {}),
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: question + avoid },
      ],
    };

    let usage = null;
    let answer = "";
    try {
      const res = await fetch(`${cfg.base}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${cfg.key}`,
        },
        body: JSON.stringify(body),
        signal: myCtrl.signal,
      });
      if (!res.ok || !res.body) {
        const raw = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status}${raw ? " · " + raw.slice(0, 180) : ""}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const handleEvent = (chunk) => {
        if (mySeq !== askSeq) return; // 旧请求的残包不再改 UI
        let data = null;
        for (const line of chunk.split("\n")) {
          if (line.startsWith("data:")) data = (data ?? "") + line.slice(5).trim();
        }
        if (!data || data === "[DONE]") return;
        let evt;
        try {
          evt = JSON.parse(data);
        } catch {
          return;
        }
        if (evt.error) throw new Error(evt.error.message || "Stream error");
        if (evt.model) modelEl.textContent = evt.model;
        const delta = evt.choices?.[0]?.delta || {};
        // 思考内容不进正文，只把状态改成 Thinking。
        if (delta.reasoning_content) statusEl.textContent = "Thinking";
        if (typeof delta.content === "string" && delta.content) {
          answer += delta.content;
          if (answer.includes("\n")) updateStreamingView(answer, false);
          statusEl.textContent = "Splitting keywords";
        }
        if (evt.usage) usage = evt.usage;
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, "\n");
        let cut;
        while ((cut = buffer.indexOf("\n\n")) >= 0) {
          handleEvent(buffer.slice(0, cut));
          buffer = buffer.slice(cut + 2);
        }
      }
      if (buffer.trim()) handleEvent(buffer);
      if (mySeq !== askSeq) return; // 收尾阶段也不能落在新请求上

      window.__aiLastAnswer = answer;
      const list = updateStreamingView(answer, true);
      reply.classList.remove("is-streaming");
      statusEl.textContent = list.length ? "Done" : "No keywords";
      if (!list.length) {
        if (!textEl.textContent.trim()) {
          textEl.classList.remove("is-waiting");
          textEl.textContent = "No usable keywords — try rephrasing.";
        }
        showSuggestPlaceholder("No usable keywords");
        syncReplyHeight();
      }
      if (usage) {
        const up = usage.prompt_tokens ?? usage.input_tokens ?? "?";
        const down = usage.completion_tokens ?? usage.output_tokens ?? "?";
        metaEl.textContent = `↑${up} ↓${down}`;
      }
      scrollCardIntoView();
    } catch (error) {
      // 旧请求被新请求打断：什么都别改，交给新请求。
      if (mySeq !== askSeq) return;
      if (error?.name === "AbortError" || myCtrl.signal.aborted) {
        reply.classList.remove("is-streaming");
        statusEl.textContent = "Stopped";
        if (!suggestEl.querySelector(".suggest-row")) showSuggestPlaceholder("Stopped");
        return;
      }
      reply.classList.remove("is-streaming");
      reply.classList.add("is-error");
      statusEl.textContent = "Failed";
      textEl.classList.remove("is-waiting");
      textEl.textContent = String(error?.message || error);
      showSuggestPlaceholder("Request failed — try again");
    } finally {
      if (mySeq === askSeq) setBusy(false);
    }
  }

  // ── 提交：只在「帮搜」模式下接管，其余交给首页自己 ──────────────────────
  document.addEventListener(
    "submit",
    (event) => {
      if (event.target !== form) return;
      let raw = input.value.trim();
      const prefixed = /^[?？]\s*/.test(raw);
      if (!aiMode && !prefixed) {
        hideReply(); // 普通搜索只收起卡片，结果保留
        return; // 普通搜索：首页的监听器照常执行
      }
      event.preventDefault();
      event.stopImmediatePropagation();

      if (sendBtn.classList.contains("is-busy")) {
        controller?.abort();
        return;
      }
      if (prefixed) {
        raw = raw.replace(/^[?？]\s*/, "");
        input.value = raw;
      }
      if (prefixed && !aiMode) setAiMode(true, { focus: false });
      if (!raw) {
        input.focus();
        return;
      }
      void ask(raw);
    },
    true,
  );

  input.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (sendBtn.classList.contains("is-busy")) controller?.abort();
    if (aiMode || !reply.hidden) {
      setAiMode(false, { focus: true });
      input.value = "";
    }
  });

  document.getElementById("ai-again").addEventListener("click", () => {
    if (lastQuestion) void ask(lastQuestion, { again: true });
  });
  document.getElementById("ai-copy").addEventListener("click", async () => {
    const text = lastSuggestions.map((item) => item.q).join("\n");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      statusEl.textContent = "Copied";
    } catch {
      statusEl.textContent = "Copy failed";
    }
  });
  document.getElementById("ai-close").addEventListener("click", () => {
    // 关闭 = 退出 AI 模式，但保留结果；下次点 AI 键直接恢复。
    setAiMode(false, { focus: true });
  });

  // 设置按钮直达「AI 帮搜」那一栏，不用再自己往下滚。
  document.getElementById("ai-settings").addEventListener("click", () => {
    try {
      chrome.tabs.create({ url: chrome.runtime.getURL("options.html#ai") });
    } catch {
      openSettings();
    }
  });
  stageEl?.addEventListener("transitionend", (event) => {
    if (event.target !== stageEl || event.propertyName !== "transform") return;
    if (!reply.hidden) syncReplyHeight(false);
  });
  // 切到收藏夹模式时收起 AI 模式，避免整块带着上移状态留在别处。
  document.getElementById("mode-toggle")?.addEventListener("click", () => {
    if (aiMode) setAiMode(false);
  });
  aiEngine.addEventListener("click", (event) => {
    // 首页的 document click 会在「点了 .engine-wrap 之外」时收起菜单；
    // 不拦住这次冒泡，菜单刚开就会被同一个点击关掉（闪退）。
    event.stopPropagation();
    if (!engineButton) return;
    engineButton.click();
    requestAnimationFrame(() => {
      if (!engineMenu || engineMenu.hidden) return;
      const r = aiEngine.getBoundingClientRect();
      engineMenu.style.left = `${r.left}px`;
      engineMenu.style.top = `${r.bottom + 8}px`;
      engineMenu.style.bottom = "auto";
    });
  });
  suggestEl.addEventListener("scroll", updateMoreHint, { passive: true });
  // 光标在理解句上滚时也交给结果列表：整块面板看哪里都能往下翻。
  reply.addEventListener(
    "wheel",
    (event) => {
      if (event.target.closest(".suggest, .reply-foot")) return;
      const max = suggestEl.scrollHeight - suggestEl.clientHeight;
      if (max <= 0) return;
      suggestEl.scrollTop += event.deltaY;
      event.preventDefault();
    },
    { passive: false },
  );
  window.addEventListener("resize", () => {
    syncEngineWidth();
    if (aiMode && engineMenu && !engineMenu.hidden) {
      const r = aiEngine.getBoundingClientRect();
      engineMenu.style.left = `${r.left}px`;
      engineMenu.style.top = `${r.bottom + 8}px`;
      engineMenu.style.bottom = "auto";
    }
    updateMoreHint();
    syncReplyHeight(false);
  });

  setAiMode(false, { focus: false });
})();
