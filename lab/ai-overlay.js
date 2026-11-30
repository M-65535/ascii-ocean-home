// ── AI 帮搜：挂在真实首页上的附加层 ──────────────────────────────────────
// 这个文件不进扩展，只被 tools/build-ai-home-lab.mjs 内联进 ai-composer-lab.html。
// 页面本体、样式、海洋引擎全部来自 extension/newtab.html，这里只加：
//   1) composer 底部的「帮搜」键；2) 搜索框下方的分析面板；3) 接口配置。
// 用户确认：这是本地靶场，key 直接明文写在页面里，不要外发或打进扩展包。
(() => {
  const DEFAULTS = {
    base: "https://api.deepseek.com",
    model: "",
    key: "",
  };
  const CFG_KEY = "ascii-sharks:ai-lab";
  const MY_KEY = "ascii-sharks:ai-lab:engines";
  const SETTINGS_KEY = "ascii-sharks:settings";

  /** 旧版默认是 Anthropic 兼容地址（/anthropic）；0.4.74 起走原生 OpenAI 格式。 */
  function normalizeCfg(raw) {
    const next = { ...DEFAULTS, ...(raw || {}) };
    next.base = String(next.base || DEFAULTS.base).trim().replace(/\/+$/, "");
    if (/\/anthropic$/i.test(next.base)) next.base = next.base.replace(/\/anthropic$/i, "");
    return next;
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
      const raw = JSON.parse(localStorage.getItem("ascii-sharks:settings") || "{}");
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

  /** 旧版 ＋ 只写 ai-lab:engines；首次升级时并进真实自定义引擎。 */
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
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "ai-chip";
  chip.id = "ai-chip";
  chip.setAttribute("aria-pressed", "false");
  chip.innerHTML =
    '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">' +
    '<path d="M12 3.5Q13 11 20.5 12Q13 13 12 20.5Q11 13 3.5 12Q11 11 12 3.5Z" fill="currentColor"/></svg>AI search';
  foot.insertBefore(chip, foot.querySelector(".foot-right"));

  // AI 模式里只露一个 v 的引擎选择键；默认占着位置但透明，避免切换时布局跳。
  const aiEngine = document.createElement("button");
  aiEngine.type = "button";
  aiEngine.className = "ai-engine";
  aiEngine.id = "ai-engine";
  aiEngine.setAttribute("aria-label", "Choose search engine");
  aiEngine.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  chip.after(aiEngine);

  wrap.insertAdjacentHTML(
    "beforeend",
    `<section class="ai-reply" id="ai-reply" hidden aria-live="polite">
      <div class="reply-head">
        <span class="dot" aria-hidden="true"></span>
        <span id="ai-status">Analyzing</span>
        <span class="model" id="ai-model"></span>
      </div>
      <p class="reply-text" id="ai-text"></p>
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

  // 靶场专用的接口配置面板：正式版在 options 页，这里留一份可直接改 key / 模型的副本。
  document.body.insertAdjacentHTML(
    "beforeend",
    `<dialog class="ai-config" id="ai-config">
      <h2>AI interface</h2>
      <p class="ai-config-note">Native DeepSeek API · OpenAI-compatible · POST /chat/completions</p>
      <label>Base URL<input id="ai-cfg-base" spellcheck="false" /></label>
      <label>Model
        <span class="ai-config-model">
          <input id="ai-cfg-model" spellcheck="false" autocomplete="off" placeholder="选择或填写模型" />
          <button id="ai-cfg-model-toggle" type="button" aria-expanded="false" aria-label="获取模型列表">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </span>
      </label>
      <ul class="ai-config-menu" id="ai-cfg-model-menu" hidden></ul>
      <label>API Key<input id="ai-cfg-key" type="password" spellcheck="false" /></label>
      <div class="ai-config-foot">
        <span id="ai-cfg-state"></span>
        <button id="ai-cfg-close" type="button">Close</button>
        <button id="ai-cfg-save" type="button">Save</button>
      </div>
    </dialog>`,
  );

  document.body.insertAdjacentHTML(
    "beforeend",
    `<details class="ai-halo-lab" id="ai-halo-lab" open>
      <summary>光晕形式</summary>
      <div class="ai-halo-btns">
        <button type="button" data-halo="thin" aria-pressed="false">细</button>
        <button type="button" data-halo="breathe" aria-pressed="false">呼吸</button>
        <button type="button" data-halo="comet" aria-pressed="false">彗星</button>
        <button type="button" data-halo="chromatic" aria-pressed="false">色散</button>
        <button type="button" data-halo="ring" aria-pressed="false">厚</button>
        <button type="button" data-halo="none" aria-pressed="true">无</button>
      </div>
      <p>点样式会自动进入 AI 模式</p>
    </details>`,
  );
  wrap.dataset.halo = "none";
  const haloPanel = document.getElementById("ai-halo-lab");
  haloPanel?.querySelectorAll("button[data-halo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      wrap.dataset.halo = btn.dataset.halo;
      haloPanel.querySelectorAll("button[data-halo]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      if (!form.classList.contains("is-ai")) document.getElementById("ai-chip")?.click();
    });
  });

  const cfgDialog = document.getElementById("ai-config");
  const cfgBase = document.getElementById("ai-cfg-base");
  const cfgModel = document.getElementById("ai-cfg-model");
  const cfgKey = document.getElementById("ai-cfg-key");
  const cfgState = document.getElementById("ai-cfg-state");
  const cfgModelToggle = document.getElementById("ai-cfg-model-toggle");
  const cfgModelMenu = document.getElementById("ai-cfg-model-menu");

  function closeCfgModels() {
    if (cfgModelMenu) cfgModelMenu.hidden = true;
    cfgModelToggle?.setAttribute("aria-expanded", "false");
  }

  function cfgModelNotice(text) {
    if (!cfgModelMenu) return;
    const item = document.createElement("li");
    item.className = "is-muted";
    item.textContent = text;
    cfgModelMenu.replaceChildren(item);
    cfgModelMenu.hidden = false;
    cfgModelToggle?.setAttribute("aria-expanded", "true");
  }

  // 每次点 Model 输入框 / ▾ 都重新请求 GET /models，模型名不写死。
  let modelFetchSeq = 0;
  async function fetchCfgModels() {
    if (!cfgModelMenu) return;
    const key = cfgKey?.value.trim() ?? "";
    if (!key) {
      cfgModelNotice("API Key required");
      return;
    }
    const seq = ++modelFetchSeq;
    cfgModelNotice("Loading models…");
    try {
      const base = normalizeCfg({ base: cfgBase?.value ?? "" }).base;
      const res = await fetch(new URL("/models", base).toString(), {
        headers: { authorization: `Bearer ${key}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const ids = (data?.data ?? []).map((item) => item?.id).filter(Boolean);
      if (seq !== modelFetchSeq) return;
      if (!ids.length) {
        cfgModelNotice("No models returned");
        return;
      }
      cfgModelMenu.replaceChildren();
      for (const id of ids) {
        const item = document.createElement("li");
        item.textContent = id;
        item.addEventListener("click", () => {
          if (cfgModel) cfgModel.value = id;
          closeCfgModels();
        });
        cfgModelMenu.append(item);
      }
      cfgModelMenu.hidden = false;
      cfgModelToggle?.setAttribute("aria-expanded", "true");
      if (cfgModel && !cfgModel.value) cfgModel.value = ids[0];
    } catch {
      if (seq !== modelFetchSeq) return;
      cfgModelNotice("Couldn't fetch models — type a model name");
    }
  }
  cfgModelToggle?.addEventListener("click", () => void fetchCfgModels());
  cfgModel?.addEventListener("click", () => void fetchCfgModels());
  cfgDialog?.addEventListener("close", closeCfgModels);

  function openCfgDialog() {
    if (!cfgDialog) return;
    if (cfgBase) cfgBase.value = cfg.base;
    if (cfgModel) cfgModel.value = cfg.model;
    if (cfgKey) cfgKey.value = cfg.key;
    if (cfgState) cfgState.textContent = "";
    closeCfgModels();
    if (typeof cfgDialog.showModal === "function") cfgDialog.showModal();
    else cfgDialog.setAttribute("open", "");
  }

  document.getElementById("ai-cfg-close")?.addEventListener("click", () => cfgDialog?.close());
  document.getElementById("ai-cfg-save")?.addEventListener("click", () => {
    const next = normalizeCfg({
      base: cfgBase?.value ?? "",
      model: cfgModel?.value ?? "",
      key: cfgKey?.value ?? "",
    });
    Object.assign(cfg, next);
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify({ base: cfg.base, model: cfg.model, key: cfg.key }));
    } catch {
      // localStorage 不可用就只在本次会话生效。
    }
    if (cfgBase) cfgBase.value = cfg.base;
    modelPromise = null;
    void resolveModel().then(() => {
      if (cfgModel) cfgModel.value = cfg.model;
      if (!reply.hidden) modelEl.textContent = cfg.model;
    });
    if (cfgState) cfgState.textContent = "Saved";
  });

  const reply = document.getElementById("ai-reply");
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
          const res = await fetch(new URL("/models", cfg.base).toString(), {
            headers: { authorization: `Bearer ${cfg.key}` },
          });
          if (!res.ok) return;
          const data = await res.json();
          const ids = (data?.data ?? []).map((item) => item?.id).filter(Boolean);
          if (!ids.length) return;
          // 配置里的模型若仍在列表里就保留，否则用 /models 返回的第一个——不写死模型名。
          const wanted = String(cfg.model || "").split("[")[0];
          cfg.model = ids.includes(wanted) ? wanted : ids[0];
          if (!reply.hidden) modelEl.textContent = cfg.model;
        } catch {
          // 拉不到就继续用配置里的名字。
        }
      })();
    }
    return modelPromise;
  }
  void resolveModel();

  // 引擎选择器收窄动画需要以真实宽度为起点，否则前 1/3 不动、最后才突然塌。
  const engineWrap = form.querySelector(".engine-wrap");
  function syncEngineWidth() {
    if (!engineWrap || aiMode) return;
    engineWrap.style.setProperty("--engine-w", `${engineWrap.offsetWidth}px`);
  }
  syncEngineWidth();
  if (engineButton) new ResizeObserver(syncEngineWidth).observe(engineButton);

  // 正式版的接口配置在 options 页；靶场用自带的对话框，不跳 404。
  const openSettings = () => openCfgDialog();

  // ── AI 模式：大字的黑 → 焕彩扫入 ──────────────────────────────────────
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

  // ── AI 模式：小字解码（与正式版 ai.js 一致） ─────────────────────────
  const SMALL_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+=<>";
  const smallTextTargets = [
    document.getElementById("eyebrow"),
    document.querySelector(".kbd"),
  ].filter(Boolean);
  const smallTextOrig = new WeakMap();
  let smallTextToken = 0;
  let smallWaveAt = 0;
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
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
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
        setTimeout(tick, 45);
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

  // ── AI 后缀「with AI」：沿用设置里选的小字出场特效（与正式版一致） ────
  const suffixEl = document.querySelector(".eyebrow-ai");
  const SUFFIX_TEXT = " with AI";
  const SMALL_FX = ["slash", "split", "fade", "blur", "decrypt", "type", "shine", "slide", "glitch"];
  const SUFFIX_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*";
  let suffixToken = 0;
  let suffixEffect = "slash";

  function cancelSuffixAnims() {
    for (const anim of suffixEl.getAnimations()) {
      if (typeof CSSTransition !== "undefined" && anim instanceof CSSTransition) continue;
      anim.cancel();
    }
  }

  function readTextFx() {
    try {
      const raw = localStorage.getItem("ascii-sharks:settings");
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
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    suffixEl.style.opacity = "1";

    const done = (delay) => {
      setTimeout(() => {
        if (token !== suffixToken) return;
        cancelSuffixAnims();
        suffixEl.textContent = SUFFIX_TEXT;
        suffixEl.style.cssText = "";
      }, delay);
    };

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
        if (i > 0) setTimeout(tick, 22);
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
        if (frame < total) setTimeout(tick, 35);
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
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      suffixEl.style.opacity = "1";
      return;
    }

    const finish = (delay) => {
      setTimeout(() => {
        if (token !== suffixToken) return;
        cancelSuffixAnims();
        suffixEl.textContent = SUFFIX_TEXT;
        suffixEl.style.cssText = "";
        startSuffixWave();
      }, delay);
    };

    setTimeout(() => {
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
          if (frame < total) setTimeout(tick, 35);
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
          if (i < SUFFIX_TEXT.length) setTimeout(tick, 24);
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
  function setAiMode(on, { focus = true } = {}) {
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
    input.placeholder = on
      ? "Describe what you're looking for — AI will turn it into search terms"
      : "Search Bing or enter a URL";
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
  function addEngine(engine, group, primary) {
    if (myEngines.length >= ENGINE_LIMIT) {
      statusEl.textContent = `My engines is full (${ENGINE_LIMIT})`;
      return;
    }
    const key = siteKey(engine.host);
    if (myEngines.some((mine) => siteKey(hostOf(mine.url.replace(/%s/g, "q"))) === key)) return;
    // 真正写入首页共享设置，这样引擎下拉和设置页的「自定义引擎」都能看到。
    const raw = loadSharedSettings();
    const list = cleanEngines(raw.customEngines);
    list.push({
      id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      name: engine.name.slice(0, 24),
      url: engine.url.replace(/\{q\}/g, "%s").slice(0, 400),
    });
    raw.customEngines = list;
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
      statusEl.textContent = "Missing config";
      textEl.classList.remove("is-waiting");
      textEl.textContent = "Open Settings and add an API key first.";
      showSuggestPlaceholder("Set up the API in Settings first.");
      return;
    }
    controller?.abort();
    controller = new AbortController();
    lastQuestion = question;
    setBusy(true);

    const avoid = again && lastSuggestions.length
      ? `\n不要再重复这些上次已经给过的搜索词：${lastSuggestions.map((item) => item.q).join("；")}。换一组角度不同、侧重点不同的，引擎可以换。`
      : "";

    openReply();
    reply.classList.remove("is-error", "is-streaming");
    reply.classList.add("is-streaming");
    statusEl.textContent = "Analyzing";
    await resolveModel();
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
    resetSuggestions();
    showSuggestPlaceholder(again ? "Reworking keywords…" : "Breaking down keywords…");
    metaEl.textContent = "";
    syncReplyHeight(false);

    // DeepSeek 原生接口 = OpenAI 兼容格式：POST {base}/chat/completions
    const body = {
      model: cfg.model,
      temperature: again ? 1 : 0.7,
      max_tokens: 900,
      thinking: { type: "disabled" },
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
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const raw = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status}${raw ? " · " + raw.slice(0, 180) : ""}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const handleEvent = (chunk) => {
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
      if (error?.name === "AbortError" || controller?.signal.aborted) {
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
      setBusy(false);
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

  // 靶场里没有扩展的 options 页：齿轮和结果里的 Settings 都打开自带对话框。
  document
    .getElementById("open-settings")
    ?.addEventListener(
      "click",
      (event) => {
        if (globalThis.chrome?.runtime) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        openCfgDialog();
      },
      true,
    );

  document.getElementById("ai-settings").addEventListener("click", openSettings);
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
