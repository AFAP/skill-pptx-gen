/**
 * ppt-gen DSL 校验器
 *
 * 在渲染/导出前检查 deck JSON，输出 errors（必须修复）与 warnings（建议修复）。
 * 检查项：结构完整性、画布越界（宏先展开再查）、文本溢出估算、颜色格式、图片源、
 * 对比度（按透明度逐层混合实际背景）、文本框疑似重叠、图表/表格数据形态、渐变压平提示。
 */

import { PPT_WIDTH, PPT_HEIGHT, BUILTIN_THEMES, parseColor, resolveTheme, chartModel, imageSizing, TEXT_VERT_VALUES } from './dsl-to-pptx.mjs';
import { MACRO_TYPES } from './connectors.mjs';
import { COMPOSITION_TYPES } from './creative-expand.mjs';
import { compileDeck, CURRENT_DSL_VERSION } from './compile-deck.mjs';
import { validateShapePathElement } from './shape-path.mjs';
import { reviewDesign } from './design-review.mjs';
import { LAYOUT_TYPES, normalizeLayoutName } from './layouts.mjs';
import { isShapeElement, isSupportedShape, shapeInfo, resolveShape } from './shape-geometry.mjs';
import { capabilityIssues } from './capabilities.mjs';
import { resolveArrowHead, ARROW_HEADS } from './style-map.mjs';
import { CHART_OPTIONS, unknownChartOptionKeys, isSupportedFormatCode } from './chart-options.mjs';

/** 形状库元素类型（几何来自 core/shape-geometry.mjs，与 PPTX preset 双端对齐） */
export const SHAPE_ELEMENT_TYPES = [
  'shape-preset', 'shape-ellipse', 'shape-star', 'shape-polygon',
  'shape-wedge', 'shape-arc', 'shape-ring',
];

const EL_TYPES = new Set([
  'text', 'image', 'image-svg', 'shape-rect', 'shape-circle',
  'shape-line', 'shape-arrow', 'shape-path', 'curve-quadratic', 'chart', 'table', 'text-path',
  ...SHAPE_ELEMENT_TYPES,
  ...MACRO_TYPES, ...COMPOSITION_TYPES,
]);

const MACRO_REQUIRED = {
  'connector-s': ['x1', 'y1', 'x2', 'y2'],
  'connector-elbow': ['x1', 'y1', 'x2', 'y2'],
  'arc-segment': ['cx', 'cy', 'rOuter', 'startAngle', 'endAngle'],
};

const CHART_TYPES = new Set(['bar', 'line', 'pie', 'doughnut', 'area', 'radar', 'scatter']);

const DEFAULT_LINE_HEIGHT = 1.25; // 与渲染端（Konva / PPT 导出）默认一致

/** 文本在容器内自动换行后的估算高度（中文全宽、ASCII 0.55 宽） */
export function estimateWrappedHeight(text, fontSize, boxWidth, lineHeight = DEFAULT_LINE_HEIGHT) {
  const lines = String(text ?? '').split('\n');
  let total = 0;
  for (const ln of lines) {
    let u = 0;
    for (const ch of ln) u += ch.charCodeAt(0) > 255 ? 1 : 0.55;
    const lineUnits = u * fontSize;
    total += Math.max(1, Math.ceil(lineUnits / Math.max(1, boxWidth)));
  }
  return total * fontSize * lineHeight;
}

function estTextWidth(text, fontSize) {
  let u = 0;
  for (const ch of String(text)) u += ch.charCodeAt(0) > 255 ? 1 : 0.55;
  return u * fontSize;
}

function luminance(hex) {
  const p = parseColor(hex);
  if (!p) return 1;
  const f = i => {
    const c = parseInt(p.color.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(0) + 0.7152 * f(2) + 0.0722 * f(4);
}

/** 把 top 色按 alpha(0-1) 混合到 bottom 色上，返回混合后的 HEX */
function blendColor(bottomHex, topHex, alpha) {
  const b = parseColor(bottomHex), t = parseColor(topHex);
  if (!b || !t) return topHex || bottomHex;
  const ch = i => Math.round(parseInt(t.color.slice(i, i + 2), 16) * alpha + parseInt(b.color.slice(i, i + 2), 16) * (1 - alpha));
  return [0, 2, 4].map(i => ch(i).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * 中空形状的孔：环形/圆框/斜面/环扇的中心并不是实心区域。
 * 若按包围盒参与背景混合，环内的文字会被算成"深色环上"的文字而得到错误的对比度
 * （实测圆环中心的百分比文字被报成 1.12 对比度）。
 */
function isHoleAt(el, px, py) {
  if (!SHAPE_ELEMENT_TYPES.includes(el.elType)) return false;
  const w = el.width ?? 0, h = el.height ?? 0;
  if (!(w > 0) || !(h > 0)) return false;
  const name = resolveShape(el);
  const min = Math.min(w, h);
  let inner;
  if (name === 'donut') inner = min * (0.5 - (Number.isFinite(el.adjust) ? el.adjust : 25000) / 100000);
  else if (name === 'blockArc') inner = (min / 2) * (1 - Math.min(1, Math.max(0.05, Number.isFinite(el.arcThicknessRatio) ? el.arcThicknessRatio : 0.5)) / 2);
  else if (name === 'frame' || name === 'bevel') inner = min * (Number.isFinite(el.adjust) ? el.adjust : 12500) / 100000;
  else return false;
  const cx = (el.x ?? 0) + w / 2, cy = (el.y ?? 0) + h / 2;
  return Math.hypot(px - cx, py - cy) < inner;
}

export function validateDeck(deck, opts = {}) {
  const errors = [];
  const warnings = [];
  if (!deck || typeof deck !== 'object' || Array.isArray(deck)) {
    return { ok: false, errors: ['deck 必须是 JSON 对象'], warnings };
  }
  const inspectNumbers = (value, path = '') => {
    if (typeof value === 'number' && !Number.isFinite(value)) errors.push(`${path}: 必须是有限数字`);
    if (value && typeof value === 'object') Object.entries(value).forEach(([key, child]) => inspectNumbers(child, `${path}/${key}`));
  };
  inspectNumbers(deck);
  const numericOrBinding = value => Number.isFinite(value) || (typeof value === 'string' && /^\{\{\s*[\w.]+\s*\}\}$/.test(value));
  /**
   * 形如 `{{...}}` 但未通过 numericOrBinding 的值：只支持直接字段绑定，
   * 不支持算式/函数/过滤器。单独给出可操作的诊断，避免下游再报
   * “必须是数字 / 为必填数字”等重复且无信息量的错误。
   */
  const unresolvedBinding = value => typeof value === 'string' && value.includes('{{') && !numericOrBinding(value);
  if (deck.dslVersion != null && (!Number.isInteger(deck.dslVersion) || deck.dslVersion < 1)) errors.push('dslVersion 必须是正整数');
  if (Number.isInteger(deck.dslVersion) && deck.dslVersion > CURRENT_DSL_VERSION) errors.push(`dslVersion ${deck.dslVersion} 高于当前支持版本 ${CURRENT_DSL_VERSION}`);
  if (deck.style != null && typeof deck.style !== 'string') errors.push('style 必须是内置样式名称字符串');
  // 与 compile-deck.mjs 保持一致：未指定样式时统一回退到 navy-report。
  // 若这里用 resolveTheme 的内部 general 默认值，对比度与背景检查会按另一套
  // 调色板计算，与最终导出结果不符。
  const selectedTheme = deck.theme ?? deck.style ?? 'navy-report';
  if (typeof selectedTheme === 'string' && !BUILTIN_THEMES[selectedTheme]) errors.push(`未知样式/主题 "${selectedTheme}"`);
  if (deck.theme != null && typeof deck.theme !== 'string' && (typeof deck.theme !== 'object' || Array.isArray(deck.theme))) errors.push('theme 必须是内置名称或主题对象');
  if (deck.theme && typeof deck.theme === 'object' && deck.theme.extends && !BUILTIN_THEMES[deck.theme.extends]) errors.push(`theme.extends 引用了未知样式 "${deck.theme.extends}"`);
  if (deck.styleClasses != null && (!deck.styleClasses || typeof deck.styleClasses !== 'object' || Array.isArray(deck.styleClasses))) errors.push('styleClasses 必须是对象');
  const styleClasses = deck.styleClasses && typeof deck.styleClasses === 'object' && !Array.isArray(deck.styleClasses) ? deck.styleClasses : {};
  for (const [name, spec] of Object.entries(styleClasses)) {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) errors.push(`styleClasses.${name} 必须是对象`);
  }
  if (deck.theme?.palette != null && (!Array.isArray(deck.theme.palette) || !deck.theme.palette.length || deck.theme.palette.some(c => !parseColor(c)))) errors.push('/theme/palette: 必须是非空颜色数组');
  if (errors.length) return { ok: false, errors, warnings };
  let theme;
  try { theme = resolveTheme(selectedTheme); }
  catch (error) { return { ok: false, errors: [`/theme: ${error.message}`], warnings }; }
  if (deck.theme && typeof deck.theme === 'object' && deck.theme.accent && !deck.theme.accentText) {
    const accentLum = luminance(deck.theme.accent);
    const backgrounds = [deck.theme.background || theme.background, deck.theme.surface || theme.surface];
    const minRatio = Math.min(...backgrounds.map(bg => {
      const bgLum = luminance(bg);
      return (Math.max(accentLum, bgLum) + 0.05) / (Math.min(accentLum, bgLum) + 0.05);
    }));
    if (minRatio < 4.5) warnings.push(`自定义 theme.accent 的最小文字对比度为 ${minRatio.toFixed(2)}；请显式提供 accentText`);
  }
  if (!Array.isArray(deck.slides) || deck.slides.length === 0) {
    errors.push('deck.slides 必须是非空数组');
    return { ok: false, errors, warnings };
  }

  // 第 0 遍（原始结构）：语义 layout、未知 elType、宏必填字段。
  const slideIds = new Set();
  deck.slides.forEach((slide, si) => {
    const where = `第${si + 1}页`;
    if (!slide || typeof slide !== 'object' || Array.isArray(slide)) { errors.push(`${where}: slide 必须是对象`); return; }
    if (slide.elements != null && !Array.isArray(slide.elements)) errors.push(`${where}: elements 必须是数组`);
    if (slide.id) {
      if (slideIds.has(slide.id)) errors.push(`${where}: slide id "${slide.id}" 重复`);
      slideIds.add(slide.id);
    }
    if (slide.layout) {
      const layout = normalizeLayoutName(slide.layout);
      if (!LAYOUT_TYPES.includes(layout)) errors.push(`${where}: 未知 layout "${slide.layout}"`);
      if (!['quote', 'raw'].includes(layout) && !slide.title) errors.push(`${where}: layout ${layout} 缺少 title`);
      for (const key of ['title', 'subtitle', 'eyebrow', 'notes', 'speakerNotes', 'footerLabel', 'brand', 'contentTitle', 'heading', 'centerLabel']) {
        if (slide[key] != null && typeof slide[key] !== 'string') errors.push(`${where}: ${key} 必须是字符串`);
      }
      if (slide.footer != null && typeof slide.footer !== 'boolean') errors.push(`${where}: footer 必须是布尔值`);
      if (slide.columns != null && (!Number.isInteger(slide.columns) || slide.columns < 1 || slide.columns > 6)) errors.push(`${where}: columns 必须是 1–6 的整数`);
      for (const key of ['items', 'metrics', 'bullets', 'insights']) {
        if (slide[key] != null && !Array.isArray(slide[key])) errors.push(`${where}: ${key} 必须是数组`);
      }
      if (['agenda', 'cards', 'metrics', 'timeline'].includes(layout) && (!Array.isArray(slide.items) || !slide.items.length)) errors.push(`${where}: layout ${layout} 需要非空 items`);
      if (layout === 'quote' && !slide.quote && !slide.text) errors.push(`${where}: layout quote 需要 quote 或 text`);
      if (layout === 'comparison' && (!slide.left || !slide.right)) errors.push(`${where}: layout comparison 需要 left 和 right`);
      if (layout === 'raw' && (!Array.isArray(slide.elements) || !slide.elements.length)) errors.push(`${where}: layout raw 需要非空 elements`);
    }
    if (!Array.isArray(slide.elements)) return;
    const validateSourceElement = (el, at) => {
      if (!el || !el.elType) { errors.push(`${at}: 缺少 elType`); return; }
      if (!EL_TYPES.has(el.elType)) { errors.push(`${at}: 未知 elType "${el.elType}"`); return; }
        if (el.elType === 'shape-path') {
          const spErr = validateShapePathElement(el);
          if (spErr) errors.push(`${at}: ${spErr}`);
        }
      // 形状库：形状名与参数在源结构阶段校验，未知形状不静默退化成别的图形
      if (isShapeElement(el.elType)) {
        const name = resolveShape(el);
        if (el.elType === 'shape-preset' && !el.shape) {
          errors.push(`${at}: shape-preset 缺少 shape`);
        } else if (!isSupportedShape(el)) {
          if (el.elType === 'shape-star') errors.push(`${at}: shape-star 的参数无法映射到已知形状（points=${el.points ?? 5}，仅支持 4/5/6/7/8/10/12/16/24/32 角）`);
          else if (el.elType === 'shape-polygon') errors.push(`${at}: shape-polygon 需要 sides ≥ 3`);
          else if (name && !shapeInfo(name)) errors.push(`${at}: 未知形状 "${name}"；可选形状见 references/shape-library.md`);
          else errors.push(`${at}: ${el.elType} 的参数无法映射到已知形状`);
        }
        // 结构阶段允许直接字段绑定（repeat/group 模板里 {{field}} 尚未展开），
        // 展开后的字面量再由编译后阶段复核——与其它数字字段的处理保持一致。
        if (el.angleRange != null) {
          if (!Array.isArray(el.angleRange) || el.angleRange.length !== 2 || !el.angleRange.every(v => numericOrBinding(v))) {
            errors.push(`${at}: angleRange 必须是两个数字或直接字段绑定 [起始角, 结束角]`);
          } else if (el.angleRange.every(Number.isFinite) && el.angleRange.some(v => v < 0 || v > 360)) {
            errors.push(`${at}: angleRange 的每个角度必须在 0–360 之间（当前 [${el.angleRange.join(', ')}]）；扫角取有符号差 end-start`);
          }
        }
        if (el.arcThicknessRatio != null) {
          if (!numericOrBinding(el.arcThicknessRatio)) errors.push(`${at}: arcThicknessRatio 必须是数字或直接字段绑定`);
          else if (Number.isFinite(el.arcThicknessRatio) && !(el.arcThicknessRatio > 0 && el.arcThicknessRatio <= 1)) {
            errors.push(`${at}: arcThicknessRatio 必须在 (0,1]`);
          }
        }
        if (el.sides != null) {
          if (!numericOrBinding(el.sides)) errors.push(`${at}: sides 必须是数字或直接字段绑定`);
          else if (Number.isFinite(el.sides) && !(Number.isInteger(el.sides) && el.sides >= 3)) errors.push(`${at}: sides 必须是 ≥3 的整数`);
        }
        if (el.points != null) {
          if (!numericOrBinding(el.points)) errors.push(`${at}: points 必须是数字或直接字段绑定`);
          else if (Number.isFinite(el.points) && !(Number.isInteger(el.points) && el.points >= 3)) errors.push(`${at}: points 必须是 ≥3 的整数`);
        }
        if (el.adjust != null) {
          const okAdjust = numericOrBinding(el.adjust) || (Array.isArray(el.adjust) && el.adjust.length && el.adjust.every(v => numericOrBinding(v)));
          if (!okAdjust) errors.push(`${at}: adjust 必须是数字或数字数组（支持直接字段绑定）`);
        }
      }
      // 图表选项：未登记键直接报错，而不是传下去被 PowerPoint 忽略、
      // 或让预览悄悄不画。白名单见 core/chart-options.mjs。
      if (el.elType === 'chart') {
        const unknown = unknownChartOptionKeys(el);
        if (unknown.length) {
          errors.push(`${at}: 不支持的图表选项 ${unknown.join(', ')}；可用键名与 PptxGenJS IChartOpts 同名，清单见 references/dsl-schema.md`);
        }
        for (const [key, spec] of Object.entries(CHART_OPTIONS)) {
          const value = el[key];
          if (value == null) continue;
          if (spec.type === 'enum' && !spec.values.includes(value)) {
            errors.push(`${at}: ${key} "${value}" 无法识别；可选 ${spec.values.join(' / ')}`);
          } else if (spec.type === 'num' && !numericOrBinding(value)) {
            errors.push(`${at}: ${key} 必须是数字或直接字段绑定`);
          } else if (spec.type === 'bool' && typeof value !== 'boolean') {
            errors.push(`${at}: ${key} 必须是布尔值`);
          } else if (spec.type === 'gridLine') {
            if (!value || typeof value !== 'object' || Array.isArray(value)) errors.push(`${at}: ${key} 必须是 {style,color,size} 对象`);
            else if (value.style != null && !['solid', 'dash', 'dot', 'none'].includes(value.style)) errors.push(`${at}: ${key}.style "${value.style}" 无法识别；可选 solid / dash / dot / none`);
          }
        }
        for (const key of ['dataLabelFormatCode', 'valAxisLabelFormatCode']) {
          if (el[key] != null && !isSupportedFormatCode(el[key])) {
            warnings.push(`${at}: ${key} "${el[key]}" 不在支持列表内，预览与 PPTX 的数字格式可能不一致`);
          }
        }
      }
      // 图片精确裁切：结构阶段校验 0–1 比例，源错误时也能一次性报全
      if (el.elType === 'image' && imageSizing(el.sizing) === 'crop') {
        const spec = el.sizing && typeof el.sizing === 'object' ? el.sizing : {};
        const f = v => (Number.isFinite(v) ? v : null);
        const [cx, cy, cw, ch] = [f(spec.x ?? 0), f(spec.y ?? 0), f(spec.width), f(spec.height)];
        if (cx === null || cy === null || cw === null || ch === null) {
          errors.push(`${at}: sizing.crop 的 x/y/width/height 必须是数字（相对源图的 0–1 比例）`);
        } else if (!(cw > 0) || !(ch > 0)) {
          errors.push(`${at}: sizing.crop 需要 width/height（相对源图的 0–1 比例）`);
        } else if (cx < 0 || cy < 0 || cw > 1 || ch > 1) {
          errors.push(`${at}: sizing.crop 的 x/y/width/height 必须落在 0–1`);
        } else if (cx + cw > 1.001 || cy + ch > 1.001) {
          errors.push(`${at}: sizing.crop 的 x+width 与 y+height 不能超过 1`);
        }
      }
      // 箭头头部类型在结构阶段校验：未知值不允许静默退化
      for (const key of ['lineBeginArrowType', 'lineEndArrowType']) {
        if (el[key] != null && resolveArrowHead(el[key]) === null) {
          errors.push(`${at}: ${key} "${el[key]}" 无法识别；可选 ${ARROW_HEADS.join(' / ')}`);
        }
      }
      if (el.styleClass != null) {
        const names = Array.isArray(el.styleClass) ? el.styleClass : (typeof el.styleClass === 'string' ? el.styleClass.split(/\s+/).filter(Boolean) : []);
        if (!names.length || names.some(name => typeof name !== 'string')) errors.push(`${at}: styleClass 必须是字符串或字符串数组`);
        names.forEach(name => { if (!styleClasses[name]) errors.push(`${at}: 未知 styleClass "${name}"`); });
      }
      if (el.anchor != null) {
        if (!el.anchor || typeof el.anchor !== 'object' || Array.isArray(el.anchor)) errors.push(`${at}: anchor 必须是对象`);
        else {
          if (typeof el.anchor.to !== 'string' || !el.anchor.to) errors.push(`${at}: anchor.to 必须是非空字符串`);
          if (el.anchor.edge != null && !['left', 'right', 'top', 'bottom', 'center'].includes(el.anchor.edge)) errors.push(`${at}: anchor.edge "${el.anchor.edge}" 无法识别`);
          for (const key of ['gap', 'dx', 'dy']) if (el.anchor[key] != null && !numericOrBinding(el.anchor[key])) errors.push(`${at}: anchor.${key} 必须是数字或直接绑定`);
        }
      }
      if (el.elType === 'group') {
        if (!Array.isArray(el.elements) || !el.elements.length) errors.push(`${at}: group 需要非空 elements`);
        if (el.scale != null && (!numericOrBinding(el.scale) || el.scale <= 0)) errors.push(`${at}: group.scale 必须 > 0`);
        if (el.defaults != null && (!el.defaults || typeof el.defaults !== 'object' || Array.isArray(el.defaults))) errors.push(`${at}: group.defaults 必须是对象`);
        if (Array.isArray(el.elements)) el.elements.forEach((child, ci) => validateSourceElement(child, `${at}.elements[${ci}]`));
        return;
      }
      if (el.elType === 'repeat') {
        const template = Array.isArray(el.template) ? el.template : (el.template ? [el.template] : []);
        if ((!Array.isArray(el.items) || !el.items.length) && !(typeof el.items === 'string' && numericOrBinding(el.items))) errors.push(`${at}: repeat 需要非空 items 或直接数组绑定`);
        if (!template.length) errors.push(`${at}: repeat 需要 template`);
        if (el.columns != null && (!numericOrBinding(el.columns) || (typeof el.columns === 'number' && (!Number.isInteger(el.columns) || el.columns < 1)))) errors.push(`${at}: repeat.columns 必须是正整数`);
        if (el.scale != null && (!numericOrBinding(el.scale) || el.scale <= 0)) errors.push(`${at}: repeat.scale 必须 > 0`);
        for (const key of ['x', 'y', 'stepX', 'stepY']) if (el[key] != null && !numericOrBinding(el[key])) errors.push(`${at}: repeat.${key} 必须是数字或直接绑定`);
        if (el.defaults != null && (!el.defaults || typeof el.defaults !== 'object' || Array.isArray(el.defaults))) errors.push(`${at}: repeat.defaults 必须是对象`);
        template.forEach((child, ci) => validateSourceElement(child, `${at}.template[${ci}]`));
        return;
      }
      if (MACRO_REQUIRED[el.elType]) {
        for (const k of MACRO_REQUIRED[el.elType]) {
          if (!numericOrBinding(el[k])) errors.push(`${at}: 宏 ${el.elType} 缺少数字字段 ${k}`);
        }
        if (el.elType === 'arc-segment') {
          if (typeof el.rOuter === 'number' && el.rOuter <= 0) errors.push(`${at}: arc-segment rOuter 必须 > 0`);
          if (typeof el.rInner === 'number' && el.rInner <= 0) errors.push(`${at}: arc-segment rInner 必须 > 0`);
          if (typeof el.rOuter === 'number' && typeof el.rInner === 'number' && el.rInner > el.rOuter) errors.push(`${at}: arc-segment rInner(${el.rInner}) 不能大于 rOuter(${el.rOuter})`);
        }
        if ((el.elType === 'connector-s' || el.elType === 'connector-elbow') && el.orientation != null && !['auto', 'h', 'v', 'h-first', 'v-first'].includes(el.orientation)) {
          warnings.push(`${at}: ${el.elType} orientation "${el.orientation}" 无法识别（将使用默认值）`);
        }
      }
    };
    slide.elements.forEach((el, ei) => validateSourceElement(el, `${where} 元素${ei + 1}${el?.elType ? `(${el.elType})` : ''}`));
  });

  if (errors.length) return { ok: false, errors, warnings, theme };

  let resolved;
  try {
    resolved = compileDeck(deck).deck;
  } catch (err) {
    errors.push(`编译失败: ${err.message}`);
    return { ok: false, errors, warnings, theme };
  }

  resolved.slides.forEach((slide, si) => {
    const where = `第${si + 1}页`;
    if (Array.isArray(slide.webUnsupported) && slide.webUnsupported.length) warnings.push(`${where}: HTML 页面使用了 PPTX 无等价实现的 CSS：${slide.webUnsupported.join(', ')}`);
    if (!Array.isArray(slide.elements) || slide.elements.length === 0) {
      errors.push(`${where}: elements 缺失或为空`);
      return;
    }
    // 背景色（用于对比度检查）
    const fillOf = f => {
      if (!f) return null;
      if (typeof f === 'string') return f;
      if (f.type === 'gradient' && Array.isArray(f.stops) && f.stops.length) {
        return f.stops[f.stops.length - 1].color; // 渐变取末端色近似
      }
      return f.color || null;
    };
    let bgHex = slide.background || theme.background;
    slide.elements.forEach(el => {
      if (el.elType === 'shape-rect' && el.x === 0 && el.y === 0 && el.width >= PPT_WIDTH && el.height >= PPT_HEIGHT) {
        const f = fillOf(el.fill);
        if (f) bgHex = f; // 全屏矩形视为实际背景
      }
    });

    // 找出文本/元素的"实际背景"：从底到顶依次混合覆盖其中心点的形状（考虑填充透明度）
    const effectiveBg = (el, upto) => {
      const cx = (el.x ?? 0) + (el.width ?? 0) / 2;
      const cy = (el.y ?? 0) + (el.height ?? 0) / 2;
      let bg = bgHex;
      for (let j = 0; j < upto; j++) {
        const s = slide.elements[j];
        if (!s || (s.elType !== 'shape-rect' && s.elType !== 'shape-circle' && s.elType !== 'image'
          && !SHAPE_ELEMENT_TYPES.includes(s.elType))) continue;
          const sw = s.elType === 'shape-circle' ? (s.width ?? (s.radius ? s.radius * 2 : 0)) : (s.width ?? 0);
          const sh = s.elType === 'shape-circle' ? (s.height ?? sw) : (s.height ?? 0);
          const sx = s.elType === 'shape-circle' ? (s.x ?? 0) - sw / 2 : (s.x ?? 0);
          const sy = s.elType === 'shape-circle' ? (s.y ?? 0) - sh / 2 : (s.y ?? 0);
          if (cx >= sx && cx <= sx + sw && cy >= sy && cy <= sy + sh) {
            if (isHoleAt(s, cx, cy)) continue; // 中心落在孔里 → 该形状不构成背景
            const p = parseColor(fillOf(s.fill) || '');
            if (!p) continue;
          const a = (1 - (p.transparency ?? 0) / 100) * (s.opacity ?? 1); // 元素级 opacity 也参与混合
          if (a <= 0.01) continue; // 全透明填充不影响背景
          bg = blendColor(bg, p.color, a);
        }
      }
      return bg;
    };

    const elementIds = new Set();
    slide.elements.forEach((el, ei) => {
      const at = `${where} 元素${ei + 1}${el.elType ? `(${el.elType})` : ''}${el.originPath ? ` [${el.originPath}]` : ''}`;
        if (el.id) {
          if (elementIds.has(el.id)) errors.push(`${at}: 元素 id "${el.id}" 重复`);
          elementIds.add(el.id);
        }

        // 路径类元素必须有合法 pointArr；SVG path data 只有预览支持。
        const validatePointArr = (pa, label, local = false) => {
          if (!Array.isArray(pa) || pa.length < 2) {
            errors.push(`${at}: ${label} 缺少 pointArr（至少 2 个点）`);
            return;
          }
          pa.forEach((p, pi) => {
            if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') {
              errors.push(`${at}: ${label} pointArr[${pi}] 的 x/y 必须是数字`);
            }
          });
          const ox = local ? (el.x || 0) : 0, oy = local ? (el.y || 0) : 0;
          const xs = pa.map(p => typeof p?.x === 'number' ? p.x + ox : undefined).filter(Number.isFinite);
          const ys = pa.map(p => typeof p?.y === 'number' ? p.y + oy : undefined).filter(Number.isFinite);
          if (xs.length && ys.length) {
            const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
            if (!el.allowOverflow && (minX < -1 || minY < -1 || maxX > PPT_WIDTH + 1 || maxY > PPT_HEIGHT + 1)) {
              warnings.push(`${at}: ${label} 点列越界（${Math.round(minX)},${Math.round(minY)} → ${Math.round(maxX)},${Math.round(maxY)}）`);
            }
          }
        };
        if (['shape-line', 'shape-arrow', 'curve-quadratic'].includes(el.elType)) {
          validatePointArr(el.pointArr, el.elType, el.elType === 'curve-quadratic');
        }
        if (el.elType === 'shape-path') {
          if (Array.isArray(el.pointArr)) validatePointArr(el.pointArr, 'shape-path', true);
          else if (el.data || el.svgPath) errors.push(`${at}: shape-path 的 SVG data 仅预览可用，PPTX 导出要求 pointArr`);
          else errors.push(`${at}: shape-path 缺少 pointArr`);
        }

      // 几何检查（line/arrow/curve 用 pointArr，跳过矩形检查）
      // 绑定必须先展开：编译后这里只剩字面量，所以断言的是“展开后仍不是数字”。
      const geometryKeys = ['x', 'y', 'width', 'height', 'radius', 'rotation', 'opacity', 'fontSize', 'lineHeight', 'letterSpacing', 'padding', 'strokeWidth', 'lineWidth', 'cornerRadius'];
      const numeralKeys = new Set();          // 已给出且是有效数值的字段
      for (const key of geometryKeys) {
        if (el[key] == null) continue;
        if (unresolvedBinding(el[key])) {
          errors.push(`${at}: ${key} 只支持数字或直接字段绑定（如 {{value}}）；不支持算式、函数或过滤器：${JSON.stringify(el[key])}`);
        } else if (!Number.isFinite(el[key])) {
          errors.push(`${at}: ${key} 必须是有限数字，当前为 ${JSON.stringify(el[key])}`);
        } else {
          numeralKeys.add(key);
        }
      }
      if (el.opacity != null && Number.isFinite(el.opacity) && (el.opacity < 0 || el.opacity > 1)) errors.push(`${at}: opacity 必须在 0–1 之间`);
      if (el.fontSize != null && Number.isFinite(el.fontSize) && el.fontSize <= 0) errors.push(`${at}: fontSize 必须 > 0`);
      if (el.cornerRadius < 0) errors.push(`${at}: cornerRadius 不能为负数`);
      if (el.lineHeight != null && Number.isFinite(el.lineHeight) && el.lineHeight <= 0) errors.push(`${at}: lineHeight 必须 > 0`);
      if (!el.allowOverflow && !['shape-line', 'shape-arrow', 'curve-quadratic'].includes(el.elType)) {
        const x = el.x ?? 0, y = el.y ?? 0, w = el.width ?? 0, h = el.height ?? 0;
        if (el.elType === 'shape-circle') {
          // 圆心坐标；直径缺省 height 回退 width，与导出/预览一致
          const dw = el.radius != null ? el.radius * 2 : (w || 0);
          const dh = el.radius != null ? el.radius * 2 : (h || w || 0);
          if (x - dw / 2 < -1 || y - dh / 2 < -1 || x + dw / 2 > PPT_WIDTH + 1 || y + dh / 2 > PPT_HEIGHT + 1)
            warnings.push(`${at}: 圆形越界（圆心 ${x},${y} 半径 ${dw / 2}×${dh / 2}）`);
        } else {
            if (x < -1 || y < -1) warnings.push(`${at}: 起点越界 x=${x}, y=${y}`);
            if (x + w > PPT_WIDTH + 1 || y + h > PPT_HEIGHT + 1)
            warnings.push(`${at}: 超出画布（右缘 ${Math.round(x + w)}/${PPT_WIDTH}，下缘 ${Math.round(y + h)}/${PPT_HEIGHT}）`);
        }
      }

      if (Array.isArray(el.webUnsupported) && el.webUnsupported.length) {
        warnings.push(`${at}: HTML 使用了 PPTX 无等价实现的 CSS：${el.webUnsupported.join(', ')}`);
      }
      // 两端一致性由能力注册表（core/capabilities.mjs）统一派生：
      // "哪些字段是单向渲染"这一知识不再散落在文档与两个渲染器里。
      for (const issue of capabilityIssues(el)) {
        if (issue.parity === 'error') errors.push(`${at}: ${issue.message}`);
        else warnings.push(`${at}: ${issue.message}`);
      }
      // 展开后的角度复核：结构阶段的值可能来自 {{field}} 绑定
      if (Array.isArray(el.angleRange) && el.angleRange.length === 2 && el.angleRange.every(Number.isFinite)
        && el.angleRange.some(v => v < 0 || v > 360)) {
        errors.push(`${at}: angleRange 的每个角度必须在 0–360 之间（当前 [${el.angleRange.join(', ')}]）；扫角取有符号差 end-start`);
      }
      // 箭头头部类型：未知值必须报错，不允许静默退化
      for (const key of ['lineBeginArrowType', 'lineEndArrowType']) {
        if (el[key] != null && resolveArrowHead(el[key]) === null) {
          errors.push(`${at}: ${key} "${el[key]}" 无法识别；可选 ${ARROW_HEADS.join(' / ')}`);
        }
      }
      // 文字描边/发光：两端都已实现（PPT 原生 a:ln / a:glow，预览用 Konva 描边与零偏移阴影），
      // 因此写错形状不再有"只影响一端"的缓冲——必须当场报错，而不是两端一起静默不画。
      if (el.outline != null) {
        if (!el.outline || typeof el.outline !== 'object' || Array.isArray(el.outline)) errors.push(`${at}: outline 必须是 {color, width} 对象`);
        else {
          if (el.outline.color != null && typeof el.outline.color !== 'string') errors.push(`${at}: outline.color 必须是颜色字符串`);
          if (el.outline.width != null) {
            if (!Number.isFinite(Number(el.outline.width))) errors.push(`${at}: outline.width 必须是数字`);
            else if (Number(el.outline.width) <= 0) errors.push(`${at}: outline.width 必须 > 0`);
          }
        }
      }
      if (el.glow != null) {
        if (!el.glow || typeof el.glow !== 'object' || Array.isArray(el.glow)) errors.push(`${at}: glow 必须是 {color, blur, opacity} 对象`);
        else {
          if (el.glow.color != null && typeof el.glow.color !== 'string') errors.push(`${at}: glow.color 必须是颜色字符串`);
          if (el.glow.blur != null) {
            if (!Number.isFinite(Number(el.glow.blur))) errors.push(`${at}: glow.blur 必须是数字`);
            else if (Number(el.glow.blur) <= 0) errors.push(`${at}: glow.blur 必须 > 0`);
          }
          if (el.glow.opacity != null && !(Number.isFinite(Number(el.glow.opacity)) && Number(el.glow.opacity) >= 0 && Number(el.glow.opacity) <= 1)) {
            errors.push(`${at}: glow.opacity 必须在 0–1`);
          }
        }
      }
      // 仅 PPTX 的文字版式能力：合法值必须限定，否则会写出 PowerPoint 打不开的 bodyPr/rPr
      if (el.fit != null && !['none', 'shrink', 'resize'].includes(el.fit)) {
        errors.push(`${at}: fit "${el.fit}" 无法识别；可选 none / shrink / resize`);
      }
      for (const key of ['vert', 'textDirection']) {
        if (el[key] != null && !TEXT_VERT_VALUES.includes(el[key])) {
          errors.push(`${at}: ${key} "${el[key]}" 无法识别；可选 ${TEXT_VERT_VALUES.join(' / ')}`);
        }
      }
      if (el.highlight != null) {
        const hl = typeof el.highlight === 'object' && !Array.isArray(el.highlight) ? el.highlight.color : el.highlight;
        if (typeof hl !== 'string') errors.push(`${at}: highlight 必须是颜色字符串或 {color} 对象`);
      }
      for (const key of ['subscript', 'superscript']) {
        if (el[key] != null && typeof el[key] !== 'boolean') errors.push(`${at}: ${key} 必须是布尔值`);
      }
      for (const key of ['paraSpaceBefore', 'paraSpaceAfter']) {
        if (el[key] != null && !(Number.isFinite(Number(el[key])) && Number(el[key]) >= 0)) errors.push(`${at}: ${key} 必须是非负数字（px）`);
      }

      // 类型特定检查
      if (el.elType === 'text') {
        if (el.text == null || String(el.text) === '') warnings.push(`${at}: text 为空`);
        const fontSize = el.fontSize || 18;
        if (fontSize < 10) warnings.push(`${at}: fontSize ${fontSize}px 过小（<10px 在 PPT 中难以阅读）`);
        if (el.width > 0 && el.height > 0 && el.text) {
          const needH = estimateWrappedHeight(el.text, fontSize, el.width, el.lineHeight || DEFAULT_LINE_HEIGHT);
          if (needH > el.height * 1.15) {
            warnings.push(`${at}: 文本可能溢出（估算高 ${Math.round(needH)}px > 容器 ${el.height}px），建议缩减文案或加高容器`);
          }
        }
          // 对比度：先叠元素自身 bgFill，再把文字透明度混入前景后计算
          const fillParsed = parseColor(typeof el.fill === 'string' ? el.fill : el.fill?.color);
          const fill = fillParsed?.color;
          if (fill && el.opacity !== 0) {
            let under = effectiveBg(el, ei);
            if (el.bgFill) {
              const bgP = parseColor(typeof el.bgFill === 'string' ? el.bgFill : el.bgFill?.color);
              if (bgP) under = blendColor(under, bgP.color, (1 - (bgP.transparency ?? 0) / 100) * (el.bgOpacity ?? 1));
            }
            const alpha = (1 - (fillParsed.transparency ?? 0) / 100) * (el.opacity ?? 1);
            const tColor = alpha < 1 ? blendColor(under, fill, alpha) : fill;
            const tLum = luminance(tColor);
            const uLum = luminance(under);
            const contrast = (Math.max(tLum, uLum) + 0.05) / (Math.min(tLum, uLum) + 0.05);
            const isUtilityText = ['footer', 'page-number', 'eyebrow', 'decoration'].includes(el.role) || fontSize <= 11;
            const isBold = el.bold || String(el.fontStyle || '').includes('bold');
            const minContrast = fontSize >= 24 || (isBold && fontSize >= 16) ? 3 : 4.5;
            if (!isUtilityText && contrast < minContrast) warnings.push(`${at}: 文字色 ${fill} 与背景对比度 ${contrast.toFixed(2)} 低于建议值 ${minContrast}`);
          }
        }
        if (el.elType === 'text-path') {
          errors.push(`${at}: text-path 不能导出为可编辑 PPTX；请改用 text 或 image-svg`);
        }
        if (el.elType === 'image') {
          if (!el.path && !el.url && !el._data && !el.data && !el.prompt) {
            errors.push(`${at}: image 缺少 path/url/data（或用于 AI 生图的 prompt）`);
          }
          if (el.prompt && !el.path && !el.url && !el._data && !el.data) errors.push(`${at}: image 仍只有 prompt，构建前必须生成并填写 path/data`);
          if ((el.width || 0) < 20 || (el.height || 0) < 20) warnings.push(`${at}: 图片尺寸过小`);
        }
        if (el.elType === 'image-svg' && !el.svgXml) errors.push(`${at}: image-svg 缺少 svgXml`);
        if (el.elType === 'chart') {
          try { chartModel(el); } catch (error) { errors.push(`${at}: ${error.message}`); }
          const chartType = el.chartType || 'bar';
          if (!CHART_TYPES.has(chartType)) {
            errors.push(`${at}: chartType "${chartType}" 无法识别；禁止静默退化为 bar`);
          }
          if (!Array.isArray(el.data) || el.data.length === 0) {
            errors.push(`${at}: chart 缺少 data 数组`);
          } else {
            const labels = el.labels || el.data[0]?.labels || [];
            if (!labels.length && chartType !== 'pie' && chartType !== 'doughnut' && chartType !== 'scatter') {
              warnings.push(`${at}: chart 缺少 labels（分类轴标签）`);
            }
            el.data.forEach((s, i2) => {
              if (!s || !Array.isArray(s.values) || s.values.length === 0) {
                errors.push(`${at}: chart data[${i2}].values 为空`);
              } else if (chartType === 'scatter') {
                s.values.forEach((pt, pi) => {
                  if (!Array.isArray(pt) || pt.length < 2 || typeof pt[0] !== 'number' || typeof pt[1] !== 'number') {
                    errors.push(`${at}: scatter data[${i2}].values[${pi}] 必须是 [x,y] 数字对`);
                  }
                });
              } else if (labels.length && s.values.length !== labels.length) {
                warnings.push(`${at}: chart data[${i2}] 数值数(${s.values.length})与标签数(${labels.length})不一致`);
              }
            });
          }
        }
      if (el.elType === 'table') {
        if (!Array.isArray(el.rows) || el.rows.length === 0) {
          errors.push(`${at}: table 缺少 rows`);
        } else if (el.rows.some(r => !Array.isArray(r) || !r.length)) {
          errors.push(`${at}: table.rows 每行必须是非空数组`);
        } else {
          const cols = Math.max(...el.rows.map(r => r.length));
          el.rows.forEach((r, ri) => { if (r.length !== cols) warnings.push(`${at}: table 第${ri + 1}行列数(${r.length})与最多列(${cols})不一致`); });
          // 单元格文本溢出估算
          const cellW = (el.width || 600) / cols;
          const fs = el.fontSize || 16;
          el.rows.forEach((r, ri) => r.forEach((cell, ci) => {
            if (estTextWidth(String(cell ?? ''), fs) > cellW - 16) {
              warnings.push(`${at}: table 单元格[${ri + 1}][${ci + 1}] 文本可能超出列宽（"${String(cell).slice(0, 12)}…"）`);
            }
          }));
        }
      }
        const needsBox = ['text', 'image', 'image-svg', 'shape-rect', 'chart', 'table', ...SHAPE_ELEMENT_TYPES].includes(el.elType);
        if (needsBox) {
          // 缺字段才算“必填数字”；已给出但类型/绑定错误的字段上面已单独报过，不重复。
          for (const key of ['x', 'y', 'width', 'height']) {
            if (el[key] == null) errors.push(`${at}: ${key} 为必填数字`);
          }
          const positive = k => Number.isFinite(el[k]) && el[k] > 0;
          // 只为“能求值却不合法”的字段报这一条；无法求值的绑定上面已单独报过，不重复。
          const reportable = k => el[k] != null && numeralKeys.has(k);
          if (!positive('width') && reportable('width')) errors.push(`${at}: width 必须 > 0，当前为 ${el.width}`);
          if (!positive('height') && reportable('height')) errors.push(`${at}: height 必须 > 0，当前为 ${el.height}`);
        }
        // 颜色格式抽查（令牌已在前面解析，残留的 $xxx 视为未解析令牌）
        for (const key of ['fill', 'stroke', 'lineColor', 'shadowColor']) {
          const v = el[key];
          if (typeof v !== 'string' || v === 'transparent' || parseColor(v)) continue;
          if (v.startsWith('$')) warnings.push(`${at}: ${key} 令牌无法解析 "${v}"（请检查 theme.palette 长度或令牌名）`);
          else warnings.push(`${at}: ${key} 颜色值无法识别 "${v}"`);
        }
    });

    // 先只检查文本框之间的明显碰撞；背景卡、图标覆盖和连接线不参与，避免大量误报。
    if (opts.checkOverlap !== false) {
      const utilityRoles = new Set(['footer', 'page-number', 'eyebrow', 'decoration']);
      const textBoxes = slide.elements
        .map((el, index) => ({ el, index }))
        .filter(({ el }) => el.elType === 'text'
          && String(el.text ?? '').trim()
          && !el.allowOverlap
          && el.opacity !== 0
          && !utilityRoles.has(el.role)
          && (el.fontSize || 18) > 11
          && [el.x, el.y, el.width, el.height].every(Number.isFinite));
      for (let i = 0; i < textBoxes.length; i++) {
        for (let j = i + 1; j < textBoxes.length; j++) {
          const a = textBoxes[i], b = textBoxes[j];
          const overlapW = Math.min(a.el.x + a.el.width, b.el.x + b.el.width) - Math.max(a.el.x, b.el.x);
          const overlapH = Math.min(a.el.y + a.el.height, b.el.y + b.el.height) - Math.max(a.el.y, b.el.y);
          if (overlapW <= 6 || overlapH <= 6) continue;
          const overlapArea = overlapW * overlapH;
          const smallerArea = Math.min(a.el.width * a.el.height, b.el.width * b.el.height);
          if (smallerArea > 0 && overlapArea / smallerArea >= 0.2) {
            warnings.push(`${where}: 文本框疑似重叠（元素${a.index + 1} 与元素${b.index + 1}）；若为有意叠放请设置 allowOverlap:true`);
          }
        }
      }
    }
  });

  return { ok: errors.length === 0, errors, warnings, theme,
    ...(errors.length ? {} : { design: reviewDesign(resolved) }) };
}

/** CLI 友好的格式化输出 */
export function formatReport(result) {
  const lines = [];
  if (result.errors?.length) {
    lines.push(`❌ ${result.errors.length} 个错误：`);
    result.errors.forEach(e => lines.push(`  - ${e}`));
  }
  if (result.warnings?.length) {
    lines.push(`⚠️  ${result.warnings.length} 个警告：`);
    result.warnings.forEach(w => lines.push(`  - ${w}`));
  }
  if (!lines.length) lines.push('✅ 校验通过，无错误无警告');
  if (result.design?.suggestions.length) {
    lines.push('设计建议（可选，不影响导出）');
    for (const suggestion of result.design.suggestions) lines.push('  - 第 ' + suggestion.page + ' 页 · ' + suggestion.message);
  }
  return lines.join('\n');
}
