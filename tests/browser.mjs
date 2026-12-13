/** Optional real Chromium acceptance test; no browser automation npm dependency. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dumpDOM } from '../tools/browser.mjs';
import { pixel } from './fixture-deck.mjs';
const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'ppt-browser-test-'));
const run = (tool, args) => exec(process.execPath, [join(root, 'tools', tool), ...args], { windowsHide: true, timeout: 60000 });
try {
  const source = { meta: { title: '试阅稿' }, style: 'clean-minimal', slides: [{ elements: [
    { elType: 'repeat', id: 'r', items: [{ label: 'Before', value: 100 }], template: [
      { elType: 'text', id: 'label', text: '{{label}}', x: 100, y: 100, width: 400, height: 40 },
      { elType: 'text', id: 'derived', text: 'Derived {{label}}', x: 100, y: 150, width: 400, height: 40 },
      { elType: 'text', id: 'value', text: '{{value}}', x: 100, y: 200, width: 400, height: 40 },
      { elType: 'shape-rect', id: 'bar', x: 100, y: 250, width: '{{value}}', height: 40, fill: '$accent' },
      { elType: 'image', id: 'asset', x: 100, y: 520, width: '{{value}}', height: 50, path: 'asset.png', cornerRadius: 10 },
    ] },
    { elType: 'chart', id: 'line', chartType: 'line', x: 600, y: 100, width: 500, height: 240, labels: ['A', 'B'], data: [{ name: 'S', values: [-10, 20] }], showValue: true },
    { elType: 'image', id: 'image', x: 100, y: 400, width: 200, height: 100, data: pixel, sizing: 'contain', rounding: true, flipH: true },
  ] }, { layout: 'section', title: '复盘事项' }] };
  const input = join(temp, 'source.json'), preview = join(temp, 'output', 'preview.html');
  await mkdir(join(temp, 'output'));
  await writeFile(join(temp, 'asset.png'), Buffer.from(pixel.split(',')[1], 'base64'));
  await writeFile(input, JSON.stringify(source));
  await run('make_preview.mjs', [input, '-o', preview]);
  const layout = join(temp, 'comparison', 'web.json');
  await run('check_preview.mjs', [preview, '--layout', layout]);
  const { pages } = JSON.parse(await readFile(layout, 'utf8'));
  assert.equal(pages.length, 2);
  assert.deepEqual(pages[0][0], { name: 'r-0-label', text: 'Before', lines: 1 });
  let html = await readFile(preview, 'utf8');
  html = html.replace('</body>', `<script>
  (async () => {
    const result = {};
    try {
      await window.PPT_PREVIEW_READY;
      const node = id => ({ _elop: DECK.slides[0].elements.find(e => e.id === id) });
      const picker = document.getElementById('page-picker');
      const copy = document.getElementById('copy-review');
      const reviewFields = () => Array.from(document.querySelectorAll('.slide-review textarea'));
      result.pageLabels = Array.from(picker.options).slice(1).map(option => option.textContent);
      result.emptyReview = copy.disabled;
      picker.value = '1';
      picker.dispatchEvent(new Event('change'));
      const pageTop = stages[1].holder.getBoundingClientRect().top;
      result.jumped = window.scrollY > 0 && pageTop >= 0 && pageTop < window.innerHeight;
      const notes = ['把本页指标整理成趋势图。', '加上下季度负责人。'];
      reviewFields().forEach((field, index) => {
        field.closest('details').open = true;
        field.value = notes[index];
        field.dispatchEvent(new Event('input'));
      });
      await onTextEdit(node('r-0-label'), 'After');
      await onTextEdit(node('r-0-value'), '200');
      result.notesAfterEdit = reviewFields().map(field => field.value);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => { throw new Error('clipboard denied'); } },
      });
      copy.click();
      await new Promise(resolve => setTimeout(resolve, 0));
      const copyText = document.getElementById('review-copy-text');
      result.manualCopy = {
        open: document.getElementById('review-dialog').open,
        selected: copyText.selectionEnd - copyText.selectionStart === copyText.value.length,
        text: copyText.value,
      };
      document.getElementById('review-dialog').close();
      result.texts = DECK.slides[0].elements.filter(e => e.elType === 'text').map(e => String(e.text));
      result.value = DECK_RAW.slides[0].elements[0].items[0].value;
      result.width = DECK.slides[0].elements.find(e => e.id === 'r-0-bar').width;
      result.stages = stages.length;
      result.image = DECK.slides[0].elements.find(e => e.id === 'image').data;
      const asset = DECK.slides[0].elements.find(e => e.id === 'r-0-asset');
      result.asset = { width: asset.width, data: asset._data, path: asset.path };
      const [cover, contain] = stages[0].layer.find('Image');
      result.media = [cover.cropY(), cover.cropHeight(), cover.cornerRadius(), contain.x(), contain.width(), contain.height()];
      result.ellipse = typeof contain.getParent().clipFunc() === 'function';
      const built = presentationFromScene(PptxGenJS, DECK, THEME);
      const bytes = await built.pptx.write({ outputType: 'arraybuffer' });
      const clean = await sanitizePptxData(JSZip, bytes, { outputType: 'uint8array', deck: DECK });
      const zip = await JSZip.loadAsync(clean.data);
      result.slideXml = await zip.file('ppt/slides/slide1.xml').async('string');
      result.chartXml = await zip.file('ppt/charts/chart1.xml').async('string');
      result.report = built.report.summary;
    } catch (error) { result.error = error.stack; }
    const pre = document.createElement('pre'); pre.id = '__RESULT__'; pre.textContent = encodeURIComponent(JSON.stringify(result)); document.body.appendChild(pre);
  })();
  </script></body>`);
  await writeFile(preview, html);
  const dom = await dumpDOM(pathToFileURL(preview).href, { budget: 20000 });
  const match = dom.stdout.match(/<pre id="__RESULT__">([^<]*)<\/pre>/);
  assert.ok(match, '浏览器未完成验收: ' + dom.stderr.slice(-500));
  const result = JSON.parse(decodeURIComponent(match[1]));
  assert.equal(result.error, undefined);
  assert.deepEqual(result.pageLabels, ['第 1 页 · Before', '第 2 页 · 复盘事项']);
  assert.equal(result.emptyReview, true);
  assert.equal(result.jumped, true);
  assert.deepEqual(result.notesAfterEdit, ['把本页指标整理成趋势图。', '加上下季度负责人。']);
  assert.deepEqual(result.manualCopy, {
    open: true,
    selected: true,
    text: '《试阅稿》改稿清单\n\n第 1 页 · After\n把本页指标整理成趋势图。\n\n第 2 页 · 复盘事项\n加上下季度负责人。',
  });
  assert.deepEqual(result.texts, ['After', 'Derived After', '200']);
  assert.equal(result.value, 200); assert.equal(result.width, 200); assert.equal(result.stages, 2);
  assert.equal(result.image, pixel);
  assert.deepEqual(result.asset, { width: 200, data: pixel, path: 'asset.png' });
  assert.deepEqual(result.media, [0.375, 0.25, 10, 250, 100, 100]);
  assert.ok(result.ellipse);
  assert.match(result.slideXml, /<a:srcRect l="0" r="0" t="37500" b="37500"/);
  assert.match(result.slideXml, /prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 20000"/);
  assert.match(result.slideXml, /prst="ellipse"/);
  assert.ok(result.slideXml.includes('r-0-asset'));
  assert.ok(result.slideXml.includes('Derived After'));
  assert.ok(result.chartXml.includes('<c:v>-10</c:v>'));
  assert.equal(result.report.failed, 0);

  const extracted = join(temp, 'web.json');
  await run('html_to_deck.mjs', [join(root, 'tests/fixture-webslide.html'), '-o', extracted]);
  const web = JSON.parse(await readFile(extracted, 'utf8'));
  const elements = web.slides[0].elements;
  const get = id => elements.find(e => e.id === id);
  assert.deepEqual([get('rotated').x, get('rotated').y, get('rotated').width, get('rotated').height, get('rotated').rotation], [100, 100, 200, 100, 30]);
  assert.equal(get('pill').elType, 'shape-rect'); assert.equal(get('pill').cornerRadius, 30);
  assert.equal(get('ellipse').elType, 'shape-circle');
  assert.equal(get('faded').opacity, 0.2);
  assert.ok(get('clipped').webUnsupported.includes('ancestor-overflow-clip'));
  assert.equal(get('hidden'), undefined);
  assert.equal(web.slides[0].webOmitted[0].id, 'hidden');
  console.log('✅ real browser passed (render, navigation, feedback, edit, JSON/PPTX, CSS extraction)');
} finally { await rm(temp, { recursive: true, force: true, maxRetries: 3 }); }
