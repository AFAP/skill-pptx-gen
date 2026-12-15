/** Per-instance edits, applied after layout/repeat expansion, before token resolution. */
const textFields = new Set(['fill', 'fontSize', 'bold', 'italic', 'underline', 'align']);
const imageFields = new Set(['sizing', 'data']);

function validSizing(size) {
  if (size === 'contain' || size === 'cover') return true;
  if (!size || size.type !== 'crop') return false;
  const { x, y, width, height } = size;
  return [x, y, width, height].every(Number.isFinite) && x >= 0 && y >= 0 && width > 0 && height > 0
    && x + width <= 1 + 1e-9 && y + height <= 1 + 1e-9;
}

function validField(key, value) {
  switch (key) {
    case 'fill': return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    case 'fontSize': return Number.isFinite(value) && value > 0;
    case 'align': return ['left', 'center', 'right'].includes(value);
    case 'data': return typeof value === 'string' && /^data:image\/(?:png|jpeg);base64,[a-z0-9+/]+=*$/i.test(value);
    case 'sizing': return validSizing(value);
    default: return typeof value === 'boolean';
  }
}

export function applyElementOverrides(elements, overrides, page) {
  if (overrides === undefined) return;
  const where = '第' + page + '页 elementOverrides';
  if (!Array.isArray(overrides)) throw new Error(where + ' 必须是数组');
  const seen = new Set();
  for (const patch of overrides) {
    const { id, elType } = patch || {};
    const el = elements.find(item => item.id === id);
    if (!id || seen.has(id) || !el || el.elType !== elType || !['text', 'image'].includes(elType)) {
      throw new Error(where + ' 目标重复、缺失或类型不符 ' + id);
    }
    seen.add(id);
    const allowed = elType === 'text' ? textFields : imageFields;
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'id' || key === 'elType') continue;
      if (!allowed.has(key) || !validField(key, value)) throw new Error(where + ' ' + id + ' 无效字段 ' + key);
    }
    // A semantic title may be bold via fontStyle rather than the bold flag.
    if (patch.bold != null || patch.italic != null) {
      el.bold = Boolean(el.bold || String(el.fontStyle || '').includes('bold'));
      el.italic = Boolean(el.italic || String(el.fontStyle || '').includes('italic'));
      delete el.fontStyle;
    }
    if (patch.data) {
      for (const key of ['path', 'url', '_data', '_imageSize', '_error']) delete el[key];
    }
    Object.assign(el, patch);
  }
}
