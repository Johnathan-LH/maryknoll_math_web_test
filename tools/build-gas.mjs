import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'backend', 'dist');

function readRuntimeEndpoints() {
  const cfgPath = path.join(ROOT, 'assets', 'config.js');
  const code = fs.readFileSync(cfgPath, 'utf8');
  const sandbox = {
    window: {},
    location: { hostname: 'example.github.io', search: '' },
    URLSearchParams
  };
  sandbox.globalThis = sandbox.window;
  vm.runInNewContext(code, sandbox);
  const cfg = sandbox.window.CLT_CONFIG || {};
  return {
    studentEndpoint: cfg.studentEndpoint || '',
    studentSiteBase: cfg.studentSiteBase || ''
  };
}

function inlineHtml(srcRelPath, gasOverrides = {}) {
  const fullPath = path.join(ROOT, srcRelPath);
  const baseDir = path.dirname(fullPath);
  let html = fs.readFileSync(fullPath, 'utf8');

  // Remove elements marked data-demo-only="true"
  html = html.replace(/<div[^>]*data-demo-only="true"[^>]*>[\s\S]*?<\/div>\s*/gi, '');
  html = html.replace(/<button[^>]*data-demo-only="true"[^>]*>[\s\S]*?<\/button>\s*/gi, '');
  html = html.replace(/<a[^>]*data-demo-only="true"[^>]*>[\s\S]*?<\/a>\s*/gi, '');
  html = html.replace(/<script[^>]*data-demo-only="true"[^>]*><\/script>\s*/gi, '');

  // Inline local <link rel="stylesheet" href="...">
  html = html.replace(/<link\s+rel="stylesheet"\s+href="([^"]+)"\s*\/?>/gi, (m, href) => {
    const cssPath = path.resolve(baseDir, href);
    const css = fs.readFileSync(cssPath, 'utf8');
    return `<style>\n${css}\n</style>`;
  });

  // Inline local <script src="..."></script>
  html = html.replace(/<script\s+src="([^"]+)"\s*><\/script>/gi, (m, src) => {
    const jsPath = path.resolve(baseDir, src);
    let js = fs.readFileSync(jsPath, 'utf8');
    if (src.endsWith('config.js')) {
      const cfg = {
        mode: 'gas',
        studentEndpoint: gasOverrides.studentEndpoint || '',
        studentSiteBase: gasOverrides.studentSiteBase || ''
      };
      js = `window.CLT_CONFIG = ${JSON.stringify(cfg)};\n`;
    }
    // Avoid accidental closing </script> inside inlined JS
    js = js.replace(/<\/script>/gi, '<\\/script>');
    return `<script>\n${js}\n</script>`;
  });

  return html;
}

function syncRegistryJs() {
  const jsonPath = path.join(ROOT, 'activities', 'registry.json');
  const jsPath = path.join(ROOT, 'activities', 'registry.js');
  const raw = fs.readFileSync(jsonPath, 'utf8');
  const data = JSON.parse(raw);
  const out = `/* Classroom Live Tracker V0.1 — Activity Registry (auto-generated from activities/registry.json by tools/build-gas.mjs) */\n` +
    `var CLT_ACTIVITIES = ${JSON.stringify(data, null, 2)};\n\n` +
    `if (typeof window !== 'undefined') {\n  window.CLT_ACTIVITIES = CLT_ACTIVITIES;\n}\n` +
    `if (typeof module !== 'undefined' && module.exports) {\n  module.exports = CLT_ACTIVITIES;\n}\n`;
  fs.writeFileSync(jsPath, out, 'utf8');
}

function build() {
  syncRegistryJs();
  const studentDir = path.join(DIST, 'student-app');
  const teacherDir = path.join(DIST, 'teacher-app');
  fs.mkdirSync(studentDir, { recursive: true });
  fs.mkdirSync(teacherDir, { recursive: true });

  const endpoints = readRuntimeEndpoints();

  // Student app files
  fs.copyFileSync(path.join(ROOT, 'backend/shared/common.js'), path.join(studentDir, 'Common.gs'));
  fs.copyFileSync(path.join(ROOT, 'backend/shared/student-core.js'), path.join(studentDir, 'StudentCore.gs'));
  fs.copyFileSync(path.join(ROOT, 'backend/gas/shared/SheetsStore.gs.js'), path.join(studentDir, 'SheetsStore.gs'));
  fs.copyFileSync(path.join(ROOT, 'backend/gas/student/Code.gs.js'), path.join(studentDir, 'Code.gs'));
  fs.copyFileSync(path.join(ROOT, 'backend/gas/student/appsscript.json'), path.join(studentDir, 'appsscript.json'));

  fs.writeFileSync(path.join(studentDir, 'MathDemo.html'), inlineHtml('activities/math-demo.html'), 'utf8');
  fs.writeFileSync(path.join(studentDir, 'SecondDemo.html'), inlineHtml('activities/second-demo.html'), 'utf8');

  // Teacher app files
  fs.copyFileSync(path.join(ROOT, 'backend/shared/common.js'), path.join(teacherDir, 'Common.gs'));
  fs.copyFileSync(path.join(ROOT, 'backend/shared/teacher-core.js'), path.join(teacherDir, 'TeacherCore.gs'));
  fs.copyFileSync(path.join(ROOT, 'backend/gas/shared/SheetsStore.gs.js'), path.join(teacherDir, 'SheetsStore.gs'));
  fs.copyFileSync(path.join(ROOT, 'backend/gas/teacher/Code.gs.js'), path.join(teacherDir, 'Code.gs'));
  fs.copyFileSync(path.join(ROOT, 'backend/gas/teacher/appsscript.json'), path.join(teacherDir, 'appsscript.json'));

  fs.writeFileSync(path.join(teacherDir, 'Dashboard.html'), inlineHtml('teacher/index.html', endpoints), 'utf8');

  console.log('Built GAS bundles into backend/dist/student-app and backend/dist/teacher-app');
}

build();
