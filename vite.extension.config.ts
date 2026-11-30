import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const extensionRoot = fileURLToPath(new URL("./extension", import.meta.url));
const outDir = fileURLToPath(new URL("./dist-extension", import.meta.url));

export default defineConfig({
  root: extensionRoot,
  base: "./",
  publicDir: "public",
  build: {
    outDir,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        newtab: fileURLToPath(new URL("./extension/newtab.html", import.meta.url)),
        options: fileURLToPath(new URL("./extension/options.html", import.meta.url)),
      },
    },
  },
});
