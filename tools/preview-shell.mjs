/** Offline preview chrome. Keep user-supplied content out of literal HTML except the escaped title. */
const icons = {
  slides: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M3 10h6M3 15h6"/>',
  undo: '<path d="M9 5 3 11l6 6M3 11h12a6 6 0 0 1 6 6v2"/>',
  redo: '<path d="m15 5 6 6-6 6m6-6H9a6 6 0 0 0-6 6v2"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 15v5h16v-5"/>',
  note: '<path d="M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-6 4V5a2 2 0 0 1 2-2ZM7 8h10M7 13h7"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  left: '<path d="M4 5h16M4 10h10M4 15h16M4 20h10"/>',
  right: '<path d="M4 5h16M10 10h10M4 15h16M10 20h10"/>',
  center: '<path d="M4 5h16M7 10h10M4 15h16M7 20h10"/>',
  fit: '<path d="M4 4v16M20 4v16M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-5 5 6"/>',
  crop: '<path d="M6 3v15h15M3 6h15v15"/>',
};
function icon(name) {
  return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
}
const css = `
*{box-sizing:border-box;margin:0;padding:0}
:root{--accent:#096d5e;--ink:#213333;--muted:#5c706e;--line:#dce4e3;--mint:#e2f4ee;--paper:#eef2f3;--header:104px;--rail:204px}
body{background:var(--paper);color:var(--ink);font:14px/1.5 "Microsoft YaHei","PingFang SC",sans-serif}
[hidden]{display:none!important}
button,select,input,textarea{font:inherit;color:inherit;accent-color:var(--accent)}
button,select{background:none;border:1px solid transparent;border-radius:7px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:13px;padding:6px 10px;min-height:33px}
button:hover:not(:disabled),select:hover{background:#eff4f3}
button:disabled,select:disabled{opacity:.43;cursor:default}
button:focus-visible,select:focus-visible,input:focus-visible,textarea:focus-visible,summary:focus-visible{outline:2px solid #0b967f;outline-offset:1px}
button[aria-pressed=true]{background:var(--mint);color:var(--accent)}
button.primary{background:var(--accent);color:#fff;font-weight:600}
button.primary:hover:not(:disabled){background:#005447}
button.outline,select{border-color:var(--line);background:#fff}
.toolbar{position:sticky;top:0;z-index:20;background:#fff;box-shadow:0 1px 0 var(--line)}
.main-tools,.context,.group,.zoom{display:flex;align-items:center;gap:6px}
.main-tools,.context{padding:9px 18px;flex-wrap:wrap}
.main-tools{min-height:58px}
.context{border-top:1px solid var(--line);padding-block:6px;min-height:48px}
.brand{display:flex;align-items:center;gap:10px;flex:1;min-width:130px}
.logomark{flex:none;width:30px;height:30px;background:var(--accent);border-radius:9px;display:grid;place-items:center;color:#fff}
.title{font-weight:600;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#draft-state{font-size:12px;color:var(--muted);margin-right:8px}
#draft-state.warn,.warn{color:#9a5200}
.icon{width:34px;padding:4px}
.divider{width:1px;height:19px;background:var(--line);margin:0 6px}
.zoom{gap:0}
#zoom-pct{font:13px ui-monospace,monospace;color:var(--muted);text-align:center;min-width:42px}
#page-picker{width:154px;min-width:90px;text-overflow:ellipsis}
#hint,#selection-label,.muted{font-size:13px;color:var(--muted)}
#edit-tools{min-width:0;flex:1;flex-wrap:wrap}
#text-tools,#image-tools{flex-wrap:wrap;gap:3px}
#text-tools button{font-size:15px}
#text-tools label{display:flex;gap:5px;align-items:center;font-size:12px;color:var(--muted)}
#font-size{border:1px solid var(--line);padding:4px 6px;border-radius:6px;width:67px;height:32px}
#font-color{height:30px;width:32px;border:1px solid var(--line);border-radius:6px;background:#fff;cursor:pointer;padding:2px}
#checks{margin-left:auto;color:var(--accent)}
#checks.warn{color:#894300;background:#fff2d9}
#check-count{font-size:12px;font-weight:600}
#issues{position:fixed;right:14px;top:calc(var(--header) + 6px);width:min(420px,95vw);max-height:65vh;overflow:auto;padding:14px;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 32px #133c3620;z-index:18}
#issues h2{display:flex;align-items:center;justify-content:space-between;font-size:15px}
#design-count{border-left:1px solid #c7d6d3;padding-left:7px;color:var(--accent)}
#issue-list h3{font-size:14px;color:var(--accent);margin:12px 0 5px}
#issue-list button{width:100%;white-space:normal;overflow-wrap:anywhere;text-align:left;justify-content:flex-start;padding:10px;border-top:1px solid var(--line)}
#issue-list p{padding:10px}
#rail{position:fixed;inset:var(--header) auto 0 0;width:var(--rail);background:#fff;border-right:1px solid var(--line);overflow:auto;padding:12px 12px 48px;z-index:12;scrollbar-width:thin}
#rail h2{font-size:13px;font-weight:600;padding:0 6px 8px;display:flex;justify-content:space-between}
#page-total{color:var(--muted);font-weight:400}
.thumb{display:block;text-align:left;width:100%;padding:6px;border:1px solid transparent;border-radius:9px;margin-bottom:6px}
.thumb[aria-current=true]{background:var(--mint);border-color:#72b6a9;color:var(--accent)}
.thumb canvas{display:block;width:100%;aspect-ratio:16/9;border-radius:4px;box-shadow:0 0 0 1px #1a322218}
.thumb span{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:6px}
.thumb em{font-style:normal;font-size:11px;color:#a05200;float:right}
#app{margin-left:var(--rail);overflow-x:auto;padding:10px 24px 60px;min-height:calc(100vh - var(--header))}
.rail-off #rail{display:none}
.rail-off #app{margin-left:0}
.slide-review{width:min(100%,1280px);margin:0 auto 26px;box-shadow:0 1px 3px #0a31240a;border:1px solid var(--line);background:#fff;border-radius:9px;font-size:13px}
.slide-review summary{padding:11px 14px;cursor:pointer;color:var(--muted)}
.page-label{display:inline-block;max-width:calc(100% - 103px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:bottom}
.review-action{float:right;color:var(--accent)}
textarea{display:block;resize:vertical;padding:8px;border:1px solid #bfcfce;border-radius:6px;width:100%;background:#fff}
.slide-review textarea{width:calc(100% - 24px);margin:0 12px 12px}
.slide-review[open]{display:flow-root}
.object-outline{position:absolute;pointer-events:none;border:2px solid #068bce;box-shadow:inset 0 0 0 1px #fff7;z-index:3;border-radius:3px}
dialog{padding:20px;background:white;color:var(--ink);width:min(560px,94vw);border:0;border-radius:15px;margin:auto;box-shadow:0 18px 60px #08191922;max-height:94vh}
dialog::backdrop{background:#1a313880}
dialog form{display:grid;gap:14px}
dialog h2{font-size:17px}
.actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
#crop-stage{position:relative;display:grid;place-items:center;background:#172220;border-radius:7px;overflow:hidden;min-height:150px}
#crop-canvas{display:block;cursor:grab;touch-action:none}
#crop-canvas:active{cursor:grabbing}
#crop-form label{display:flex;gap:10px;font-size:13px}
#crop-form input{flex:1;min-width:40px}
.live-warning{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:10000;background:#fff2d9;border:1px solid #C47A31;border-radius:8px;color:#743807;padding:10px 16px;pointer-events:none}
#message{position:fixed;z-index:30;bottom:22px;left:50%;transform:translateX(-50%);max-width:94vw;padding:10px 18px;background:#192e2d;color:#fff;border-radius:8px}
@media(max-width:1100px){:root{--rail:166px}.main-tools,.context{padding-inline:10px}.main-tools{gap:3px}#page-picker{width:100px}.divider{margin-inline:2px}#app{padding-inline:14px}#selection-label{display:none}}
@media(max-width:860px){#app{margin-left:0;padding:0 8px 48px}#rail{box-shadow:6px 0 18px #14313017}.brand{min-width:130px}.main-tools{min-height:auto}.divider,#hint{display:none}.context{gap:3px}.main-tools button,.context button{padding:5px 6px}.group{gap:3px}#draft-state{margin:0}#page-picker{width:102px}#edit-tools{flex:auto}#issue-list{max-height:50vh}#text-tools .divider{display:none}}
@media(max-width:560px){.brand{flex-basis:55%}.main-tools{padding:6px 8px}.context{padding:4px 8px}.icon{width:30px}#font-size{width:55px}.toolbar .group{flex-wrap:wrap}#page-picker{max-width:92px}#draft-state{font-size:11px}.toolbar button,.toolbar select{font-size:12px;min-height:30px}#btn-deck{font-size:12px}}
`;

export function previewShell(title, editable) {
  const button = (id, name, label, more = '') => '<button class="icon" id="'+id+'" title="'+label+'" aria-label="'+label+'" '+more+'>'+icon(name)+'</button>';
  const editOnly = editable ? '' : 'hidden';
  return `<style>${css}</style>
</head>
<body>
<header class="toolbar">
  <div class="main-tools">
    <div class="brand"><span class="logomark">${icon('slides')}</span><span class="title">${title}</span></div>
    <span id="draft-state" role="status" ${editOnly}></span>
    <div class="group" ${editOnly}>
      ${button('undo','undo','撤销 (Ctrl+Z)','disabled')}
      ${button('redo','redo','重做 (Ctrl+Shift+Z)','disabled')}
      <span class="divider"></span>
    </div>
    <div class="zoom" role="group" aria-label="预览缩放">
      <button id="zoom-out" class="icon" aria-label="缩小">−</button><span id="zoom-pct"></span>
      <button id="zoom-in" class="icon" aria-label="放大">＋</button>
      ${button('fit','fit','适应宽度')}
    </div>
    <span class="divider"></span>
    <button id="copy-review" disabled>${icon('note')}<span>复制改稿清单</span></button>
    <button class="outline" id="btn-deck" ${editOnly} disabled>下载源稿</button>
    <button class="primary" id="export-pptx" disabled>${icon('download')}导出 PPTX</button>
  </div>
  <div class="context">
    ${button('toggle-rail','slides','切换缩略图','aria-controls="rail"')}
    <select id="page-picker" aria-label="跳到页面" disabled hidden><option value="">跳到页面</option></select>
    <span class="divider"></span>
    <span id="hint">${editable ? '单击调整样式，双击改字或换图。每页下方可写改稿意见。' : '审阅模式 · 每页下方可写改稿意见。'}</span>
    <div id="edit-tools" class="group" hidden>
      <span id="selection-label"></span>
      <div class="group" id="text-tools" hidden>
        <label><input id="font-size" aria-label="字号" type="number" min="1" step="1"> px</label>
        <input type="color" id="font-color" title="文字颜色" aria-label="文字颜色">
        <button id="bold" class="icon" title="加粗" aria-label="加粗"><b>B</b></button>
        <button id="italic" class="icon" title="斜体" aria-label="斜体"><i>I</i></button>
        <button id="underline" class="icon" title="下划线" aria-label="下划线"><u>U</u></button>
        <span class="divider"></span>
        ${button('align-left','left','左对齐')}${button('align-center','center','居中')}${button('align-right','right','右对齐')}
      </div>
      <div class="group" id="image-tools" hidden>
        <input type="file" id="replacement" accept="image/jpeg,image/png" hidden>
        <button id="replace">${icon('image')}替换图片</button>
        <button id="crop">${icon('crop')}裁切</button>
        <button id="contain">完整显示</button><button id="cover">裁满</button>
      </div>
      <button id="deselect" aria-label="取消选择" class="icon">×</button>
    </div>
    <button id="checks" aria-controls="issues" aria-expanded="false">${icon('check')} 排版检查 <span id="check-count">0</span><span id="design-count" hidden></span></button>
  </div>
</header>
<aside id="issues" aria-label="排版检查" hidden>
  <h2>排版检查<button id="close-issues" aria-label="关闭排版检查">×</button></h2><div id="issue-list"></div>
</aside>
<aside id="rail" aria-label="页面缩略图"><h2>幻灯片<span id="page-total"></span></h2><nav id="thumbs"></nav></aside>
<main id="app" aria-label="幻灯片预览"></main>
<div id="message" role="status" hidden></div>
<dialog id="review-dialog" aria-labelledby="review-copy-label">
  <form method="dialog">
    <h2 id="review-copy-label">改稿清单</h2><textarea id="review-copy-text" aria-label="改稿清单" rows="8" readonly></textarea>
    <p class="muted">复制这段文字，发回对话继续修改。</p><div class="actions"><button class="primary">关闭</button></div>
  </form>
</dialog>
<dialog id="recover" aria-labelledby="recover-title">
  <form method="dialog"><h2 id="recover-title">有一份本地草稿</h2>
    <p id="recover-info"></p><p class="muted">恢复会载入已保存的编辑与改稿意见。放弃会删除这份草稿。原始文件保持不变。</p>
    <div class="actions"><button id="discard" type="button" class="outline">放弃草稿</button><button id="restore" type="button" autofocus class="primary">恢复草稿</button></div>
  </form>
</dialog>
<dialog id="crop-dialog" aria-labelledby="crop-title">
  <form id="crop-form"><h2 id="crop-title">裁切图片</h2><p class="muted">拖动图片调整取景，保留原图框比例。</p>
    <div id="crop-stage"><canvas id="crop-canvas"></canvas></div>
    <label>缩放<input id="crop-zoom" type="range" min="1" max="5" value="1" step="0.01"></label>
    <label>水平<input id="crop-x" type="range" min="0" max="1" value="0.5" step="0.001"></label>
    <label>垂直<input id="crop-y" type="range" min="0" max="1" value="0.5" step="0.001"></label>
    <div class="actions"><button type="button" id="crop-cancel">取消</button><button id="apply-crop" class="primary">应用裁切</button></div>
  </form>
</dialog>`;
}
