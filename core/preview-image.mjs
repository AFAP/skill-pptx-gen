import { imagePlacement } from './dsl-to-pptx.mjs';

const $ = id => document.getElementById(id);
const clamp = x => Math.min(1, Math.max(0, x));

/** Crop coordinates are always fractions of the source image, not the scaled canvas. */
export function cropWindow(frame, source, zoom, panX, panY) {
  const base = imagePlacement({ ...frame, sizing: 'cover' }, source).crop;
  const width = base.width / zoom, height = base.height / zoom;
  return { type: 'crop', x: (1 - width) * clamp(panX), y: (1 - height) * clamp(panY), width, height };
}

export function bindPictureTools({ selected, change, notify }) {
  const input = $('replacement'), dialog = $('crop-dialog'), canvas = $('crop-canvas');
  const zoom = $('crop-zoom'), x = $('crop-x'), y = $('crop-y');
  let picture, region, drag;
  const value = () => cropWindow(picture.el, picture.el._imageSize, +zoom.value, +x.value, +y.value);
  function draw() {
    region = value();
    const img = picture.node.image();
    const w = img.naturalWidth, h = img.naturalHeight;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    canvas.getContext('2d').drawImage(img, region.x * w, region.y * h, region.width * w, region.height * h,
      0, 0, canvas.width, canvas.height);
    x.disabled = region.width >= 1;
    y.disabled = region.height >= 1;
  }
  $('crop').onclick = () => {
    picture = selected();
    if (!picture) return;
    const el = picture.el;
    const scale = Math.min(Math.min(520, window.innerWidth - 72) / el.width, Math.min(300, window.innerHeight * 0.36) / el.height);
    canvas.width = Math.max(1, Math.round(el.width * scale));
    canvas.height = Math.max(1, Math.round(el.height * scale));
    const initial = el.sizing?.type === 'crop' ? el.sizing : null;
    const base = cropWindow(el, el._imageSize, 1, .5, .5);
    zoom.value = initial ? Math.max(1, base.width / initial.width) : 1;
    x.value = initial?.width < 1 ? (initial.x || 0) / (1 - initial.width) : .5;
    y.value = initial?.height < 1 ? (initial.y || 0) / (1 - initial.height) : .5;
    draw();
    dialog.showModal();
  };
  for (const slider of [zoom, x, y]) slider.oninput = draw;
  canvas.onpointerdown = event => {
    canvas.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY, start: region };
  };
  canvas.onlostpointercapture = () => { drag = null; };
  canvas.onpointermove = event => {
    if (!drag || !canvas.hasPointerCapture(event.pointerId)) return;
    const dx = (event.clientX - drag.x) / canvas.clientWidth, dy = (event.clientY - drag.y) / canvas.clientHeight;
    if (!x.disabled) x.value = clamp((drag.start.x - dx * region.width) / (1 - region.width));
    if (!y.disabled) y.value = clamp((drag.start.y - dy * region.height) / (1 - region.height));
    draw();
  };
  $('crop-cancel').onclick = () => dialog.close();
  $('crop-form').onsubmit = event => {
    event.preventDefault();
    dialog.close();
    change({ sizing: region }, picture);
  };
  dialog.onclose = () => { picture = null; drag = null; };
  for (const mode of ['contain', 'cover']) $(mode).onclick = () => change({ sizing: mode });
  $('replace').onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0], target = selected();
    input.value = '';
    if (!file || !target) return;
    try {
      if (!['image/png', 'image/jpeg'].includes(file.type)) throw new Error('请选择 PNG 或 JPEG 图片');
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('无法读取图片'));
        reader.readAsDataURL(file);
      });
      const img = new Image();
      img.src = data;
      await img.decode();
      // A crop belongs to the previous picture. Do not stretch a replacement into it.
      const previous = target.el.sizing;
      change({ data, sizing: (previous?.type || previous) === 'contain' ? 'contain' : 'cover' }, target);
    } catch (error) { notify('图片未替换。' + error.message); }
  };
}
