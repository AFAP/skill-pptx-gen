/** Cross-runtime OOXML cleanup used by both Node and browser exports. */

import { imagePlacement, PPT_WIDTH, PPT_HEIGHT } from './dsl-to-pptx.mjs';

export async function sanitizePptxData(JSZipCtor, data, { deck, report, outputType = 'nodebuffer', logger = console } = {}) {
  const zip = await JSZipCtor.loadAsync(data);
  let fixedStretch = 0, fixedPicWs = 0, fixedContentTypes = 0;
  for (const [path, file] of Object.entries(zip.files)) {
    if (file.dir) continue;
    if (/ppt\/media\/.*\.png$/i.test(path)) {
      const bytes = await file.async('uint8array');
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      if (!isPng) {
        throw new Error(`${path}: PNG 媒体内容无效；拒绝用空白图片掩盖转换失败`);
      }
    }
    if (/ppt\/slides\/slide\d+\.xml$/i.test(path)) {
      let xml = await file.async('string');
      let changed = false;
      // Keep the slide background native but apply the same centered cover
      // crop as the preview instead of PowerPoint's default full-frame stretch.
      const index = Number(path.match(/slide(\d+)\.xml$/)[1]) - 1;
      const slide = deck?.slides[index];
      const size = slide?._backgroundSize;
      if (size && xml.includes('<p:bg>')) {
        const { crop } = imagePlacement({ width: PPT_WIDTH, height: PPT_HEIGHT }, size);
        const left = Math.round(crop.x * 100000), top = Math.round(crop.y * 100000);
        xml = xml.replace(/(<p:bg>[\s\S]*?)<a:srcRect\/>/, `$1<a:srcRect l="${left}" r="${left}" t="${top}" b="${top}"/>`);
        changed = true;
      }
      if (xml.includes('<a:stretch/>')) {
        xml = xml.replaceAll('<a:stretch/>', '<a:stretch><a:fillRect/></a:stretch>');
        fixedStretch++;
        changed = true;
      }
      // The exporter only supports ellipse/rect on pictures. PowerPoint also
      // supports roundRect on p:pic, retaining the original replaceable image.
      // An omitted picture in a partial build must not shift subsequent masks.
      const exported = report?.slides[index]?.elements;
      const images = slide?.elements.filter((el, i) => (el.elType === 'image' || el.elType === 'image-svg')
        && (exported ? exported[i]?.status === 'rasterized' : !el._error)) || [];
      if (images.some(el => el.cornerRadius > 0)) {
        let picIndex = 0;
        xml = xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/g, pic => {
          const el = images[picIndex++];
          if (el?.elType !== 'image' || !(el.cornerRadius > 0) || el.rounding === true) return pic;
          const { width, height } = imagePlacement(el);
          const adj = Math.min(50000, Math.round(100000 * el.cornerRadius / Math.min(width, height)));
          changed = true;
          return pic.replace(/<a:prstGeom prst="rect">\s*<a:avLst\/>\s*<\/a:prstGeom>/,
            `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${adj}"/></a:avLst></a:prstGeom>`);
        });
      }
      if (/<p:pic>\s/.test(xml)) {
        xml = xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/g, m => m.replace(/>\s+</g, '><'));
        fixedPicWs++;
        changed = true;
      }
      if (changed) zip.file(path, xml);
    }
  }
  const contentTypes = zip.file('[Content_Types].xml');
  if (contentTypes) {
    let xml = await contentTypes.async('string');
    xml = xml.replace(/<Override\b[^>]*\bPartName="\/?([^"]+)"[^>]*\/>/g, (match, target) => {
      if (zip.files[target]) return match;
      fixedContentTypes++;
      return '';
    });
    if (fixedContentTypes) zip.file('[Content_Types].xml', xml);
  }
  if (fixedStretch) logger.warn?.(`[sanitize] ${fixedStretch} 处空 <a:stretch/> 已修复`);
  if (fixedPicWs) logger.warn?.(`[sanitize] ${fixedPicWs} 处 <p:pic> 空白节点已清理`);
  if (fixedContentTypes) logger.warn?.(`[sanitize] ${fixedContentTypes} 处悬空 ContentType 声明已移除`);
  const result = await zip.generateAsync({ type: outputType });
  return { data: result, fixes: { stretch: fixedStretch, pictureWhitespace: fixedPicWs, danglingContentTypes: fixedContentTypes } };
}
