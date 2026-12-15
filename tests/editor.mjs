import assert from 'node:assert/strict';
import { compileDeck } from '../core/compile-deck.mjs';
import { editDeckElement, editDeckText, prepareEditedDeck } from '../core/source-edit.mjs';
import { validateDeck } from '../core/dsl-validate.mjs';
import { cropWindow } from '../core/preview-image.mjs';
import { layoutIssues } from '../core/preview-navigation.mjs';
import { pixel } from './fixture-deck.mjs';

const source = { slides: [
  { elements: [
    { elType: 'repeat', id: 'row', items: ['A','B'], stepY: 70,
      template: { elType: 'text', id: 'value', text: '{{value}}', x: 60, y: 90, width: 300, height: 48, fontStyle: 'bold italic' } },
    { elType: 'image', id: 'photo', path: 'photo.png', x: 500, y: 80, width: 400, height: 200 },
  ] },
  { layout: 'section', title: '标题' },
] };
const original = compileDeck(source).deck;
const override = (input, changes) => editDeckElement(input, 0, 'row-0-value', 'text', changes, original);
const next = override(source, { fontSize: 25, fill: '#009966', bold: false, align: 'center' });
assert.equal(source.slides[0].elementOverrides, undefined);
const merged = override(next.source, { underline: true });
assert.equal(merged.source.slides[0].elementOverrides.length, 1);
const [first, second] = merged.deck.slides[0].elements;
assert.equal(first.fontSize, 25);
assert.equal(first.bold, false);
assert.equal(first.italic, true);
assert.equal(first.underline, true);
assert.equal(first.align, 'center');
assert.equal(second.fontStyle, 'bold italic');
assert.equal(second.fontSize, 18);
assert.equal(editDeckText(merged.source, first.sourcePath, 'new').deck.slides[0].elements[0].fill, '#009966');
const title = original.slides[1].elements.find(el => el.text === '标题');
const semantic = editDeckElement(next.source, 1, title.id, 'text', { bold: false }, original);
assert.equal(semantic.source.slides[1].layout, 'section');
assert.equal(semantic.deck.slides[1].elements.find(el => el.id === title.id).bold, false);
for (const patch of [{ x: 100 }, { fill: 'invalid' }, { fontSize: -2 }, { bold: 'true' }, { sourcePath: '/test' }, { text: 'overwrite' }]) {
  assert.throws(() => override(source, patch), /无效字段/);
}
const crop = cropWindow({ width: 400, height: 200 }, { width: 500, height: 500 }, 2, 0.5, 0);
assert.deepEqual(crop, { type: 'crop', x: 0.25, y: 0, width: .5, height: .25 });
const image = editDeckElement(semantic.source, 0, 'photo', 'image', { data: pixel, sizing: crop }, original);
assert.equal(image.deck.slides[0].elements[2].path, undefined);
assert.deepEqual(prepareEditedDeck(JSON.parse(JSON.stringify(image.source))).deck, image.deck);
assert.throws(() => editDeckElement(source, 0, 'photo', 'image', { sizing: { ...crop, x: .8 } }), /无效字段/);
assert.throws(() => editDeckElement(source, 0, 'missing', 'text', { bold: true }), /目标/);
assert.throws(() => editDeckElement(source, 0, 'photo', 'text', { bold: true }), /目标/);
const large = override(source, { fontSize: 80 });
assert.ok(layoutIssues(large.deck, large.warnings, []).some(e => e.page === 1 && e.elementId === first.id));
assert.ok(validateDeck(source).ok);
console.log('✅ per-instance edits, style isolation, semantic titles, image crops and layout diagnostics passed');
