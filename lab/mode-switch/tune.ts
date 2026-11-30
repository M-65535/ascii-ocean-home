// 调参靶场：用线上真实组件，滑块只改视觉参数（默认值 = 当前线上效果）。
import { initModeSwitch, type ModeSwitchTuning } from "../../extension/mode-switch";

function mount(host: HTMLElement) {
  host.innerHTML = `
    <button class="mode-switch-btn" type="button" role="switch" aria-label="浅色模式" aria-checked="true">
      <canvas class="mode-switch-canvas" width="72" height="72" aria-hidden="true"></canvas>
    </button>
    <span class="mode-switch-sr" aria-live="polite"></span>`;
  return initModeSwitch(host, { dark: false, enabled: true, onChange: () => {} });
}

const a = mount(document.getElementById("ms")!);
const b = mount(document.getElementById("ms2")!);

const DEFAULTS: Required<ModeSwitchTuning> = {
  iconScale: 1, dotScale: 1, spin: 1, glow: 1, edgeLen: 1, edgeAlpha: 1, edgeBlur: 1,
};

const current = { ...DEFAULTS };
const inputs = [...document.querySelectorAll<HTMLInputElement>(".controls input")];
const out = document.getElementById("out")!;

function sync(readout = true) {
  for (const el of inputs) {
    const key = el.id as keyof ModeSwitchTuning;
    current[key] = Number(el.value);
    const o = el.parentElement?.querySelector("output");
    if (o) o.textContent = Number(el.value).toFixed(2);
  }
  a?.setTuning(current);
  b?.setTuning(current);
  if (readout) {
    const diff: Record<string, number> = {};
    for (const key of Object.keys(current) as Array<keyof ModeSwitchTuning>) {
      if (Math.abs(current[key]! - DEFAULTS[key]) > 0.001) diff[key] = Number(current[key]!.toFixed(2));
    }
    out.textContent = JSON.stringify(diff, null, 2);
  }
}

for (const el of inputs) el.addEventListener("input", () => sync());

document.getElementById("reset")?.addEventListener("click", () => {
  for (const el of inputs) el.value = String(DEFAULTS[el.id as keyof ModeSwitchTuning]);
  sync();
});

document.getElementById("copy")?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(out.textContent || "{}");
    out.textContent = (out.textContent || "{}") + "\n\n（已复制）";
  } catch {
    out.textContent = (out.textContent || "{}") + "\n\n（复制失败，手动选上吧）";
  }
});

document.getElementById("theme")?.addEventListener("click", () => {
  const dark = document.documentElement.classList.toggle("dark");
  a?.setDark(dark, true);
  b?.setDark(dark, true);
});

sync();
