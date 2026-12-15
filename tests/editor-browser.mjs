/** Exercise the actual standalone editor in Chromium without a development server. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dumpDOM } from '../tools/browser.mjs';
import { pixel } from './fixture-deck.mjs';
const temp = await mkdtemp(join(tmpdir(), 'ppt-editor-'));
const root = fileURLToPath(new URL('../', import.meta.url));
const source = { slides: [{ elements: [
  { elType: 'text', id: 'headline', x: 60, y: 60, width: 400, height: 55, text: '今日展览', fontSize: 30 },
  { elType: 'image', id: 'poster', x: 500, y: 60, width: 400, height: 200, data: pixel },
] }, { layout: 'section', title: '第二页' }] };
async function check(filename, run, seed = '') {
  const html = await readFile(filename, 'utf8');
  const instrument = '<script>(async()=>{let result; try{await window.PPT_PREVIEW_READY;result=await (' + run.toString() +
    ')();}catch(e){result={error:e.stack}}const pre=document.createElement("pre");pre.id="editor-result";pre.textContent=encodeURIComponent(JSON.stringify(result));document.body.append(pre)})()</script>';
  await writeFile(filename, html.replace('<head>', () => '<head>' + seed).replace('</body>', () => instrument + '</body>'));
  const { stdout, stderr } = await dumpDOM(pathToFileURL(filename).href, { budget: 20000 });
  const match = stdout.match(/<pre id="editor-result">([^<]*)<\/pre>/);
  assert.ok(match, '编辑器测试未完成 ' + stderr.slice(-180));
  const result = JSON.parse(decodeURIComponent(match[1]));
  assert.equal(result.error, undefined, result.error);
  return result;
}
try {
  const file = join(temp, 'deck.json'), html = join(temp, 'preview.html');
  await writeFile(file, JSON.stringify(source));
  const generate = (...args) => promisify(execFile)(process.execPath,
    [join(root,'tools/make_preview.mjs'), file, '-o', html, ...args], { windowsHide: true });
  await generate();
  const result = await check(html, async () => {
    const $ = id => document.getElementById(id);
    const node = id => stages[0].layer.findOne(n => n._elop?.id === id);
    const click = async id => { $(id).click(); await editor.whenIdle(); };
    const change = async (id, value) => {
      $(id).value = value;
      $(id).dispatchEvent(new Event('change'));
      await editor.whenIdle();
    };
    const result = { thumbs: document.querySelectorAll('.thumb canvas').length };
    document.querySelectorAll('.thumb')[1].click();
    result.jumped = scrollY > 0;
    document.querySelector('.thumb').click();
    node('headline').fire('click');
    await click('bold');
    await click('align-center');
    await change('font-color','#125234');
    await change('font-size',80);
    result.warning = $('issue-list').textContent;
    await click('checks');
    $('issue-list').querySelector('button').click();
    result.selected = !$('text-tools').hidden && $('issues').hidden;
    await click('undo');
    result.previous = node('headline').fontSize();
    document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,shiftKey:true,bubbles:true}));
    await editor.whenIdle();
    result.redone = node('headline').fontSize();
    await click('undo');
    node('headline').fire('dblclick');
    const input = document.querySelector('body > textarea');
    input.value = '单行放不下的文字'.repeat(10);
    input.dispatchEvent(new Event('input'));
    result.longText = !document.querySelector('.live-warning').hidden;
    input.value = '展览序言';
    input.dispatchEvent(new Event('input'));
    result.fits = document.querySelector('.live-warning').hidden;
    input.dispatchEvent(new Event('blur'));
    await editor.whenIdle();
    result.redoDisabled = $('redo').disabled;
    result.style = [node('headline').fill(), node('headline').fontStyle(), node('headline').align()];
    node('poster').fire('click');
    const canvas = document.createElement('canvas');
    canvas.width = 90; canvas.height = 60;
    canvas.getContext('2d').fillRect(0,0,90,60);
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'new.png', {type:'image/png'}));
    $('replacement').files = transfer.files;
    await $('replacement').onchange();
    await editor.whenIdle();
    result.photo = node('poster').image().naturalWidth;
    await click('crop');
    $('crop-zoom').value = 2;
    $('crop-zoom').dispatchEvent(new Event('input'));
    await click('apply-crop');
    result.crop = DECK.slides[0].elements[1].sizing;
    await click('undo');
    result.undoPhoto = node('poster').image().naturalWidth;
    await click('undo');
    result.initialPhoto = node('poster').image().naturalWidth;
    await click('redo');
    await click('redo');
    const field = document.querySelector('.slide-review textarea');
    field.value = '此页保留';
    field.dispatchEvent(new Event('input'));
    await editor.whenIdle();
    result.key = Object.keys(localStorage).find(k => k.startsWith('ppt-gen:'));
    result.draft = localStorage.getItem(result.key);
    const blobs = [];
    URL.createObjectURL = blob => { blobs.push(blob); return 'blob:test'; };
    HTMLAnchorElement.prototype.click = () => {};
    await $('btn-deck').onclick();
    await editor.exportPptx();
    result.json = JSON.parse(await blobs[0].text());
    const zip = await JSZip.loadAsync(await blobs[1].arrayBuffer());
    result.xml = await zip.file('ppt/slides/slide1.xml').async('string');
    return result;
  });
  assert.ok(result.longText && result.fits);
  assert.equal(result.thumbs, 2);
  assert.ok(result.jumped && result.selected && result.redoDisabled);
  assert.match(result.warning, /实测文字高/);
  assert.equal(result.previous, 30);
  assert.equal(result.redone, 80);
  assert.deepEqual(result.style, ['#125234','bold','center']);
  assert.deepEqual([result.photo, result.undoPhoto, result.initialPhoto], [90,90,1]);
  assert.equal(result.crop.width, 0.5);
  assert.equal(result.json.slides[0].elements[0].text, '展览序言');
  assert.deepEqual(result.json, JSON.parse(result.draft).source);
  assert.match(result.xml, /展览序言/);
  assert.match(result.xml, /125234/);
  assert.match(result.xml, /srcRect l="25000"/);
  const seed = '<script>localStorage.setItem(' + JSON.stringify(result.key) + ',' + JSON.stringify(result.draft) + ')</script>';
  await generate();
  const restored = await check(html, async () => {
    const open = document.getElementById('recover').open;
    await document.getElementById('restore').onclick();
    return [open, DECK.slides[0].elements[0].text, DECK.slides[0].elements[1].sizing.width, document.querySelector('.slide-review textarea').value];
  }, seed);
  assert.deepEqual(restored, [true,'展览序言',0.5,'此页保留']);
  await generate('--no-edit');
  const readonly = await check(html, async () => {
    const node = stages[0].layer.find('Text')[0];
    node.fire('click'); node.fire('dblclick');
    return [document.getElementById('recover').open, document.getElementById('edit-tools').hidden,
      document.getElementById('btn-deck').hidden, !!document.querySelector('body > textarea'), node.text()];
  }, seed);
  assert.deepEqual(readonly, [false,true,true,false,'今日展览']);
  source.slides[0].elements.push({ elType: 'table', id: 'data', x: 60, y: 330, width: 600, height: 130,
    rows: [['地区', '销量'], ['甲', '20']] });
  await writeFile(file, JSON.stringify(source));
  await generate();
  const advisory = await check(html, async () => {
    const badge = document.getElementById('design-count');
    const before = badge.textContent;
    const title = stages[0].layer.findOne(n => n._elop?.id === 'headline');
    await onTextEdit(title, '甲区销量最高');
    return [before, badge.hidden];
  });
  assert.deepEqual(advisory, ['设计建议 1', true]);
  console.log('✅ editor UI, warning navigation, history, draft restoration, picture replacement, crop, downloads, review mode, design feedback passed');
} finally { await rm(temp, { recursive: true, force: true, maxRetries: 3 }); }
