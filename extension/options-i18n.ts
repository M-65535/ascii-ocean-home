/**
 * 设置页的中英切换。
 *
 * 不改 HTML：第一次翻译时把原始中文记在 WeakMap 里，切回中文就还原。
 * 动态生成的节点（引擎磁贴、提示语、状态栏…）也会在下次翻译时被收录。
 */
export type OptionsLang = "zh" | "en";

const EN: Record<string, string> = {
  // 页头 / 左侧
  "ASCII Ocean Home · 设置": "ASCII Ocean Home · Settings",
  "新标签页设置 · 改动会自动保存": "New tab settings · changes save automatically",
  "外观": "Appearance",
  "首页": "Home",
  "性能": "Performance",
  "背景鱼群": "Ocean life",
  "备份": "Backup",
  "隐私政策": "Privacy policy",
  "GitHub 仓库": "GitHub repo",
  "点一下侧边的鲨鱼试试看": "Click the shark at the side",
  // 页脚的来源署名（ascii-sharks · MIT · drewdi）中英通用，不进词典
  "设置分区": "Settings sections",
  "关于": "About",

  // 外观
  "决定页面的整体观感：明暗、配色、字体，以及切换时的动效。":
    "Controls the overall look: light or dark, palette, fonts, and transitions.",
  "主题与配色": "Theme & palette",
  "主题": "Theme",
  "跟随系统": "System",
  "浅色": "Light",
  "暗色": "Dark",
  "设为「跟随系统」时，首页右下角按钮可以临时切换明暗，但主题设置仍保持自动； 设为浅色/暗色后，按钮由这里固定。":
    "With System, the bottom-right button on the new tab switches light/dark temporarily while this setting stays on auto. With Light or Dark, that button is fixed here.",
  "色系": "Palette",
  "快捷入口图标配色": "Quick link icon colour",
  "保留品牌原色": "Keep brand colours",
  "统一跟随主题色": "Match the accent colour",
  "单色图标一直跟随主题色；这一项决定彩色图标（GitHub、小红书这类）是否也向主题色靠。":
    "Monochrome icons always follow the accent colour; this controls whether colour icons (GitHub, Xiaohongshu and others) are pulled towards it too.",
  "蓝": "Blue",
  "青": "Teal",
  "紫": "Violet",
  "琥珀": "Amber",
  "绿": "Green",
  "玫": "Rose",
  "字体与语言": "Fonts & language",
  "英文字体": "Latin font",
  "默认（本机优先）": "Default (local first)",
  "系统字体": "System fonts",
  "中文字体": "Chinese font",
  "默认": "Default",
  "微软雅黑": "Microsoft YaHei",
  "宋体": "SimSun",
  "主页语言": "Home language",
  "中文": "Chinese",
  "自动（跟随浏览器）": "Auto (follow browser)",
  "设置页语言": "Settings language",
  "英文字体决定大标题和界面文字的搭配；中文字体只使用本机已安装的字体， 默认依次尝试 HarmonyOS、Noto、微软雅黑。主页语言只作用于新标签页、首次提示和 AI placeholder。":
    "The Latin font sets headings and UI text. The Chinese font only uses fonts installed on this machine, trying HarmonyOS, Noto, then Microsoft YaHei. Home language only affects the new tab, the first-run tip, and the AI placeholder.",
  "动效": "Motion",
  "切换动画": "Switch animation",
  "悬停磁贴可预览 · 点选后保存生效": "Hover a tile to preview · click to apply",
  "小字刷新特效": "Small-text intro effect",
  "刷新后 eyebrow 与 kbd 的出场效果 · 悬停预览":
    "Entrance effect for the eyebrow and kbd lines after refresh · hover to preview",
  "画布": "Canvas",
  "格子边线": "Grid lines",
  "边缘光效": "Edge glow",
  "玻璃": "Glass",
  "UI 透明度": "UI opacity",
  "边缘扭曲": "Edge distortion",
  "搜索框、角落按钮与发送键共用此值：设为 0 时，填色、颗粒与中部模糊一并消失，背景完全透出，边缘仍保留液态玻璃的折射与光边。边缘扭曲控制折射的强度，设为 0 即为平整的磨砂表面。":
    "Shared by the search field, corner buttons, and send key. At 0, the fill, grain, and center blur disappear and the background shows through, while the glass edge keeps its refraction and rim. Edge distortion controls refraction strength; 0 gives a flat frosted surface.",
  "高级 · 精确数值": "Advanced · Exact values",
  "精确数值": "Exact values",
  "滑轨会跳到最接近的档位，实际保存的仍是输入的数值。":
    "The control snaps to the nearest preset; the number you type is what gets saved.",

  // 首页
  "新标签页上的搜索、搜索历史、AI 与天气。": "Search, history, AI, and weather on the new tab.",
  "搜索引擎": "Search engines",
  "把磁贴拖进「当前使用」启用，拖出来关闭；栏内拖动排序；点「当前使用」里的磁贴设为当前搜索引擎。预设和自定义引擎都可以随时开关。":
    "Drag tiles into In use to enable them, and out to disable them. Drag within the row to reorder. Click a tile in In use to make it the current engine. Presets and custom engines can both be toggled anytime.",
  "当前使用": "In use",
  "拖动排序 · 点选启用 · 拖出关闭": "Drag to reorder · click to select · drag out to disable",
  "预设": "Presets",
  "拖到上面启用": "Drag up to enable",
  "自定义": "Custom",
  "添加": "Add",
  "AI 找网址": "AI find URL",
  "网址中的": "In search URLs,",
  "将替换为搜索词。至少保留一个启用的引擎；自定义引擎可编辑、可删除。":
    "is replaced with your query. Keep at least one engine enabled; custom engines can be edited or deleted.",
  "名称，如 知乎": "Name, e.g. Zhihu",
  "不知道网址？输入引擎名，让 AI 找": "Don't know the URL? Type a site name and let AI find it",
  "搜索历史": "Search history",
  "搜索记录": "Recent searches",
  "清空搜索历史": "Clear history",
  "历史只保存在本机浏览器里；清空立即生效，不影响其他设置。":
    "History stays in this browser only; clearing takes effect immediately and leaves other settings alone.",
  "高级 · AI 接口 / 天气 / 历史与提示语": "Advanced · AI, weather, history & hints",
  "接口、天气、历史条数与提示语，都是设置一次就不常改的项。":
    "API, weather, history count, and hints are set once and rarely changed.",
  "AI 帮搜": "AI search",
  "搜索框前的 AI 帮搜接口，使用 OpenAI 兼容格式（":
    "The AI search endpoint in the composer uses the OpenAI-compatible format (",
  "）。 key 只保存在扩展自己的 localStorage（":
    "). The key is stored only in the extension's own localStorage (",
  "）， 不写进源码、不进入导出包；换 key 后重新打开新标签页即可。":
    "). It is never bundled or exported; reopen the new tab after changing the key.",
  "Base URL 填": "Set Base URL to",
  "Base URL 填服务商的根地址即可，具体写法见下方教程。Model 可以点右侧 ▼ 自动拉取，也可以直接填写；留空时用第一个可用模型。":
    "Use the provider's base URL; the guide below shows the exact form. Click ▼ next to Model to fetch the list, or type a model name; leave it empty to use the first available model.",
  "选择或填写模型": "Choose or type a model",
  "获取模型列表": "Fetch model list",
  "显示 AI 帮搜": "Show AI search",
  "测试连接": "Test connection",
  "清除 Key": "Clear key",
  "清除全部本地数据": "Delete all local data",
  "再点一次确认清除": "Click again to confirm",
  "连同设置、搜索历史、天气缓存、首次引导状态和 AI Key 一起删除，无法恢复；只清本扩展自己的存储，不碰其他网站。":
    "Also removes settings, search history, weather cache, the first-run flag and the AI key. Can't be undone; only this extension's storage is touched.",
  "关闭后搜索框里不再出现「AI search」，以问号开头的查询也按普通搜索走。":
    "Hides the AI search chip; queries starting with ? are treated as normal searches.",
  "天气": "Weather",
  "显示天气卡片": "Show weather card",
  "关闭后首页右上角不再显示天气，也不会请求天气服务（IP 定位 / 地理编码 / 预报）。":
    "Hides the weather card and stops all weather requests (IP lookup, geocoding, forecast).",
  "天气语言": "Weather language",
  "天气城市": "Weather city",
  "显示明暗切换按钮": "Show theme toggle",
  "关闭后首页右下角的圆钮隐藏；明暗仍按上面的主题设置与系统设置走。":
    "Hides the round toggle at the bottom right; the theme still follows the setting and your system.",
  "留空则使用当前城市（基于 IP 定位）": "Leave empty to use your current city (IP-based)",
  "支持中文或英文城市名（如 大连 / Dalian）；若无法解析该名称，将自动回退至当前城市。":
    "Chinese or English city names both work (e.g. 大连 / Dalian). If it can't be resolved, the current city is used.",
  "显示条数": "Show",
  "搜索页提示语": "Search page hints",
  "随机播放": "Shuffle",
  "内置提示语不可删除，仅可取消勾选；自定义提示语可随时删除。 勾选多条时将在其中随机选取一句；仅勾选一条时则固定使用该句。":
    "Built-in hints can't be deleted, only unchecked; custom hints can be removed. With several checked, one is picked at random; with one checked, it stays fixed.",
  "收藏夹提示语": "Favorites hints",
  "用于收藏夹模式上方的大字。内置提示语仅可取消勾选，自定义提示语可删除； 勾选多条时随机选取一句，全部取消时回退为 “Where to?”。":
    "Large text above the favorites grid. Built-ins can only be unchecked; custom hints can be deleted. With several checked, one is picked at random; if all are unchecked it falls back to “Where to?”.",
  "输入自定义提示语": "Type a custom hint",

  // 性能
  "决定 ASCII 网格的精细度和背景渲染频率：格子越小越清晰，帧率越高越流畅，也越吃性能。":
    "Sets ASCII grid detail and background frame rate: smaller cells look sharper, higher frame rates look smoother, and both cost more performance.",
  "性能预设": "Presets",
  "均衡": "Balanced",
  "精细": "Detailed",
  "性能 = 格子 12 / 30fps；均衡 = 10 / 30fps；精细 = 8 / 30fps。大屏建议性能或均衡。":
    "Performance = 12 px cells / 30 fps; Balanced = 10 / 30; Detailed = 8 / 30. Larger screens should use Performance or Balanced.",
  "高级 · 格子大小 / 帧率": "Advanced · Cell size / frame rate",
  "格子宽度": "Cell width",
  "渲染": "Rendering",
  "动画帧率": "Frame rate",
  "仅影响背景海洋的渲染频率，模拟本身始终以 60Hz 运行：30 更省电，60 更流畅。格子越小越精细，也越吃性能。":
    "Only affects the ocean's drawing rate; the simulation still runs at 60 Hz. 30 saves power, 60 is smoother. Smaller cells are sharper but cost more.",

  // 背景鱼群
  "背景里的鲨鱼数量、速度与渲染负担。": "How many sharks swim in the background, how fast, and what they cost.",
  "鲨鱼": "Sharks",
  "速度倍率": "Speed",
  "边缘透明度": "Edge fade",
  "交叠避让": "Overlap avoidance",
  "关闭": "Off",
  "只避身体（推荐）": "Body only (recommended)",
  "身体 + 鳍（更松）": "Body + fins (looser)",
  "屏幕体量": "Screen population",
  "基准大小": "Base size",
  "离场概率": "Leave chance",
  "同物种上限": "Same-species cap",
  "边缘透明度：靠近页面四边的鲨鱼逐渐淡出，中心区域保持不透明。":
    "Edge fade: sharks fade out near the page edges and stay opaque toward the center.",
  "高级 · 精确数值 / 物种权重": "Advanced · Exact values / species weights",
  "上文部分参数已归纳为具名档位；此处可直接输入精确数值。滑轨会跳到最接近的档位，实际保存的仍是输入的数值。":
    "Some values above are grouped into named presets; type exact numbers here. The control snaps to the nearest preset, but the typed value is saved.",
  "物种与阶段": "Species & stages",
  "权重为相对值，设为 0 表示不出现；每组权重之和须大于 0。物种一行的小图为该物种成年体姿态，仅作识别参考；悬停缩略图可看其直线游动。鱿鱼与水母暂不上场，因此不在列表中显示。":
    "Weights are relative; 0 hides an entry, and each group must sum above 0. Thumbnails show the adult pose for reference; hover to see it swim straight. Squid and jellyfish don't appear yet, so they're not listed.",

  // 数据与备份
  "数据与备份": "Data & backup",
  "导出/导入只包含外观、首页与背景鱼群设置，不包含 AI API Key；导入会覆盖当前设置。 恢复默认只重置本页设置，不会清除搜索历史。":
    "Export/import covers appearance, home, and ocean settings only, not the AI API key. Importing overwrites current settings. Reset only resets this page and keeps search history.",
  "恢复默认": "Reset",
  "导出设置": "Export",
  "导入设置": "Import",
  "打开新标签页预览": "Preview new tab",
  "使用引导": "Open guide",

  // 动态生成的文案
  "编辑": "Edit",
  "删除": "Delete",
  "关闭使用": "Disable",
  "确定": "Apply",
  "取消": "Cancel",
  "还没有自定义引擎": "No custom engines yet",
  "已自动保存": "Saved",
  "已恢复默认值": "Defaults restored",
  "已更新": "Updated",
  "已导出（不含 AI API Key）": "Exported (without the AI key)",
  "已导入": "Imported",
  "已清空搜索历史": "Search history cleared",
  "暂无记录": "No history",
  "至少保留一个启用的引擎": "Keep at least one engine enabled",
  "内建": "Built-in",
  "内置": "Built-in",

  // 阶段 / 物种
  "幼体": "Juvenile",
  "亚成体": "Subadult",
  "成体": "Adult",
  "老年": "Old",
  "巨型": "Mega",
  "噬人鲨": "Great white",
  "双髻鲨": "Hammerhead",
  "鼬鲨": "Tiger shark",
  "豹纹鲨": "Zebra shark",
  "尖吻鲭鲨": "Mako",
  "狐形长尾鲨": "Thresher",
  "铰口鲨": "Nurse shark",
  "鲸鲨": "Whale shark",
  "蝠鲼": "Manta ray",
  "魟鱼": "Ray",
  "锯鲨": "Sawshark",
  "鱿鱼": "Squid",
  "水母": "Jellyfish",

  // 动效标签
  "随机": "Random",
  "随机切换动画": "Random switch animation",
  "随机小字特效": "Random text effect",
  "缩放模糊": "Scale blur",
  "3D 翻转": "3D flip",
  "交叉淡化": "Crossfade",
  "共享元素": "Shared element",
  "斜刷": "Slash",
  "逐字": "Split",
  "逐字淡入": "Fade per char",
  "模糊聚焦": "Blur focus",
  "解码": "Decrypt",
  "打字机": "Typewriter",
  "光泽": "Shine",
  "滑动": "Slide",
  "故障": "Glitch",
  // 新增文案 / 档位名
  "细节": "Details",
  "自定义颜色": "Custom color",
  "颜色代码": "Color code",
  "连接 DeepSeek 教程": "DeepSeek setup guide",
  "高级 · 提示语": "Advanced · Hints",
  "首页的大字提示语。搜索页与收藏夹页互相独立。":
    "Large hint text on the home page. Search and favorites are configured separately.",
  "鲨鱼游动的整体快慢；不影响模拟本身的更新频率。":
    "Overall swim speed; doesn't change how often the simulation updates.",
  "画面能容纳的总体量预算。不同物种、不同生命阶段的鲨鱼占用的体量不同，所以实际条数会跟着变化。":
    "The overall volume budget for the scene. Species and life stages occupy different amounts, so the actual number of sharks varies.",
  "鲨鱼靠近时是否主动错开：只避身体更自然，身体 + 鳍会留出更大间距。":
    "Whether sharks steer around each other. Body only looks more natural; body + fins leaves a wider gap.",
  "边缘透明度：靠近页面四边的鲨鱼逐渐淡出，中心区域保持不透明；基准大小决定单条鲨鱼的体量，离场概率控制游出画面的频率，同物种上限限制同一物种同时在场的条数。":
    "Edge fade dims sharks near the page edges. Base size sets how large one shark is, leave chance controls how often they swim off, and the same-species cap limits how many of one species can be on screen.",
  "高级 · 细节 / 精确数值 / 物种权重": "Advanced · Details / exact values / weights",
  "全透": "Clear",
  "极淡": "Faint",
  "薄雾": "Mist",
  "磨砂": "Frosted",
  "厚重": "Heavy",
  "实色": "Solid",
  "全不透": "Opaque",
  "轻微": "Slight",
  "标准": "Standard",
  "明显": "Noticeable",
  "强烈": "Strong",
  "极强": "Extreme",
  "很慢": "Very slow",
  "慢": "Slow",
  "快": "Fast",
  "很快": "Very fast",
  "极快": "Extreme",
  "全隐": "Invisible",
  "轻隐": "Light",
  "半显": "Half",
  "偏实": "Mostly solid",
  "不淡出": "None",
  "很小": "Tiny",
  "小": "Small",
  "大": "Large",
  "很大": "Very large",
  "巨大": "Huge",
  "从不": "Never",
  "较少": "Rare",
  "较多": "Often",
  "频繁": "Frequent",
  // 开发者选项
  "开发者": "Developer",
  "开发者选项": "Developer options",
  "调试用选项，普通使用不需要动。种子全部由你自己填，没有预设。":
    "Debug-only options; normal use doesn't need them. Seeds are entirely yours—no presets.",
  "显示 seed 框": "Show seed box",
  "打开后首页右下角出现 seed 输入框，回车按该种子重新开海；关闭则完全隐藏。":
    "Shows the seed field at the bottom-right of the new tab; press Enter to reseed with it. Off hides it completely.",
  "固定种子": "Fixed seed",
  "留空 = 每次随机": "Leave empty for a random seed",
  "填了之后，每次打开新标签页都用这颗种子；URL 上显式的 ":
    "When set, every new tab uses this seed. An explicit ",
  " 仍然优先。": " in the URL still wins.",
  "已保存的种子": "Saved seeds",
  "填一个种子，点添加保存": "Type a seed and click Add to save it",
  "点种子会写入「固定种子」；× 只删除保存项，不会改动当前种子。":
    "Click a seed to copy it into Fixed seed; × only removes the saved entry.",
  "还没有保存的种子": "No saved seeds yet",
};

const ATTRS = ["placeholder", "aria-label", "title", "alt"] as const;

/**
 * 按「空白折叠 + 收尾裁掉」再索引一遍。HTML 里同一个句子常被 <code> 切成
 * 几个文本节点，换行和缩进也会进到 key 里；直接按原样查会漏。
 */
const EN_NORMALIZED = new Map<string, string>();
for (const [key, value] of Object.entries(EN)) {
  const normalized = key.replace(/\s+/g, " ").trim();
  if (!EN_NORMALIZED.has(normalized)) EN_NORMALIZED.set(normalized, value);
}

const textOriginals = new WeakMap<Text, string>();
const attrOriginals = new WeakMap<Element, Map<string, string>>();

function translateText(node: Text, lang: OptionsLang) {
  const current = node.nodeValue ?? "";
  let original = textOriginals.get(node);
  if (original === undefined) {
    original = current;
    textOriginals.set(node, original);
  }
  if (lang === "zh") {
    if (current !== original) node.nodeValue = original;
    return;
  }
  const match = original.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const lead = match?.[1] ?? "";
  const core = match?.[2] ?? original;
  const tail = match?.[3] ?? "";
  const normalized = core.replace(/\s+/g, " ").trim();
  const hit = EN[core] ?? EN[normalized] ?? EN_NORMALIZED.get(normalized);
  const next = hit ? `${lead}${hit}${tail}` : original;
  if (current !== next) node.nodeValue = next;
}

function translateAttrs(el: Element, lang: OptionsLang) {
  let originals = attrOriginals.get(el);
  for (const name of ATTRS) {
    const current = el.getAttribute(name);
    if (current === null) continue;
    if (!originals) {
      originals = new Map();
      attrOriginals.set(el, originals);
    }
    if (!originals.has(name)) originals.set(name, current);
    const original = originals.get(name) ?? current;
    const normalized = original.replace(/\s+/g, " ").trim();
    const next =
      lang === "en"
        ? EN[original] ?? EN_NORMALIZED.get(normalized) ?? original
        : original;
    if (current !== next) el.setAttribute(name, next);
  }
}

/** 翻译整棵子树；重复调用是安全的，切回中文会还原。 */
export function translateOptionsPage(root: ParentNode, lang: OptionsLang) {
  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest("style, script")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  let current: Node | null;
  while ((current = walker.nextNode())) nodes.push(current as Text);
  for (const node of nodes) translateText(node, lang);

  const el = root as Element;
  if (el.querySelectorAll) {
    for (const item of el.querySelectorAll("[placeholder],[aria-label],[title],[alt]")) {
      translateAttrs(item, lang);
    }
  }
}

/** 单个元素（状态栏、动态卡片）的翻译，避免整页重走。 */
export function translateOptionsElement(el: Element, lang: OptionsLang) {
  translateOptionsPage(el, lang);
  translateAttrs(el, lang);
}
