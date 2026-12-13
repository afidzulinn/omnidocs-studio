import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import PptxGenJSImport from 'pptxgenjs';
const PptxGenJS = ((PptxGenJSImport as unknown as { default?: new () => any }).default ??
  PptxGenJSImport) as unknown as new () => any;
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { SlideContent, SlideElement, SlidePage } from '../types.js';

export function createDefaultSlideContent(title = 'Product Deck'): SlideContent {
  return {
    theme: 'executive',
    slides: [
      {
        id: 'slide-1',
        title: 'Title Slide',
        background: '#0f172a',
        transition: 'fade',
        notes: 'Introduce the presentation overview and key goals.',
        elements: [
          {
            id: 'el-1',
            type: 'rect',
            x: 60,
            y: 120,
            w: 110,
            h: 8,
            fill: '#38bdf8',
            borderRadius: 4,
          },
          {
            id: 'el-2',
            type: 'text',
            x: 60,
            y: 150,
            w: 820,
            h: 110,
            text: title,
            fontSize: 44,
            bold: true,
            color: '#f8fafc',
            align: 'left',
          },
          {
            id: 'el-3',
            type: 'text',
            x: 60,
            y: 270,
            w: 760,
            h: 70,
            text: 'Built in OmniDocs Studio — editable slides with real PPTX & PDF export',
            fontSize: 20,
            color: '#cbd5e1',
            align: 'left',
          },
        ],
      },
      {
        id: 'slide-2',
        title: 'Key Capabilities',
        background: '#ffffff',
        transition: 'slide',
        notes: 'Walk through the three pillars of our workspace.',
        elements: [
          {
            id: 'el-4',
            type: 'text',
            x: 60,
            y: 44,
            w: 840,
            h: 60,
            text: 'Key Capabilities',
            fontSize: 32,
            bold: true,
            color: '#0f172a',
            align: 'left',
          },
          {
            id: 'el-5',
            type: 'rect',
            x: 60,
            y: 135,
            w: 260,
            h: 300,
            fill: '#eff6ff',
            stroke: '#bfdbfe',
            strokeWidth: 2,
            borderRadius: 12,
          },
          {
            id: 'el-6',
            type: 'text',
            x: 82,
            y: 162,
            w: 216,
            h: 240,
            text: '01  Documents\n\nRich page layout, tables, comments, and native DOCX + PDF export.',
            fontSize: 17,
            color: '#1e3a8a',
            align: 'left',
          },
          {
            id: 'el-7',
            type: 'rect',
            x: 350,
            y: 135,
            w: 260,
            h: 300,
            fill: '#ecfdf5',
            stroke: '#a7f3d0',
            strokeWidth: 2,
            borderRadius: 12,
          },
          {
            id: 'el-8',
            type: 'text',
            x: 372,
            y: 162,
            w: 216,
            h: 240,
            text: '02  Spreadsheets\n\nLive formula engine, multi-sheet tabs, formatting, and XLSX/CSV.',
            fontSize: 17,
            color: '#065f46',
            align: 'left',
          },
          {
            id: 'el-9',
            type: 'rect',
            x: 640,
            y: 135,
            w: 260,
            h: 300,
            fill: '#fff7ed',
            stroke: '#fed7aa',
            strokeWidth: 2,
            borderRadius: 12,
          },
          {
            id: 'el-10',
            type: 'text',
            x: 662,
            y: 162,
            w: 216,
            h: 240,
            text: '03  Slides & PDF\n\nInteractive slide canvas, presenter mode, and PDF annotations.',
            fontSize: 17,
            color: '#9a3412',
            align: 'left',
          },
        ],
      },
    ],
  };
}

function collectTextFromXmlNode(node: unknown, out: string[]): void {
  if (!node || typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  if ('a:t' in obj) {
    const t = obj['a:t'];
    if (typeof t === 'string') out.push(t);
    else if (typeof t === 'number') out.push(String(t));
  }
  for (const val of Object.values(obj)) {
    if (Array.isArray(val)) val.forEach((v) => collectTextFromXmlNode(v, out));
    else if (val && typeof val === 'object') collectTextFromXmlNode(val, out);
  }
}

export async function importSlideBuffer(buffer: Buffer, ext: string): Promise<SlideContent> {
  if (ext.toLowerCase() === 'odsp' || ext.toLowerCase() === 'json') {
    try {
      const parsed = JSON.parse(buffer.toString('utf8'));
      if (parsed && Array.isArray(parsed.slides)) return parsed as SlideContent;
    } catch {
      return createDefaultSlideContent('Imported Deck');
    }
  }

  // Real .pptx OOXML reader via JSZip + fast-xml-parser
  const zip = await JSZip.loadAsync(buffer);
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

  const slideFiles = Object.keys(zip.files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/i.test(f))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });

  const slides: SlidePage[] = [];
  // Standard 16:9 PPTX EMU dimensions: 9144000 x 5143500 (or 12192000 x 6858000)
  const EMU_W = 12192000;
  const EMU_H = 6858000;

  for (let idx = 0; idx < slideFiles.length; idx++) {
    const slidePath = slideFiles[idx];
    const xmlStr = await zip.files[slidePath].async('string');
    const parsed = parser.parse(xmlStr);
    const cSld = parsed?.['p:sld']?.['p:cSld'];
    const spTree = cSld?.['p:spTree'];

    // Extract slide background hex color if defined
    const bgHex = cSld?.['p:bg']?.['p:bgPr']?.['a:solidFill']?.['a:srgbClr']?.['@_val'];
    const background = typeof bgHex === 'string' && /^[0-9a-fA-F]{6}$/.test(bgHex) ? `#${bgHex}` : '#ffffff';

    // Load slide relationships for embedded images (ppt/slides/_rels/slideN.xml.rels)
    const relsPath = slidePath.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    const relMap = new Map<string, string>();
    if (zip.files[relsPath]) {
      try {
        const relsXml = await zip.files[relsPath].async('string');
        const relsParsed = parser.parse(relsXml);
        const rawRels = relsParsed?.Relationships?.Relationship;
        const relList = Array.isArray(rawRels) ? rawRels : rawRels ? [rawRels] : [];
        for (const r of relList) {
          if (r['@_Id'] && r['@_Target']) {
            const target = String(r['@_Target']).replace(/^\.\.\//, 'ppt/');
            relMap.set(String(r['@_Id']), target);
          }
        }
      } catch {
        // ignore missing/malformed rels
      }
    }

    const elements: SlideElement[] = [];
    const readBox = (spPr: Record<string, unknown> | undefined, fallbackY: number) => {
      const xfrm = spPr?.['a:xfrm'] as Record<string, Record<string, string>> | undefined;
      const offX = Number(xfrm?.['a:off']?.['@_x'] ?? 0);
      const offY = Number(xfrm?.['a:off']?.['@_y'] ?? 0);
      const extCx = Number(xfrm?.['a:ext']?.['@_cx'] ?? 0);
      const extCy = Number(xfrm?.['a:ext']?.['@_cy'] ?? 0);
      const hasCoords = extCx > 0 && extCy > 0;
      return {
        x: hasCoords ? Math.max(10, Math.min(880, Math.round((offX / EMU_W) * 960))) : 60,
        y: hasCoords ? Math.max(10, Math.min(480, Math.round((offY / EMU_H) * 540))) : fallbackY,
        w: hasCoords ? Math.max(40, Math.min(920, Math.round((extCx / EMU_W) * 960))) : 840,
        h: hasCoords ? Math.max(20, Math.min(500, Math.round((extCy / EMU_H) * 540))) : 80,
      };
    };

    // Shapes & Text boxes
    const rawShapes = spTree?.['p:sp'];
    const shapeList = Array.isArray(rawShapes) ? rawShapes : rawShapes ? [rawShapes] : [];
    shapeList.forEach((sp: Record<string, unknown>, sIdx: number) => {
      const spPr = sp['p:spPr'] as Record<string, unknown> | undefined;
      const box = readBox(spPr, 60 + sIdx * 95);
      const fillHex = (spPr?.['a:solidFill'] as Record<string, Record<string, string>> | undefined)?.['a:srgbClr']?.['@_val'];
      const prstGeom = (spPr?.['a:prstGeom'] as Record<string, string> | undefined)?.['@_prst'];

      const texts: string[] = [];
      collectTextFromXmlNode(sp['p:txBody'], texts);
      const combined = texts.join(' ').trim();

      if (combined) {
        const isDarkBg = background === '#0f172a' || background === '#1e1b4b';
        elements.push({
          id: `imp-${idx + 1}-${sIdx + 1}`,
          type: 'text',
          ...box,
          text: combined,
          fontSize: sIdx === 0 ? 32 : 18,
          bold: sIdx === 0,
          color: isDarkBg ? '#f8fafc' : '#0f172a',
          align: 'left',
        });
      } else if (fillHex && /^[0-9a-fA-F]{6}$/.test(fillHex)) {
        const shapeType: SlideElement['type'] =
          prstGeom === 'ellipse' ? 'ellipse' : prstGeom === 'triangle' ? 'triangle' : 'rect';
        elements.push({
          id: `imp-shp-${idx + 1}-${sIdx + 1}`,
          type: shapeType,
          ...box,
          fill: `#${fillHex}`,
          borderRadius: prstGeom === 'roundRect' ? 10 : 0,
        });
      }
    });

    // Embedded images (p:pic -> ppt/media/*)
    const rawPics = spTree?.['p:pic'];
    const picList = Array.isArray(rawPics) ? rawPics : rawPics ? [rawPics] : [];
    for (let pIdx = 0; pIdx < picList.length; pIdx++) {
      const pic = picList[pIdx] as Record<string, unknown>;
      const embedId = (
        (pic['p:blipFill'] as Record<string, Record<string, string>> | undefined)?.['a:blip']
      )?.['@_r:embed'];
      const mediaPath = embedId ? relMap.get(embedId) : undefined;
      if (mediaPath && zip.files[mediaPath]) {
        try {
          const b64 = await zip.files[mediaPath].async('base64');
          const extLower = mediaPath.split('.').pop()?.toLowerCase() || 'png';
          const mime = extLower === 'jpg' || extLower === 'jpeg' ? 'image/jpeg' : `image/${extLower}`;
          const box = readBox(pic['p:spPr'] as Record<string, unknown> | undefined, 100);
          elements.push({
            id: `imp-img-${idx + 1}-${pIdx + 1}`,
            type: 'image',
            ...box,
            src: `data:${mime};base64,${b64}`,
          });
        } catch {
          // ignore unreadable media entry
        }
      }
    }

    slides.push({
      id: `slide-${idx + 1}`,
      title: elements.find((e) => e.type === 'text')?.text?.slice(0, 32) || `Slide ${idx + 1}`,
      background,
      transition: 'fade',
      notes: '',
      elements,
    });
  }

  if (slides.length === 0) return createDefaultSlideContent('Imported Deck');
  return { theme: 'light', slides };
}

export async function exportSlideToPptx(content: SlideContent, title: string): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9'; // 10 x 5.625 inches
  pptx.title = title;
  pptx.author = 'OmniDocs Studio';

  const toInX = (px: number) => (px / 960) * 10;
  const toInY = (px: number) => (px / 540) * 5.625;
  const cleanHex = (c?: string) => (c || '#0f172a').replace('#', '').slice(0, 6);

  for (const s of content.slides) {
    const slide = pptx.addSlide();
    if (s.background && s.background.startsWith('#')) {
      slide.background = { color: cleanHex(s.background) };
    }
    if (s.notes) {
      slide.addNotes(s.notes);
    }

    for (const el of s.elements) {
      const x = toInX(el.x);
      const y = toInY(el.y);
      const w = Math.max(0.2, toInX(el.w));
      const h = Math.max(0.15, toInY(el.h));

      if (el.type === 'text') {
        slide.addText(el.text || '', {
          x,
          y,
          w,
          h,
          fontSize: Math.round((el.fontSize || 18) * 0.78),
          bold: el.bold,
          italic: el.italic,
          color: cleanHex(el.color || '#0f172a'),
          align: el.align || 'left',
          valign: 'top',
          margin: 4,
        });
      } else if (el.type === 'image' && el.src) {
        if (el.src.startsWith('data:image/')) {
          slide.addImage({ data: el.src, x, y, w, h });
        } else if (el.src.startsWith('http')) {
          slide.addImage({ path: el.src, x, y, w, h });
        }
      } else {
        const shapeMap: Record<string, string> = {
          rect: el.borderRadius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect,
          ellipse: pptx.ShapeType.ellipse,
          triangle: pptx.ShapeType.triangle,
          line: pptx.ShapeType.line,
        };
        slide.addShape(shapeMap[el.type] || pptx.ShapeType.rect, {
          x,
          y,
          w,
          h,
          fill: el.fill ? { color: cleanHex(el.fill) } : undefined,
          line: el.stroke ? { color: cleanHex(el.stroke), width: el.strokeWidth || 1 } : undefined,
        });
      }
    }
  }

  const out = await pptx.write({ outputType: 'nodebuffer' });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as Uint8Array);
}

function hexToRgb01(hex?: string) {
  const c = (hex || '#ffffff').replace('#', '');
  if (c.length !== 6) return rgb(1, 1, 1);
  return rgb(
    parseInt(c.slice(0, 2), 16) / 255,
    parseInt(c.slice(2, 4), 16) / 255,
    parseInt(c.slice(4, 6), 16) / 255
  );
}

export async function exportSlideToPdf(content: SlideContent, title: string): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  for (const s of content.slides) {
    const page = pdfDoc.addPage([960, 540]);
    if (s.background?.startsWith('#')) {
      page.drawRectangle({ x: 0, y: 0, width: 960, height: 540, color: hexToRgb01(s.background) });
    }
    for (const el of s.elements) {
      const pdfY = 540 - el.y - el.h;
      if (el.type === 'rect' || el.type === 'ellipse' || el.type === 'triangle') {
        page.drawRectangle({
          x: el.x,
          y: pdfY,
          width: el.w,
          height: el.h,
          color: el.fill ? hexToRgb01(el.fill) : undefined,
          borderColor: el.stroke ? hexToRgb01(el.stroke) : undefined,
          borderWidth: el.strokeWidth || 0,
        });
      } else if (el.type === 'text' && el.text) {
        const lines = el.text.replace(/[^\x20-\x7E\n]/g, ' ').split('\n');
        const size = el.fontSize || 18;
        let lineY = 540 - el.y - size;
        for (const l of lines) {
          page.drawText(l, {
            x: el.x,
            y: lineY,
            size,
            font: el.bold ? bold : font,
            color: hexToRgb01(el.color || '#0f172a'),
          });
          lineY -= size * 1.35;
        }
      }
    }
  }

  pdfDoc.setTitle(title);
  return Buffer.from(await pdfDoc.save());
}
