// 长方形按钮：用线上同一个组件，只传 width/height 与题材。
import { initModeSwitch, type ModeSwitchMotif } from "../../extension/mode-switch";

type Handle = NonNullable<ReturnType<typeof initModeSwitch>>;

function mount(
  host: HTMLElement,
  width: number,
  height: number,
  motif: ModeSwitchMotif,
  dark: boolean,
  onChange?: (dark: boolean) => void,
): Handle {
  // 圆角跟线上同一套比例；流光按这个半径走，放大后不会切角
  const radius = Math.round(Math.min(width, height) * 0.31);
  host.innerHTML = `
    <button class="mode-switch-btn" type="button" role="switch"
            style="width:${width}px;height:${height}px;border-radius:${radius}px">
      <canvas class="mode-switch-canvas" aria-hidden="true"></canvas>
    </button>
    <span class="mode-switch-sr" aria-live="polite"></span>`;
  return initModeSwitch(host, {
    dark,
    enabled: true,
    motif,
    width,
    height,
    radius,
    onChange: onChange ?? (() => {}),
  });
}

// ---- 原版对照：跟随页面明暗 ----
const pageHandles: Handle[] = [];
const track = (h: Handle) => {
  pageHandles.push(h);
  return h;
};
const setPage = (dark: boolean) => {
  document.documentElement.classList.toggle("dark", dark);
  for (const h of pageHandles) h?.setDark(dark, true);
};

track(
  mount(document.getElementById("ref")!, 36, 36, "sun-moon", false, (dark) => {
    setPage(dark);
  }),
);
track(
  mount(document.getElementById("ref2")!, 36, 36, "sun-moon", false, (dark) => {
    setPage(dark);
  }),
);

// ---- 尺寸对比：每个尺寸里放一只日间河豚、一只夜间魔鬼鱼 ----
const SIZES: Array<[number, number, string]> = [
  [96, 52, "96×52"],
  [104, 56, "104×56"],
  [112, 60, "112×60"],
];

const host = document.getElementById("sizes")!;
for (const [w, h, label] of SIZES) {
  const cell = document.createElement("div");
  cell.className = "cell";
  cell.innerHTML = `<p class="name">${label}</p>
    <div class="pair">
      <div class="sample day"><div data-host="day" class="mode-switch"></div><span>白天</span></div>
      <div class="sample night"><div data-host="night" class="mode-switch"></div><span>夜里</span></div>
    </div>`;
  host.append(cell);
  for (const [key, dark] of [
    ["day", false],
    ["night", true],
  ] as const) {
    const sample = cell.querySelector(`.sample.${key}`) as HTMLElement;
    const label = sample.querySelector("span")!;
    mount(sample.querySelector(`[data-host="${key}"]`)!, w, h, "puffer-manta", dark, (next) => {
      sample.classList.toggle("night", next);
      label.textContent = next ? "夜里" : "白天";
    });
  }
}

// ---- 页面明暗按钮：只驱动原版对照那两只 ----
document.getElementById("page-theme")!.addEventListener("click", () => {
  setPage(!document.documentElement.classList.contains("dark"));
});
