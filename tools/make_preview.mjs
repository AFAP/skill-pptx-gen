#!/usr/bin/env node
/**
 * ppt-gen 预览生成工具：deck.json → 自包含 preview.html（双击即可打开）
 *
 * 生成的 HTML 内嵌：Konva + 预览核心 + pptxgenjs + **共享转换层**（core/dsl-to-pptx.mjs
 * 与 Node 端 build_pptx.mjs 是同一份实现，内联进页面——从根上消除"预览导出 ≠ CLI 导出"）。
 *
 * 预览页支持跳页、缩放、逐页改稿意见、文本回写与 PPTX 导出。
 *
 * 用法：node tools/make_preview.mjs deck.json [-o preview.html] [--no-edit] [--scale 0.75] [--embed-images]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserBundle } from './browser-bundle.mjs';
import { sceneResourceErrors } from '../core/presentation.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = resolve(__dirname, '..');

const { compileDeck } = await import('../core/compile-deck.mjs');
const { prefetchImages } = await import('../core/ppt-core.mjs');
const { validateDeck, formatReport } = await import('../core/dsl-validate.mjs');

function parseArgs(argv) {
  const args = { input: null, output: null, editable: true, scale: null, prefetch: true, strict: true };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--output') args.output = argv[++i];
    else if (a === '--no-edit') args.editable = false;
    else if (a === '--scale') args.scale = Number(argv[++i]);
    else if (a === '--embed-images') args.prefetch = true;
    else if (a === '--no-embed-images') args.prefetch = false;
    else if (a === '--allow-partial') args.strict = false;
    else if (a === '--base-dir') args.baseDir = argv[++i];
    else if (!a.startsWith('-') && !args.input) args.input = a;
  }
  return args;
}

const args = parseArgs(process.argv);

if (process.argv.includes('--help')) {
  console.log('用法: node tools/make_preview.mjs deck.json [-o preview.html] [--no-edit] [--scale 0.75] [--no-embed-images] [--allow-partial]');
  process.exit(0);
}
if (!args.input) {
  console.error('用法: node tools/make_preview.mjs deck.json [-o preview.html] [--no-edit] [--scale 0.75] [--no-embed-images] [--allow-partial]');
  process.exit(2);
}

const inputPath = resolve(args.input);
const outputPath = resolve(args.output || basename(inputPath).replace(/\.json$/i, '') + '.preview.html');

const deck = JSON.parse((await readFile(inputPath, 'utf-8')).replace(/^\uFEFF/, '')); // 容忍 Windows BOM
const validation = validateDeck(deck);
if (!validation.ok || validation.warnings.length) console.warn(formatReport(validation));
if (!validation.ok && args.strict) process.exit(1);
// 语义 layout → primitive DSL；主题令牌与连接线宏也在此统一展开。
const { deck: resolved, theme } = compileDeck(deck);
if (args.prefetch) await prefetchImages(resolved, { baseDir: args.baseDir ? resolve(args.baseDir) : dirname(inputPath), svgMode: 'browser' });
const resourceErrors = sceneResourceErrors(resolved);
if (args.strict && resourceErrors.length) throw new Error(resourceErrors.join('\n'));

// 内嵌 JS 时必须转义 </script>，否则源码注释/字符串中的 </script> 会提前闭合标签
const safeJs = s => s.replace(/<\/script/gi, '<\\/script');

const konvaSrc = safeJs(await readFile(resolve(SKILL_DIR, 'assets/konva.10.0.12.min.js'), 'utf-8'));
const pptxgenSrc = safeJs(await readFile(resolve(SKILL_DIR, 'assets/pptxgen.4.0.1.js'), 'utf-8'));
const jszipSrc = safeJs(await readFile(resolve(SKILL_DIR, 'node_modules/jszip/dist/jszip.min.js'), 'utf-8'));
const previewCoreSrc = safeJs(await readFile(resolve(SKILL_DIR, 'core/ppt-preview-core.js'), 'utf-8'));
const runtimeSrc = safeJs(await browserBundle(SKILL_DIR, [
  'core/source-edit.mjs', 'core/presentation.mjs', 'core/pptx-sanitize.mjs', 'core/preview-review.mjs',
]));

const deckJson = JSON.stringify(resolved).replace(/<\//g, '<\\/');
const deckRawJson = JSON.stringify(deck).replace(/<\//g, '<\\/');
const title = (deck.meta?.title || 'PPT 预览')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - 预览</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { background: #4d5553; font-family: "Microsoft YaHei", "PingFang SC", sans-serif; min-height: 100vh; }
  .toolbar {
    position: sticky; top: 0; z-index: 100;
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px;
    background: #222a28; color: #f1f4f2;
  }
  .toolbar .title {
    min-width: 0; flex: 1 1 150px; font-size: 14px; font-weight: 600;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .toolbar button, .toolbar select {
    min-height: 34px; padding: 5px 10px; border: 1px solid #54635e; border-radius: 6px;
    font: inherit; font-size: 13px; background: #36423e; color: #f1f4f2;
  }
  .toolbar button:not(:disabled), .toolbar select:not(:disabled) { cursor: pointer; }
  .toolbar button:hover:not(:disabled) { background: #465650; }
  .toolbar button.primary { background: #b8decd; color: #152b22; border-color: #b8decd; }
  .toolbar button.primary:hover:not(:disabled) { background: #d2efe2; }
  .toolbar button:disabled, .toolbar select:disabled { opacity: 0.55; }
  .toolbar select { width: 220px; max-width: 100%; text-overflow: ellipsis; }
  .toolbar .zoom { display: flex; gap: 4px; }
  .preview-hint { padding: 10px 16px 0; text-align: center; font-size: 13px; color: #e4ece8; }
  #app { overflow-x: auto; padding: 0 0 32px; }
  .slide-review {
    width: min(880px, calc(100% - 32px)); margin: 0 auto 24px;
    background: #f5f7f6; color: #233930; border-radius: 7px; font-size: 13px;
  }
  .slide-review summary { padding: 10px 12px; cursor: pointer; }
  .slide-review .page-label {
    display: inline-block; max-width: calc(100% - 95px); overflow: hidden;
    white-space: nowrap; text-overflow: ellipsis; vertical-align: bottom;
  }
  .review-action { float: right; color: #2b604d; }
  .slide-review textarea, #review-dialog textarea {
    display: block; padding: 8px 10px; border: 1px solid #9aaea6; border-radius: 5px;
    font: inherit; color: #233930; background: #fff; resize: vertical; line-height: 1.5;
  }
  .slide-review textarea { width: calc(100% - 24px); margin: 0 12px 12px; }
  .slide-review[open] { display: flow-root; }
  #review-dialog {
    width: min(560px, calc(100% - 32px)); margin: auto; padding: 20px; border: none;
    border-radius: 10px; background: #f5f7f6; color: #233930;
  }
  #review-dialog::backdrop { background: #152b2288; }
  #review-dialog form { display: grid; gap: 10px; }
  #review-dialog label { font-weight: 600; }
  #review-dialog p { font-size: 13px; color: #435b50; }
  #review-dialog button { justify-self: end; padding: 6px 12px; font: inherit; cursor: pointer; }
  @media (max-width: 760px) {
    .toolbar .title { flex-basis: 100%; }
    .toolbar select { width: 175px; }
  }
</style>
</head>
<body>
<header class="toolbar">
  <span class="title">${title}</span>
  <select id="page-picker" aria-label="跳到页面" disabled hidden><option value="">跳到页面</option></select>
  <div class="zoom" role="group" aria-label="预览缩放">
    <button onclick="zoomOut()" aria-label="缩小">−</button>
    <button onclick="zoomIn()" aria-label="放大">＋</button>
    <button onclick="zoomFit()">适应宽度</button>
  </div>
  <button id="copy-review" disabled>复制改稿清单</button>
  <button id="btn-deck" onclick="exportDeck()" style="display:none">导出 deck.json</button>
  <button class="primary" onclick="exportPptx()" disabled>导出 PPTX</button>
</header>
<p class="preview-hint">${args.editable ? '双击可编辑的文字即可修改。' : ''}每页下方可写改稿意见。</p>
<main id="app" aria-label="幻灯片预览"></main>
<dialog id="review-dialog" aria-labelledby="review-copy-label">
  <form method="dialog">
    <label id="review-copy-label" for="review-copy-text">改稿清单</label>
    <textarea id="review-copy-text" rows="8" readonly></textarea>
    <p>复制这段文字，发回对话继续修改。</p>
    <button>关闭</button>
  </form>
</dialog>
<script>${konvaSrc}</script>
<script>${pptxgenSrc}</script>
<script>${jszipSrc}</script>
<script>${previewCoreSrc}</script>
<script>${runtimeSrc}</script>
<script>
const { resolveTheme, chartModel, imagePlacement } = __pptModules['core/dsl-to-pptx.mjs'];
const { pointsToSvgPath } = __pptModules['core/connectors.mjs'];
// 预览核心（独立 <script>）通过全局词法作用域读取这些名字：
// 图表选项归一化与数字格式化只有一份实现（core/chart-options.mjs），预览不另写一份。
const { formatNumber, normalizeChartOptions, chartLayout } = __pptModules['core/chart-options.mjs'];
const { editDeckText } = __pptModules['core/source-edit.mjs'];
const { presentationFromScene } = __pptModules['core/presentation.mjs'];
const { sanitizePptxData } = __pptModules['core/pptx-sanitize.mjs'];
const { createPreviewReview } = __pptModules['core/preview-review.mjs'];
let DECK = ${deckJson};
let DECK_RAW = ${deckRawJson};
let THEME = resolveTheme(DECK.theme);
let stages = [];
let currentScale = ${args.scale || 'null'};
let editCount = 0;
let previewDiagnostics = [];
const review = createPreviewReview({
  toolbar: document.querySelector('.toolbar'),
  picker: document.getElementById('page-picker'),
  copyButton: document.getElementById('copy-review'),
  dialog: document.getElementById('review-dialog'),
  copyText: document.getElementById('review-copy-text'),
});

// 双击文本编辑 → 同时回写解析稿（PPTX 导出用）与原始稿（deck.json 导出用）
async function onTextEdit(node, newText) {
  const result = editDeckText(DECK_RAW, node._elop?.sourcePath, newText, DECK);
  const previous = { source: DECK_RAW, deck: DECK, theme: THEME };
  DECK_RAW = result.source; DECK = result.deck; THEME = result.theme;
  try { await render(); }
  catch (error) {
    DECK_RAW = previous.source; DECK = previous.deck; THEME = previous.theme;
    await render();
    throw error;
  }
  editCount++;
  const btn = document.getElementById('btn-deck');
  btn.style.display = '';
  btn.textContent = '导出 deck.json（已改 ' + editCount + ' 处）';
}

function exportDeck() {
  const blob = new Blob([JSON.stringify(DECK_RAW, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (DECK.meta?.title || 'deck') + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

function fitScale() {
  const w = document.getElementById('app').clientWidth;
  return Math.max(0.1, Math.min(1, (w - 32) / PptPreview.PPT_WIDTH));
}
async function render() {
  const scroll = window.scrollY;
  for (const old of stages) old.stage.destroy();
  previewDiagnostics = [];
  stages = await PptPreview.renderDeck(DECK, document.getElementById('app'), {
    scale: currentScale || fitScale(),
    editable: ${args.editable},
    fontFamily: THEME.fontFamily || undefined,
    theme: THEME,
    palette: THEME.palette,
    strict: ${args.strict},
    onDiagnostic: diagnostic => previewDiagnostics.push(diagnostic),
    onTextEdit,
  });
  review.mount(DECK.slides, stages);
  window.scrollTo(0, scroll);
}
function zoomIn() { currentScale = Math.min(2, (currentScale || fitScale()) + 0.1); PptPreview.applyZoom(stages, currentScale); }
function zoomOut() { currentScale = Math.max(0.2, (currentScale || fitScale()) - 0.1); PptPreview.applyZoom(stages, currentScale); }
function zoomFit() { currentScale = fitScale(); PptPreview.applyZoom(stages, currentScale); }

// 浏览器端导出：与 Node 端 tools/build_pptx.mjs 共用 core/dsl-to-pptx.mjs 同一份实现
async function exportPptx() {
  const btn = document.querySelector('.toolbar button.primary');
  btn.disabled = true; btn.textContent = '导出中...';
  try {
    const { pptx } = presentationFromScene(PptxGenJS, DECK, THEME);
    const raw = await pptx.write({ outputType: 'arraybuffer' });
    const sanitized = await sanitizePptxData(JSZip, raw, { outputType: 'blob', deck: DECK });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(sanitized.data);
    a.download = (DECK.meta?.title || 'presentation') + '.pptx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) {
    alert('导出失败: ' + e.message);
  } finally {
    btn.disabled = false; btn.textContent = '导出 PPTX';
  }
}

window.addEventListener('resize', () => { if (currentScale === null && stages.length) { zoomFit(); } });
window.PPT_PREVIEW_READY = render().then(() => {
  document.querySelector('.toolbar button.primary').disabled = false;
}).catch(error => {
  const notice = document.createElement('pre');
  notice.textContent = '预览失败，导出已停用：' + error.message;
  document.getElementById('app').prepend(notice);
  console.error(error);
  throw error;
});
</script>
</body>
</html>`;

await writeFile(outputPath, html, 'utf-8');
console.log(`✅ 已生成预览 ${outputPath}（双击即可在浏览器打开）`);
