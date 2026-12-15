import { pageLabel } from './preview-review.mjs';

const $ = id => document.getElementById(id);
export function previewNavigation(toolbar, resize, focusElement) {
  let stages = [], active = -1, scheduled = false;
  const thumbs = $('thumbs'), rail = $('rail');
  const mobile = matchMedia('(max-width: 860px)');
  function toggleRail(show) {
    document.body.classList.toggle('rail-off', !show);
    $('toggle-rail').setAttribute('aria-expanded', String(show));
    resize();
  }
  function setCurrent(index, reveal = true) {
    if (index === active || !thumbs.children[index]) return;
    thumbs.children[active]?.removeAttribute('aria-current');
    active = index;
    const current = thumbs.children[index];
    current.setAttribute('aria-current', 'true');
    if (reveal && (current.offsetTop < rail.scrollTop || current.offsetTop + current.offsetHeight > rail.scrollTop + rail.clientHeight)) {
      rail.scrollTop = Math.max(0, current.offsetTop - 40);
    }
  }
  function header() {
    document.documentElement.style.setProperty('--header', toolbar.offsetHeight + 'px');
  }
  function track() {
    scheduled = false;
    header();
    const line = toolbar.offsetHeight + Math.min(140, (innerHeight - toolbar.offsetHeight) / 3);
    let i = stages.findIndex(({ holder }) => holder.getBoundingClientRect().bottom > line);
    if (i < 0 || Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight) i = stages.length - 1;
    setCurrent(i);
  }
  function jump(i) {
    if (!stages[i]) return;
    if (mobile.matches) toggleRail(false);
    const top = stages[i].holder.getBoundingClientRect().top + window.scrollY - toolbar.offsetHeight - 12;
    window.scrollTo(0, top);
    setCurrent(i);
  }
  window.addEventListener('scroll', () => {
    if (!scheduled) { scheduled = true; requestAnimationFrame(track); }
  }, { passive: true });
  new ResizeObserver(header).observe(toolbar);
  $('toggle-rail').onclick = () => toggleRail(document.body.classList.contains('rail-off'));
  mobile.addEventListener('change', () => toggleRail(!mobile.matches));
  toggleRail(!mobile.matches);

  function mount(slides, nextStages, issues) {
    const oldScroll = rail.scrollTop;
    stages = nextStages;
    active = -1;
    thumbs.replaceChildren();
    $('page-total').textContent = slides.length + ' 页';
    stages.forEach(({ stage, holder }, i) => {
      const label = pageLabel(slides[i], i);
      const button = document.createElement('button');
      button.className = 'thumb';
      button.title = label;
      button.setAttribute('aria-label', label);
      button.onclick = () => jump(i);
      try {
        const canvas = stage.toCanvas({ pixelRatio: 340 / stage.width() });
        canvas.removeAttribute('style');
        button.appendChild(canvas);
      } catch { /* A restricted external image must not break navigation. */ }
      const caption = document.createElement('span');
      const count = issues.filter(v => v.page === i + 1).length;
      if (count) {
        const mark = document.createElement('em');
        mark.textContent = ' · ' + count + ' 项';
        caption.append(mark);
      }
      caption.append(label.replace(/^第 (\d+) 页/, (_, n) => n.padStart(2, '0')));
      button.append(caption);
      thumbs.append(button);
      holder.style.position = 'relative';
      holder.id = 'slide-' + (i + 1);
    });
    rail.scrollTop = oldScroll;
    track();
  }

  function showPanel(open) {
    $('issues').hidden = !open;
    $('checks').setAttribute('aria-expanded', String(open));
  }
  $('checks').onclick = () => showPanel($('issues').hidden);
  $('close-issues').onclick = () => showPanel(false);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') showPanel(false); });
  function displayIssues(issues, suggestions) {
    const list = $('issue-list');
    list.replaceChildren();
    $('checks').classList.toggle('warn', issues.length > 0);
    $('check-count').textContent = String(issues.length);
    $('design-count').hidden = !suggestions.length;
    $('design-count').textContent = '设计建议 ' + suggestions.length;
    if (!issues.length) {
      const p = document.createElement('p');
      p.textContent = '没有发现排版问题。导出后请核对字体和图表。';
      list.append(p);
    }
    function item(issue) {
      const button = document.createElement(issue.page ? 'button' : 'p');
      button.textContent = (issue.page ? '第 ' + issue.page + ' 页 · ' : '') + issue.message;
      if (issue.page) button.onclick = () => {
        showPanel(false);
        focusElement(issue.page - 1, issue.elementId);
        jump(issue.page - 1);
      };
      list.append(button);
    }
    issues.forEach(item);
    if (suggestions.length) {
      const label = document.createElement('h3');
      label.textContent = '整套设计建议 · 可选';
      list.append(label);
      suggestions.forEach(item);
    }
  }
  return { mount, jump, displayIssues, track };
}

export function layoutIssues(deck, warnings, diagnostics) {
  const issues = diagnostics.map(d => ({ ...d }));
  for (const warning of warnings) {
    const match = /^第(\d+)页(?:\s+元素(\d+)\([^)]*\)(?: \[[^\]]*\])?)?[:：]\s*/.exec(warning);
    const page = match ? Number(match[1]) : 0;
    const elementId = match?.[2] ? deck.slides[page - 1]?.elements[Number(match[2]) - 1]?.id : undefined;
    if (elementId && warning.includes('文本可能溢出') && issues.some(d => d.page === page && d.elementId === elementId && d.code === 'TEXT_OVERFLOW')) continue;
    issues.push({ page, elementId, message: warning.slice(match?.[0].length || 0) });
  }
  return issues;
}
