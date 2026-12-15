import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import PptxGenJS from 'pptxgenjs';
import { validateDeck, formatReport } from '../core/dsl-validate.mjs';
import { compileDeck } from '../core/compile-deck.mjs';
import { BUILTIN_THEMES } from '../core/dsl-to-pptx.mjs';
import { presentationFromScene } from '../core/presentation.mjs';
import { reviewDesign } from '../core/design-review.mjs';

const text = (value, y, role, fontSize = 22) => ({
  elType: 'text', text: value, x: 70, y, height: 55, width: 780, role, fontSize, fill: '#102031',
});
const review = slides => {
  const result = validateDeck({ slides });
  assert.ok(result.ok, result.errors.join(' '));
  return result.design.suggestions;
};
const flat = { elements: [text('运营情况', 60, 'title'), text('华东门店', 200), text('华北门店', 300), text('西南门店', 400)] };
const repeated = [1,2,3,4].map(n => ({ elements: flat.elements.map(el => ({ ...el, text: el.text + n, x: el.x + n })) }));
const run = review(repeated);
assert.deepEqual(run.filter(s => s.code === 'REPEATED_LAYOUT').map(s => s.page), [4]);
assert.equal(run.filter(s => s.code === 'WEAK_FOCUS').length, 4);
assert.ok(!review(repeated.slice(1,3)).some(s => s.code === 'REPEATED_LAYOUT'));
assert.ok(!review([flat, { ...flat, role:'section' }, flat]).some(s => s.code === 'REPEATED_LAYOUT'));
assert.ok(review([{ ...flat, role:'cover' },flat]).some(s => s.code === 'SECTION_RHYTHM'));
assert.ok(!review([{ ...flat, elements: flat.elements.map(el => ({...el, bold: el.role === 'title'})) }]).some(s => s.code === 'WEAK_FOCUS'));
const chart = { elType: 'chart', chartType: 'line', labels: ['A','B'], data: [{ name: '销量', values: [1,2] }], x: 80, y: 170, width: 520, height: 320 };
const table = { elType: 'table', rows: [['类别','销量'],['A','1']], x:80, y:170, width:520, height:150 };
for (const graphic of [chart,table]) {
  const example = { slides: [{ elements: [text('季度销售情况', 40, 'title', 38), graphic] }] };
  const check = validateDeck(example);
  assert.ok(check.ok);
  assert.equal(check.design.suggestions[0].code, 'CHECK_TAKEAWAY');
  assert.match(formatReport(check), /设计建议/);
  const { deck, theme } = compileDeck(example);
  const before = JSON.stringify(deck);
  assert.deepEqual(reviewDesign(deck), check.design);
  assert.equal(JSON.stringify(deck), before);
  assert.deepEqual(presentationFromScene(PptxGenJS, deck, theme).report.design, check.design);
  assert.deepEqual(review([{ elements: [text('销量增长一倍', 50, 'title', 38), graphic] }]), []);
  assert.deepEqual(review([{ elements: [text('北区已完成配额', 50, 'insight', 38), graphic] }]), []);
}
const cards = { layout: 'cards', title: '阶段进展', items: ['甲','乙','丙','丁'].map(title => ({ title, body:'进度' })) };
assert.ok(review([cards]).some(s => s.code === 'MANY_CARDS'));
const icons = Array.from({length:8}, (_,i)=>({elType:'shape-rect', role:'icon', x:100 + 120*i, y:80, width:50, height:50, fill:'#AA3366'}));
assert.ok(review([{elements:icons}]).some(s=>s.code==='MANY_ICONS'));
assert.deepEqual(review([{elements:icons.map(el=>({...el,opacity:0}))}]), []);
const samples = JSON.parse(await readFile(new URL('../references/design-samples.deck.json',import.meta.url),'utf8'));
assert.equal(new Set(samples.slides.map(s => s.id)).size, 8);
const library = await readFile(new URL('../references/design-library.md',import.meta.url),'utf8');
for (const slide of samples.slides) {
  assert.ok(BUILTIN_THEMES[slide.id],slide.id);
  assert.ok(slide.notes.includes(slide.id));
  assert.ok(library.includes(`\x60${slide.id}\x60`), slide.id);
}
const sampleCheck = validateDeck(samples);
assert.ok(sampleCheck.ok);
assert.deepEqual(sampleCheck.warnings, []);
assert.deepEqual(sampleCheck.design.suggestions, []);
console.log('✅ non-blocking design review, repeated layouts, chart takeaways, focus, transitions and 8 composition samples passed');
