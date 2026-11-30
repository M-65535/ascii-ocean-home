/**
 * 页面参数。
 *
 * 扩展页里 `public/theme.js` 会在模块执行之前，把「设置 + 当前视口」算好的
 * 一份参数挂到 `window.__asciiSharksParams`（`?cols=/?fps=/?species=…`）。
 * 渲染器、引擎、世界都读这里，而不是直接读地址栏——否则主题切换或首次加载
 * 只要把参数写回 URL，地址栏就会露出一长串内部参数。
 *
 * 独立的 demo / 靶场页面没有这层注入，回落到地址栏，行为不变。
 */
export function pageParams(): URLSearchParams {
  const injected = (globalThis as { __asciiSharksParams?: string })
    .__asciiSharksParams;
  return new URLSearchParams(injected ?? location.search);
}
