import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const ALLOWED_KATEX_FONTS = new Set([
  "KaTeX_Main-Regular",
  "KaTeX_Math-Italic",
  "KaTeX_Size1-Regular",
  "KaTeX_Size2-Regular",
]);

function trimKatexCss(): Plugin {
  return {
    name: "trim-katex-css",
    enforce: "pre",
    transform(code, id) {
      if (!id.replace(/\\/g, "/").endsWith("katex/dist/katex.min.css")) {
        return null;
      }
      return code.replace(/@font-face\s*\{[^}]*\}/g, (block) => {
        const familyMatch = block.match(/font-family:\s*([^;]+);/);
        const srcMatch = block.match(/url\((fonts\/([^.)]+)\.[^)]+)\)/);
        const fontFileBase = srcMatch ? srcMatch[2] : "";
        if (!familyMatch || !ALLOWED_KATEX_FONTS.has(fontFileBase)) {
          return "";
        }
        // Keep only the .woff2 source entry to avoid inlining .woff / .ttf duplicates
        return block.replace(/src:\s*[^;]+;/, `src:url(fonts/${fontFileBase}.woff2) format("woff2");`);
      });
    },
  };
}

const SDK_SCRIPTS = [
  '  <script src="../assets/config.js"></script>',
  '  <script src="../backend/shared/common.js" data-demo-only="true"></script>',
  '  <script src="../backend/shared/memory-store.js" data-demo-only="true"></script>',
  '  <script src="../backend/shared/student-core.js" data-demo-only="true"></script>',
  '  <script src="../backend/shared/teacher-core.js" data-demo-only="true"></script>',
  '  <script src="../demo/mock-backend.js" data-demo-only="true"></script>',
  '  <script src="../sdk/classroom-tracker.js"></script>',
].join("\n");

function injectClassroomSdkScripts(): Plugin {
  return {
    name: "inject-classroom-sdk-scripts",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const idx = html.indexOf("<script type=\"module\"");
        if (idx !== -1) {
          return html.slice(0, idx) + SDK_SCRIPTS + "\n  " + html.slice(idx);
        }
        return html.replace("</body>", `${SDK_SCRIPTS}\n</body>`);
      },
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [trimKatexCss(), react(), tailwindcss(), viteSingleFile(), injectClassroomSdkScripts()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    outDir: path.resolve(__dirname, "../../activities"),
    emptyOutDir: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      input: path.resolve(__dirname, "circle-eq.html"),
    },
  },
});
