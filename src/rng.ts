/**
 * 全局可播种的伪随机数发生器（mulberry32）。
 *
 * 整个模拟的随机性都必须从这里取，不能再用 Math.random()——否则「同一个种子
 * 重现同一片海」就只在开局生效，游起来还是各走各的。
 *
 * 代价是确定性：同样的种子 + 同样的视口 + 同样的设置 = 逐帧完全一致的画面。
 */
let state = 0;

/** 换种子。0 也可以，会被当成合法状态。 */
export function setSeed(seed: number) {
  state = seed >>> 0;
}

/** [0, 1) —— 代替 Math.random()。 */
export function random(): number {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 新的随机种子（刷新用）。这里用 Math.random 只是为了播种，不参与模拟。 */
export function randomSeed(): number {
  return (Math.random() * 0x100000000) >>> 0;
}

/**
 * 把一串用户输入折成 32 位种子。
 * 纯数字直接当种子（可读、可预期）；其余字符走 FNV-1a 散列，
 * 所以 「42」「shark」「鲨鱼」都能用。
 */
export function seedFromText(text: string): number | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isSafeInteger(n)) return n >>> 0;
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i++) {
    h ^= trimmed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 读 URL 上的 ?seed=，没有就摇一个新的。 */
export function seedFromUrl(): number {
  const raw = new URLSearchParams(location.search).get("seed");
  if (raw === null) return randomSeed();
  return seedFromText(raw) ?? randomSeed();
}

// 未播种时也要能跑
setSeed(randomSeed());
