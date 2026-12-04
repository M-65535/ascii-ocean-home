import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";

// 只用于本地靶场：把 lab/ 下的演示页单独打包到 dist-lab/，不进扩展包。
export default defineConfig({
  root: fileURLToPath(new URL("./lab/mode-switch", import.meta.url)),
  build: {
    outDir: fileURLToPath(new URL("./dist-lab", import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        lab: fileURLToPath(new URL("./lab/mode-switch/index.html", import.meta.url)),
        tune: fileURLToPath(new URL("./lab/mode-switch/tune.html", import.meta.url)),
        refs: fileURLToPath(new URL("./lab/mode-switch/refs.html", import.meta.url)),
        pixel: fileURLToPath(new URL("./lab/mode-switch/pixel.html", import.meta.url)),
        b: fileURLToPath(new URL("./lab/mode-switch/b.html", import.meta.url)),
        fish: fileURLToPath(new URL("./lab/mode-switch/fish.html", import.meta.url)),
        rect: fileURLToPath(new URL("./lab/mode-switch/rect.html", import.meta.url)),
        shapes: fileURLToPath(new URL("./lab/mode-switch/shapes.html", import.meta.url)),
        manta: fileURLToPath(new URL("./lab/mode-switch/manta-render.html", import.meta.url)),
        showcase: fileURLToPath(new URL("./lab/mode-switch/showcase.html", import.meta.url)),
        names: fileURLToPath(new URL("./lab/mode-switch/names.html", import.meta.url)),
        tiles: fileURLToPath(new URL("./lab/mode-switch/tiles.html", import.meta.url)),
      },
    },
  },
  server: { fs: { allow: [fileURLToPath(new URL(".", import.meta.url))] } },
});
