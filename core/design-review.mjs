/** Non-blocking editorial hints. Work only on the expanded scene, never mutate it. */
const utility = new Set(['footer', 'page-number', 'eyebrow', 'decoration', 'source', 'icon']);
const media = new Set(['chart', 'table', 'image', 'image-svg']);
const takeaway = new Set(['insight', 'finding', 'conclusion', 'takeaway']);
// Deliberately conservative: a value or a column name alone isn't a conclusion.
const claim = /增长|下降|回升|下滑|上升|上行|增加|减少|缩短|延长|提升|改善|扩大|降低|超过|高于|低于|快于|慢于|领先|落后|集中|占了|占比达|翻倍|减少到|建议|优先|主要来自|最[高低多小大]|[较比]上|[增降]至|[↑↓]|\b(?:rose|grew|fell|declined|above|below|faster|slower|highest|lowest|increase[ds]?|decrease[ds]?)\b/i;

function summarize(slide) {
  const visible = slide.elements.filter(el => el.opacity !== 0);
  const main = visible.filter(el => !utility.has(el.role));
  const texts = main.filter(el => el.elType === 'text' && String(el.text ?? '').trim());
  const sizes = texts.map(t => t.fontSize).sort((a, b) => b - a);
  const heading = texts.find(t => t.role === 'title') || texts.find(t => t.fontSize === sizes[0]);
  const data = main.filter(el => el.elType === 'table' || el.elType === 'chart');
  const cards = visible.filter(el => el.elType === 'shape-rect' && (el.cornerRadius ?? el.rectRadius) > 0
    && el.width >= 150 && el.height >= 80 && el.width * el.height < 1280 * 720 * .65);
  const icons = visible.filter(el => el.role === 'icon' || (el.width <= 100 && el.height <= 100
    && (el.role === 'decoration' || ['image','image-svg'].includes(el.elType))));
  const type = slide._sourceLayout || slide.role || 'content';
  const transition = ['cover', 'section', 'ending'].includes(type);
  // Ignore the actual words, colors and small ornaments. Compare relative
  // geometry so a different title or a small shift doesn't mask repeated pages.
  const boxes = main.filter(el => el.elType === 'text' || media.has(el.elType) ||
    (el.elType === 'shape-rect' && el.width * el.height > 16000 && el.width < 1200));
  return { texts, heading, data, cards, icons, type, transition, boxes, largest: sizes[0] || 0,
    median: sizes[Math.floor(sizes.length / 2)] || 0 };
}

function similar(a, b) {
  if (Math.min(a.boxes.length, b.boxes.length) < 2) return false;
  const rest = new Set(b.boxes);
  let matched = 0;
  for (const x of a.boxes) {
    for (const y of rest) {
      if (x.elType === y.elType && x.chartType === y.chartType && Math.abs(x.x - y.x) <= 48
        && Math.abs(x.y - y.y) <= 32 && Math.abs(x.width - y.width) <= 90 && Math.abs(x.height - y.height) <= 50) {
        matched++;
        rest.delete(y);
        break;
      }
    }
  }
  return matched >= Math.max(a.boxes.length, b.boxes.length) * 0.8;
}

export function reviewDesign(deck) {
  const pages = deck.slides.map(summarize);
  const suggestions = [];
  let runStart = 0;
  for (const [index, p] of pages.entries()) {
    const page = index + 1;
    const add = (code, message, target) => suggestions.push({
      page, code, message, ...(target?.id ? { elementId: target.id } : {}),
    });
    if (p.cards.length >= 4) add('MANY_CARDS', '本页有 ' + p.cards.length + ' 个圆角大框。若内容有主次，可突出一个结论，其余改成分栏或对照表。', p.cards[0]);
    if (p.icons.length >= 8) add('MANY_ICONS', '本页有 ' + p.icons.length + ' 个小图或装饰标记。保留能区分类别、步骤或状态的标记。', p.icons[0]);
    const strongVisual = p.boxes.some(el => media.has(el.elType) && el.width * el.height >= 260000);
    const emphasized = p.texts.filter(t => t.bold || String(t.fontStyle || '').includes('bold'));
    if (!strongVisual && p.texts.length >= 4 && p.largest < p.median * 1.25 && emphasized.length !== 1) {
      add('WEAK_FOCUS', '主要文字的字号接近。可放大一个结论或关键数字，降低辅助说明的层级。', p.heading);
    }
    const interpretation = p.texts.some(t => takeaway.has(t.role) || claim.test(String(t.text)));
    if (p.data.length && !interpretation) {
      add('CHECK_TAKEAWAY', '图表或表格旁未识别到明确解读。检查标题能否回答“数据说明了什么”，必要时补一句有依据的比较。', p.heading || p.data[0]);
    }
    if (p.transition) {
      const neighbor = [pages[index + 1], pages[index - 1]].find(n => n && !n.transition);
      if (p.texts.length >= 7 || (neighbor && similar(p, neighbor) && p.largest <= neighbor.largest * 1.1)) {
        add('SECTION_RHYTHM', '封面或过渡页接近正文的信息密度或布局。可保留主标题和一句引导，把证据移到正文。', p.heading);
      }
    }
    if (!index || p.transition || pages[index - 1].transition || !similar(pages[runStart], p)) runStart = index;
    const next = pages[index + 1];
    if (index - runStart >= 2 && (!next || next.transition || !similar(pages[runStart], next))) {
      add('REPEATED_LAYOUT', '第 ' + (runStart + 1) + ' 至 ' + page + ' 页构图相近。若不需要逐页对照，可把其中一页改为主图、趋势或总结。', p.heading);
    }
  }
  return { slides: pages.length, suggestions };
}
