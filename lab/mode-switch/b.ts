// 方案 B 对照：同一个组件、同一套配方，只有「夜」的题材不同。
import { initModeSwitch, type ModeSwitchMotif } from "../../extension/mode-switch";

function mount(id: string, motif: ModeSwitchMotif) {
  const host = document.getElementById(id);
  if (!host) return null;
  host.innerHTML = `
    <button class="mode-switch-btn" type="button" role="switch" aria-label="浅色模式" aria-checked="true">
      <canvas class="mode-switch-canvas" width="72" height="72" aria-hidden="true"></canvas>
    </button>
    <span class="mode-switch-sr" aria-live="polite"></span>`;
  return initModeSwitch(host, {
    dark: document.documentElement.classList.contains("dark"),
    enabled: true,
    motif,
    onChange: (dark) => {
      document.documentElement.classList.toggle("dark", dark);
      for (const h of handles) h?.setDark(dark, true);
    },
  });
}

const handles: Array<ReturnType<typeof initModeSwitch>> = [];
const a = mount("a", "sun-moon");
const a2 = mount("a2", "sun-moon");
const b = mount("b", "sun-star");
const b2 = mount("b2", "sun-star");
handles.push(a, a2, b, b2);

document.getElementById("page-theme")?.addEventListener("click", () => {
  const dark = document.documentElement.classList.toggle("dark");
  for (const h of [a, a2, b, b2]) h?.setDark(dark, true);
});
