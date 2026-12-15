/** Offline slide editor. All changes re-enter the same source compiler as the CLI. */
import { reviewDesign } from './design-review.mjs';
import { parseColor } from './dsl-to-pptx.mjs';
import { editDeckText, editDeckElement, prepareEditedDeck } from './source-edit.mjs';
import { createPreviewReview } from './preview-review.mjs';
import { previewNavigation, layoutIssues } from './preview-navigation.mjs';
import { bindPictureTools } from './preview-image.mjs';
import { openDraftStore } from './preview-draft.mjs';
import { presentationFromScene } from './presentation.mjs';
import { sanitizePptxData } from './pptx-sanitize.mjs';

const $ = id => document.getElementById(id);
function download(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

export function createPreviewEditor(initial, options) {
  const app = $('app'), toolbar = document.querySelector('.toolbar');
  const { editable, strict, fingerprint } = options;
  let current = initial, stages = [], selection, pending = Promise.resolve(), messageTimeout;
  let currentScale = options.scale;
  const undoStack = [], redoStack = [];
  const outline = document.createElement('div');
  outline.className = 'object-outline';

  function notify(message) {
    clearTimeout(messageTimeout);
    $('message').textContent = message;
    $('message').hidden = false;
    messageTimeout = setTimeout(() => { $('message').hidden = true; }, 4500);
  }
  function scale() {
    const style = getComputedStyle(app);
    const width = app.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return currentScale ?? Math.min(1, Math.max(0.1, width / PptPreview.PPT_WIDTH));
  }
  function resize() {
    const ratio = scale();
    $('zoom-pct').textContent = Math.round(ratio * 100) + '%';
    if (stages.length) {
      PptPreview.applyZoom(stages, ratio);
      positionOutline();
    }
  }
  $('zoom-in').onclick = () => { currentScale = Math.min(2, scale() + 0.1); resize(); };
  $('zoom-out').onclick = () => { currentScale = Math.max(0.2, scale() - 0.1); resize(); };
  $('fit').onclick = () => { currentScale = null; resize(); };
  window.addEventListener('resize', resize);
  const nav = previewNavigation(toolbar, resize, select);
  const review = createPreviewReview({
    toolbar, picker: $('page-picker'), copyButton: $('copy-review'), dialog: $('review-dialog'),
    copyText: $('review-copy-text'), jump: nav.jump, onNotes: save,
  });

  let store, saving = Promise.resolve(), saveSequence = 0;
  function status(text, warn = false) {
    $('draft-state').textContent = text;
    $('draft-state').classList.toggle('warn', warn);
  }
  function save() {
    if (!editable || !store) return;
    const sequence = ++saveSequence;
    status('正在保存…');
    saving = saving.then(async () => {
      if (sequence !== saveSequence) return;
      const notes = review.snapshot();
      const modified = current.source !== initial.source || notes.length > 0;
      if (modified) await store.write({ source: current.source, notes, time: Date.now() });
      else await store.remove();
      if (sequence === saveSequence) status(modified ? '草稿已存本机' : '');
    }).catch(() => status('草稿未保存，请下载源稿', true));
  }

  function selected() {
    if (!selection) return;
    const { page, id } = selection;
    const node = stages[page]?.layer.findOne(n => n._elop?.id === id);
    if (node) return { page, id, node, el: node._elop };
  }
  function positionOutline() {
    outline.remove();
    const item = selected();
    if (!item) return;
    const { x, y, width, height } = item.node.getClientRect({ skipShadow: true });
    Object.assign(outline.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
    stages[item.page].holder.append(outline);
  }
  function select(page, id) {
    selection = editable && id ? { page, id } : null;
    const el = selected()?.el;
    if (!el) selection = null;
    $('edit-tools').hidden = !el;
    $('hint').hidden = !!el;
    $('text-tools').hidden = el?.elType !== 'text';
    $('image-tools').hidden = el?.elType !== 'image';
    positionOutline();
    if (!el) return;
    const pressed = (key, value) => $(key).setAttribute('aria-pressed', String(!!value));
    if (el.elType === 'text') {
      $('selection-label').textContent = el.sourcePath ? '文字' : '仅改样式';
      $('font-size').value = el.fontSize;
      $('font-color').value = '#' + (parseColor(el.fill)?.color || '000000');
      for (const key of ['bold', 'italic']) pressed(key, el[key] || String(el.fontStyle || '').includes(key));
      pressed('underline', el.underline);
      for (const align of ['left','center','right']) pressed('align-' + align, (el.align || 'left') === align);
    } else {
      $('selection-label').textContent = '图片';
      const mode = el.sizing?.type || el.sizing || 'cover';
      for (const key of ['contain','cover','crop']) pressed(key, mode === key);
    }
  }

  function bindObjects(nextStages) {
    if (!editable) return;
    nextStages.forEach(({ stage, layer }, page) => {
      for (const node of layer.find(n => !!n._elop)) {
        const el = node._elop;
        node.on('click tap', () => select(page, el.id));
        node.on('mouseenter', () => { stage.container().style.cursor = el.sourcePath ? 'text' : 'pointer'; });
        node.on('mouseleave', () => { stage.container().style.cursor = ''; });
        if (el.elType === 'image') node.on('dblclick dbltap', () => { select(page, el.id); $('replacement').click(); });
      }
      stage.on('click tap', event => { if (!event.target._elop) select(); });
    });
  }

  // Render offscreen first. A bad image, invalid source or failed render leaves
  // the last valid canvas, undo stacks and exported source untouched.
  async function display(next) {
    const { deck, theme } = next;
    const diagnostics = [];
    const host = document.createElement('div');
    const nextStages = await PptPreview.renderDeck(deck, host, {
      scale: scale(), editable, strict, theme, palette: theme.palette, fontFamily: theme.fontFamily,
      onDiagnostic: issue => diagnostics.push(issue), onTextEdit: editText,
    });
    bindObjects(nextStages);
    const issues = layoutIssues(deck, next.warnings, diagnostics);
    const suggestions = reviewDesign(deck).suggestions;
    const scroll = window.scrollY, scrollLeft = app.scrollLeft;
    for (const old of stages) old.stage.destroy();
    app.replaceChildren(...host.children);
    stages = nextStages;
    current = next;
    review.mount(deck.slides, stages);
    nav.displayIssues(issues, suggestions);
    nav.mount(deck.slides, stages, [...issues, ...suggestions]);
    select(selection?.page, selection?.id);
    options.publish(current, stages, diagnostics);
    $('btn-deck').disabled = !editable;
    $('export-pptx').disabled = false;
    app.scrollLeft = scrollLeft;
    window.scrollTo(0, scroll);
    if (next !== initial && issues.length) notify('有 ' + issues.length + ' 条排版提示，点击“排版检查”查看');
  }

  function transact(task) {
    const result = pending.then(async () => {
      if (!editable) throw new Error('当前为审阅模式');
      await task();
      $('undo').disabled = !undoStack.length;
      $('redo').disabled = !redoStack.length;
      save();
    });
    pending = result.catch(error => { notify('修改未保存。' + error.message); select(selection?.page, selection?.id); });
    return result;
  }
  function commit(make) {
    return transact(async () => {
      const previous = current.source;
      await display(make());
      undoStack.push(previous);
      if (undoStack.length > 40) undoStack.shift();
      redoStack.length = 0;
    });
  }
  function editText(node, value) {
    const path = node._elop?.sourcePath;
    return commit(() => editDeckText(current.source, path, value, initial.deck));
  }
  function change(changes, item = selected()) {
    if (!item) return;
    return commit(() => editDeckElement(current.source, item.page, item.id, item.el.elType, changes, initial.deck));
  }
  function history(from, to) {
    if (!from.length) return;
    return transact(async () => {
      if (!from.length) return;
      const source = from.at(-1), previous = current.source;
      await display(source === initial.source ? initial : prepareEditedDeck(source, initial.deck));
      to.push(previous);
      from.pop();
    });
  }
  $('undo').onclick = () => history(undoStack, redoStack);
  $('redo').onclick = () => history(redoStack, undoStack);
  $('deselect').onclick = () => select();
  document.addEventListener('keydown', event => {
    if (!editable || event.isComposing || event.target.closest('input,textarea,select,[contenteditable],dialog') || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') select();
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    $(key === 'y' || event.shiftKey ? 'redo' : 'undo').click();
  });
  $('font-size').onchange = event => {
    const value = event.target.valueAsNumber;
    if (Number.isFinite(value) && value > 0) change({ fontSize: value });
    else { notify('请输入大于零的字号'); select(selection?.page, selection?.id); }
  };
  $('font-size').onkeydown = event => { if (event.key === 'Enter') event.target.blur(); };
  $('font-color').onchange = event => change({ fill: event.target.value });
  for (const key of ['bold','italic','underline']) $(key).onclick = () => change({ [key]: $(key).getAttribute('aria-pressed') !== 'true' });
  for (const align of ['left','center','right']) $('align-' + align).onclick = () => change({ align });
  bindPictureTools({ selected, change, notify });

  $('btn-deck').onclick = async () => {
    await pending;
    download(new Blob([JSON.stringify(current.source, null, 2)], { type: 'application/json' }), (current.deck.meta?.title || 'deck') + '.json');
  };
  async function exportPptx() {
    await pending;
    const btn = $('export-pptx');
    if (btn.disabled) return;
    btn.disabled = true;
    const { deck, theme } = current;
    try {
      const { pptx, report } = presentationFromScene(PptxGenJS, deck, theme);
      const raw = await pptx.write({ outputType: 'arraybuffer' });
      const clean = await sanitizePptxData(JSZip, raw, { outputType: 'blob', deck, report });
      download(clean.data, (deck.meta?.title || 'presentation') + '.pptx');
    } catch (error) { notify('导出失败。' + error.message); }
    finally { btn.disabled = false; }
  }
  $('export-pptx').onclick = exportPptx;

  async function start() {
    await display(initial);
    if (!editable) return;
    try {
      store = await openDraftStore(fingerprint);
      const draft = await store.read();
      if (!draft) return;
      const dialog = $('recover');
      $('recover-info').textContent = '上次保存于 ' + new Date(draft.time).toLocaleString('zh-CN');
      dialog.oncancel = event => event.preventDefault();
      $('discard').onclick = async () => {
        try { await store.remove(); status(''); }
        catch { status('无法清除草稿', true); }
        dialog.close();
      };
      $('restore').onclick = async () => {
        $('restore').disabled = $('discard').disabled = true;
        try {
          const next = prepareEditedDeck(draft.source, initial.deck);
          review.restore(draft.notes || []);
          await display(next);
          undoStack.push(initial.source);
          $('undo').disabled = false;
          dialog.close();
          status('已恢复草稿');
        } catch (error) {
          review.restore([]);
          $('recover-info').textContent = '无法恢复草稿。' + error.message;
        } finally { $('restore').disabled = $('discard').disabled = false; }
      };
      dialog.showModal();
    } catch { status('浏览器未开放草稿存储，请下载源稿', true); }
  }
  return { start, editText, exportPptx, whenIdle: async () => { await pending; await saving; } };
}
