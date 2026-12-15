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
import { createHash } from 'node:crypto';
import { previewShell } from './preview-shell.mjs';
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
  'core/preview-editor.mjs',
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
${previewShell(title, args.editable)}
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
const { presentationFromScene } = __pptModules['core/presentation.mjs'];
const { sanitizePptxData } = __pptModules['core/pptx-sanitize.mjs'];
const { createPreviewEditor } = __pptModules['core/preview-editor.mjs'];
let DECK = ${deckJson};
let DECK_RAW = ${deckRawJson};
let THEME = resolveTheme(DECK.theme);
let stages = [];
let previewDiagnostics = [];
const editor = createPreviewEditor({
  source: DECK_RAW, deck: DECK, theme: THEME, warnings: ${safeJs(JSON.stringify(validation.warnings))},
}, {
  scale: ${args.scale || 'null'}, editable: ${args.editable}, strict: ${args.strict},
  fingerprint: '${createHash('sha256').update(deckRawJson).digest('hex')}',
  publish(state, rendered, diagnostics) {
    DECK = state.deck; DECK_RAW = state.source; THEME = state.theme;
    stages = rendered; previewDiagnostics = diagnostics;
  },
});
const onTextEdit = editor.editText;
window.PPT_PREVIEW_READY = editor.start().catch(error => {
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
