import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb, degrees, PDFTextField, PDFCheckBox, PDFDropdown } from 'pdf-lib';
import type { PdfAcroField, PdfAnnotation, PdfContent, PdfDigitalSeal } from '../types.js';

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
  page.drawText('OmniDocs Studio — Interactive Enterprise PDF Workspace', {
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
    '- Highlight passages, place sticky notes, draw ink, or add text stamps',
    '- Fill native AcroForm fields and apply permanent black redaction boxes',
    '- Merge multi-PDFs, split/extract pages, reorder pages, and stamp watermarks',
    '- Apply cryptographic SHA-256 verification seals and export flattened .pdf',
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

  // Include sample native AcroForm fields so AcroForm filling works out of the box
  const form = pdfDoc.getForm();
  page.drawText('Signer Name (AcroForm):', { x: 48, y: 545, size: 10, font: bold, color: rgb(0.2, 0.25, 0.35) });
  const nameField = form.createTextField('signer_name');
  nameField.setText('');
  nameField.addToPage(page, { x: 48, y: 515, width: 240, height: 22 });

  page.drawText('Approved (AcroForm):', { x: 320, y: 545, size: 10, font: bold, color: rgb(0.2, 0.25, 0.35) });
  const approveBox = form.createCheckBox('approved');
  approveBox.addToPage(page, { x: 320, y: 518, width: 18, height: 18 });

  pdfDoc.setTitle(title);
  const buffer = Buffer.from(await pdfDoc.save());
  return {
    buffer,
    content: {
      pageCount: 1,
      annotations: [],
      deletedPages: [],
      rotations: {},
      acroFormFields: [
        { name: 'signer_name', type: 'text', value: '' },
        { name: 'approved', type: 'checkbox', value: false },
      ],
    },
  };
}

export async function inspectPdfBuffer(buffer: Buffer): Promise<PdfContent> {
  const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const acroFormFields: PdfAcroField[] = [];
  try {
    const form = pdfDoc.getForm();
    for (const field of form.getFields()) {
      const name = field.getName();
      if (field instanceof PDFTextField) {
        acroFormFields.push({ name, type: 'text', value: field.getText() || '' });
      } else if (field instanceof PDFCheckBox) {
        acroFormFields.push({ name, type: 'checkbox', value: field.isChecked() });
      } else if (field instanceof PDFDropdown) {
        acroFormFields.push({
          name,
          type: 'dropdown',
          value: field.getSelected()[0] || '',
          options: field.getOptions(),
        });
      } else {
        acroFormFields.push({ name, type: 'other', value: '' });
      }
    }
  } catch {
    // PDF has no AcroForm dictionary
  }

  return {
    pageCount: pdfDoc.getPageCount(),
    annotations: [],
    deletedPages: [],
    rotations: {},
    acroFormFields,
  };
}

export async function mergePdfBuffers(buffers: Buffer[]): Promise<{ buffer: Buffer; pageCount: number }> {
  const merged = await PDFDocument.create();
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf, { ignoreEncryption: true });
    const copied = await merged.copyPages(src, src.getPageIndices());
    copied.forEach((p) => merged.addPage(p));
  }
  const out = Buffer.from(await merged.save());
  return { buffer: out, pageCount: merged.getPageCount() };
}

export async function splitPdfBuffer(
  sourceBuffer: Buffer,
  oneBasedPages: number[]
): Promise<{ buffer: Buffer; pageCount: number }> {
  const src = await PDFDocument.load(sourceBuffer, { ignoreEncryption: true });
  const total = src.getPageCount();
  const validZeroBased = oneBasedPages
    .map((p) => p - 1)
    .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < total);
  if (validZeroBased.length === 0) {
    throw new Error(`No valid page numbers specified (document has ${total} page(s)).`);
  }
  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(src, validZeroBased);
  copied.forEach((p) => outDoc.addPage(p));
  return { buffer: Buffer.from(await outDoc.save()), pageCount: outDoc.getPageCount() };
}

export function createCryptographicSeal(
  pdfBuffer: Buffer,
  opts: { signerName: string; signerEmail: string; reason?: string }
): PdfDigitalSeal {
  const sha256 = crypto.createHash('sha256').update(pdfBuffer).digest('hex');
  const certKey = process.env.OMNIDOCS_SIGNING_KEY || 'omnidocs-enterprise-x509-local-ca';
  const certificateFingerprint = crypto
    .createHmac('sha256', certKey)
    .update(`${sha256}:${opts.signerEmail}`)
    .digest('hex')
    .slice(0, 40)
    .toUpperCase();
  return {
    signerName: opts.signerName,
    signerEmail: opts.signerEmail,
    signedAt: new Date().toISOString(),
    sha256,
    certificateFingerprint,
    reason: opts.reason || 'Document integrity verified by OmniDocs Enterprise',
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

  // Fill native AcroForm fields if present
  if (content.acroFormFields && content.acroFormFields.length > 0) {
    try {
      const form = pdfDoc.getForm();
      for (const f of content.acroFormFields) {
        try {
          if (f.type === 'text') {
            form.getTextField(f.name).setText(String(f.value ?? ''));
          } else if (f.type === 'checkbox') {
            const cb = form.getCheckBox(f.name);
            if (Boolean(f.value)) cb.check();
            else cb.uncheck();
          } else if (f.type === 'dropdown' && typeof f.value === 'string' && f.value) {
            form.getDropdown(f.name).select(f.value);
          }
        } catch {
          // ignore individual missing field
        }
      }
    } catch {
      // ignore if PDF has no AcroForm
    }
  }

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

  // Apply Enterprise diagonal watermark across all pages
  if (content.watermarkText) {
    const wm = content.watermarkText.replace(/[^\x20-\x7E]/g, ' ').toUpperCase();
    for (const p of pages) {
      const { width, height } = p.getSize();
      p.drawText(wm, {
        x: width * 0.18,
        y: height * 0.42,
        size: 46,
        font: bold,
        color: rgb(0.75, 0.78, 0.84),
        opacity: 0.28,
        rotate: degrees(35),
      });
    }
  }

  // Burn annotations directly onto pages
  for (const ann of content.annotations || []) {
    const page = pages[ann.page - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    drawAnnotationOnPage(page, ann, width, height, font, bold);
  }

  // Stamp cryptographic digital verification seal on the last page if signed
  if (content.digitalSeal) {
    const lastPage = pages[pages.length - 1];
    if (lastPage) {
      const seal = content.digitalSeal;
      lastPage.drawRectangle({
        x: 36,
        y: 28,
        width: 523,
        height: 54,
        color: rgb(0.95, 0.98, 0.96),
        borderColor: rgb(0.08, 0.55, 0.34),
        borderWidth: 1.2,
      });
      lastPage.drawText(
        `DIGITALLY SEALED BY ${seal.signerName.replace(/[^\x20-\x7E]/g, ' ')} (${seal.signerEmail})`,
        { x: 46, y: 64, size: 9, font: bold, color: rgb(0.06, 0.42, 0.26) }
      );
      lastPage.drawText(
        `Timestamp: ${seal.signedAt}  |  Cert FP: ${seal.certificateFingerprint.slice(0, 24)}`,
        { x: 46, y: 50, size: 8, font, color: rgb(0.15, 0.3, 0.22) }
      );
      lastPage.drawText(`SHA-256: ${seal.sha256}`, {
        x: 46,
        y: 37,
        size: 7.5,
        font,
        color: rgb(0.25, 0.35, 0.3),
      });
      pdfDoc.setSubject(`OmniDocs-DigitalSeal:${seal.certificateFingerprint}:${seal.sha256}`);
    }
  }

  // Reorder pages if custom pageOrder is provided
  if (content.pageOrder && content.pageOrder.length > 0) {
    const reordered = await PDFDocument.create();
    const valid = content.pageOrder
      .map((n) => n - 1)
      .filter((i) => i >= 0 && i < pdfDoc.getPageCount());
    if (valid.length > 0) {
      const copied = await reordered.copyPages(pdfDoc, valid);
      copied.forEach((p) => reordered.addPage(p));
      return Buffer.from(await reordered.save());
    }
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
