/** Page navigation and feedback for the self-contained preview. */

export function pageLabel(slide, index) {
  let heading;
  for (const element of slide.elements) {
    if (element.elType !== 'text' || element.opacity === 0 || !String(element.text ?? '').trim()) continue;
    if (element.role === 'title') {
      heading = element;
      break;
    }
    if (!heading || element.fontSize > heading.fontSize) heading = element;
  }
  const title = String(slide.title || heading?.text || '').replace(/\s+/g, ' ').trim();
  const page = '第 ' + (index + 1) + ' 页';
  if (!title) return page;
  return page + ' · ' + (title.length > 60 ? title.slice(0, 60) + '…' : title);
}

export function createPreviewReview({ toolbar, picker, copyButton, dialog, copyText, onNotes, jump }) {
  const notes = new Map();
  const expandedPages = new Set();
  let pages = [];

  function refreshCopyButton() {
    copyButton.disabled = notes.size === 0;
    copyButton.textContent = notes.size ? '复制改稿清单（' + notes.size + ' 页）' : '复制改稿清单';
  }

  picker.addEventListener('change', () => {
    if (picker.value === '') return;
    jump(Number(picker.value));
    picker.value = '';
  });

  copyButton.addEventListener('click', async () => {
    const sections = pages.flatMap(({ label }, index) =>
      notes.has(index) ? [label + '\n' + notes.get(index)] : []);
    const title = toolbar.querySelector('.title').textContent;
    const text = ['《' + title + '》改稿清单', ...sections].join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      if (notes.size) copyButton.textContent = '已复制改稿清单';
    } catch {
      copyText.value = text;
      dialog.showModal();
      copyText.select();
    }
  });

  function mount(slides, stages) {
    pages = slides.map((slide, index) => ({ label: pageLabel(slide, index), holder: stages[index].holder }));
    picker.replaceChildren(new Option('跳到页面', ''));
    pages.forEach(({ holder, label }, index) => {
      picker.add(new Option(label, String(index)));

      const review = document.createElement('details');
      review.className = 'slide-review';
      review.open = expandedPages.has(index);
      review.innerHTML = '<summary><span class="page-label"></span><span class="review-action"></span></summary>' +
        '<textarea rows="3" placeholder="把这页改成对比图，保留原数据"></textarea>';
      review.querySelector('.page-label').textContent = label;
      const action = review.querySelector('.review-action');
      action.textContent = notes.has(index) ? '已写意见' : '写改稿意见';
      const field = review.querySelector('textarea');
      field.setAttribute('aria-label', label + ' 改稿意见');
      field.value = notes.get(index) ?? '';
      field.addEventListener('input', () => {
        const note = field.value.trim();
        if (note) notes.set(index, note);
        else notes.delete(index);
        action.textContent = note ? '已写意见' : '写改稿意见';
        refreshCopyButton();
        onNotes?.();
      });
      review.addEventListener('toggle', () => {
        if (review.open) expandedPages.add(index);
        else expandedPages.delete(index);
      });
      holder.after(review);
    });
    picker.disabled = pages.length < 2;
    picker.hidden = picker.disabled;
    refreshCopyButton();
  }

  function restore(entries) {
    notes.clear();
    expandedPages.clear();
    for (const [index, note] of entries) {
      if (!pages[index] || typeof note !== 'string') continue;
      notes.set(index, note);
      expandedPages.add(index);
    }
    refreshCopyButton();
  }
  return { mount, restore, snapshot: () => [...notes] };
}
