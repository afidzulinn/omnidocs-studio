import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import type { PdfAnnotation, PdfContent } from '../types.js';

export async function createDefaultPdfBuffer(title = 'Untitled PDF'): Promise<{ buffer: Buffer; content: PdfContent }> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const page = pdfDoc.addPage([595, 842]);
  page.drawRectangle({ x: 0, y: 760, width: 595, height: 82, color: rgb(0.06, 0.09, 0.16) });
  page.drawText(title.replace(/[^\x20-\x7E]/g, ' '), {
    x: 48,
    y: 794,
    size: 22,
    font: bold,
    color: rgb(0.98, 0.99, 1),
  });
  page.drawText('OmniDocs Studio — Interactive PDF Workspace', {
    x: 48,
    y: 774,
    size: 10,
    font,
    color: rgb(0.75, 0.82, 0.92),
  });
  page.drawText('This is a live, editable PDF document. Use the toolbar above to:', {
    x: 48,
    y: 710,
    size: 12,
    font: bold,
    color: rgb(0.1, 0.14, 0.22),
  });

  const bullets = [
    '- Highlight passages or place sticky review notes anywhere on the page',
    '- Add text stamps, freehand ink drawings, or handwritten signatures',
    '- Apply permanent black redaction boxes over sensitive information',
    '- Rotate pages, append blank pages, and export a flattened real .pdf file',
  ];
  bullets.forEach((b, i) => {
    page.drawText(b, {
      x: 56,
      y: 682 - i * 24,
      size: 11,
      font,
      color: rgb(0.22, 0.27, 0.35),
    });
  });

  pdfDoc.setTitle(title);
  const buffer = Buffer.from(await pdfDoc.save());
  return {
    buffer,
    content: {
      pageCount: 1,
      annotations: [],
      deletedPages: [],
      rotations: {},
    },
  };
}

export async function inspectPdfBuffer(buffer: Buffer): Promise<PdfContent> {
  const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  return {
    pageCount: pdfDoc.getPageCount(),
    annotations: [],
    deletedPages: [],
    rotations: {},
  };
}

function parseHexColor(hex?: string, fallback = { r: 0.1, g: 0.1, b: 0.1 }) {
  const clean = (hex || '').replace('#', '');
  if (clean.length !== 6) return rgb(fallback.r, fallback.g, fallback.b);
  return rgb(
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255
  );
}

export async function flattenPdfWithAnnotations(sourceBuffer: Buffer, content: PdfContent): Promise<Buffer> {
  const pdfDoc = await PDFDocument.load(sourceBuffer, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // If user added extra blank pages beyond original count
  while (pdfDoc.getPageCount() < content.pageCount) {
    pdfDoc.addPage([595, 842]);
  }

  const pages = pdfDoc.getPages();

  // Apply rotations
  if (content.rotations) {
    for (const [pageStr, deg] of Object.entries(content.rotations)) {
      const idx = Number(pageStr) - 1;
      if (pages[idx] && deg) {
        const current = pages[idx].getRotation().angle;
        pages[idx].setRotation(degrees((current + deg) % 360));
      }
    }
  }

  // Burn annotations directly onto pages
  for (const ann of content.annotations || []) {
    const page = pages[ann.page - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    drawAnnotationOnPage(page, ann, width, height, font, bold);
  }

  // Remove deleted pages (descending index order)
  if (content.deletedPages && content.deletedPages.length > 0 && pdfDoc.getPageCount() > 1) {
    const uniqueDesc = Array.from(new Set(content.deletedPages)).sort((a, b) => b - a);
    for (const pageNum of uniqueDesc) {
      const idx = pageNum - 1;
      if (idx >= 0 && idx < pdfDoc.getPageCount() && pdfDoc.getPageCount() > 1) {
        pdfDoc.removePage(idx);
      }
    }
  }

  return Buffer.from(await pdfDoc.save());
}

function drawAnnotationOnPage(
  page: ReturnType<PDFDocument['getPages']>[number],
  ann: PdfAnnotation,
  width: number,
  height: number,
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  bold: Awaited<ReturnType<PDFDocument['embedFont']>>
) {
  const x = ann.x * width;
  const w = (ann.w ?? 0.2) * width;
  const h = (ann.h ?? 0.04) * height;
  const yTop = height - ann.y * height;

  if (ann.type === 'highlight') {
    page.drawRectangle({
      x,
      y: yTop - h,
      width: w,
      height: h,
      color: parseHexColor(ann.color || '#fde047', { r: 0.99, g: 0.88, b: 0.28 }),
      opacity: 0.42,
    });
  } else if (ann.type === 'redact') {
    page.drawRectangle({
      x,
      y: yTop - h,
      width: w,
      height: h,
      color: rgb(0, 0, 0),
    });
  } else if (ann.type === 'text') {
    const size = ann.fontSize || 13;
    const safe = (ann.text || '').replace(/[^\x20-\x7E]/g, ' ');
    page.drawText(safe, {
      x,
      y: yTop - size,
      size,
      font: bold,
      color: parseHexColor(ann.color || '#1d4ed8'),
    });
  } else if (ann.type === 'note') {
    const boxW = Math.max(140, w);
    const boxH = Math.max(48, h);
    page.drawRectangle({
      x,
      y: yTop - boxH,
      width: boxW,
      height: boxH,
      color: rgb(1, 0.96, 0.72),
      borderColor: rgb(0.92, 0.7, 0.1),
      borderWidth: 1,
    });
    const safe = (ann.text || 'Note').replace(/[^\x20-\x7E]/g, ' ').slice(0, 42);
    page.drawText(safe, {
      x: x + 6,
      y: yTop - 18,
      size: 10,
      font,
      color: rgb(0.25, 0.2, 0.05),
    });
  } else if ((ann.type === 'draw' || ann.type === 'signature') && ann.points && ann.points.length > 1) {
    const strokeColor = parseHexColor(ann.color || (ann.type === 'signature' ? '#0f172a' : '#dc2626'));
    for (let i = 1; i < ann.points.length; i++) {
      const p1 = ann.points[i - 1];
      const p2 = ann.points[i];
      page.drawLine({
        start: { x: p1.x * width, y: height - p1.y * height },
        end: { x: p2.x * width, y: height - p2.y * height },
        thickness: ann.type === 'signature' ? 2.2 : 2,
        color: strokeColor,
      });
    }
  }
}
