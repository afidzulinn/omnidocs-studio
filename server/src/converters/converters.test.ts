import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultWordContent,
  exportWordToDocx,
  exportWordToMarkdown,
  exportWordToPdf,
  importWordBuffer,
} from './wordConverter.js';
import {
  createDefaultCellContent,
  exportCellToCsv,
  exportCellToXlsx,
  importCellBuffer,
} from './cellConverter.js';
import {
  createDefaultSlideContent,
  exportSlideToPdf,
  exportSlideToPptx,
  importSlideBuffer,
} from './slideConverter.js';
import {
  createDefaultPdfBuffer,
  flattenPdfWithAnnotations,
  inspectPdfBuffer,
} from './pdfConverter.js';

test('Word round-trip: HTML -> DOCX -> HTML + PDF', async () => {
  const word = createDefaultWordContent('Roundtrip Spec');
  const docxBuf = await exportWordToDocx(word);
  assert.ok(docxBuf.length > 500, 'DOCX buffer should be non-trivial');
  assert.equal(docxBuf.subarray(0, 2).toString('utf8'), 'PK', 'DOCX must be a valid ZIP/OOXML archive');

  const imported = await importWordBuffer(docxBuf, 'docx', 'Roundtrip Spec');
  assert.match(imported.html, /Roundtrip Spec/);

  const md = exportWordToMarkdown(word);
  assert.match(md, /# Roundtrip Spec/);

  const pdfBuf = await exportWordToPdf(word, 'Roundtrip Spec');
  assert.equal(pdfBuf.subarray(0, 4).toString('utf8'), '%PDF', 'PDF export must start with %PDF');
});

test('Spreadsheet round-trip: Sheet -> XLSX -> Sheet + CSV', async () => {
  const cell = createDefaultCellContent('Sales Q4');
  const xlsxBuf = await exportCellToXlsx(cell);
  assert.equal(xlsxBuf.subarray(0, 2).toString('utf8'), 'PK', 'XLSX must be a valid ZIP/OOXML archive');

  const reimported = await importCellBuffer(xlsxBuf, 'xlsx');
  assert.equal(reimported.sheets.length, 1);
  assert.equal(reimported.sheets[0].cells.A1?.raw, 'Sales Q4');
  assert.equal(reimported.sheets[0].cells.E4?.raw, '=SUM(B4:D4)');

  const csv = exportCellToCsv(cell);
  assert.match(csv, /Infrastructure,1200,1350,1420,=SUM\(B4:D4\)/);
});

test('Presentation round-trip: Slides -> PPTX -> Slides + PDF', async () => {
  const deck = createDefaultSlideContent('Launch Deck');
  const pptxBuf = await exportSlideToPptx(deck, 'Launch Deck');
  assert.equal(pptxBuf.subarray(0, 2).toString('utf8'), 'PK', 'PPTX must be a valid ZIP/OOXML archive');

  const reimported = await importSlideBuffer(pptxBuf, 'pptx');
  assert.equal(reimported.slides.length, 2);
  const slide1Text = reimported.slides[0].elements.map((e) => e.text).join(' ');
  assert.match(slide1Text, /Launch Deck/);

  const pdfBuf = await exportSlideToPdf(deck, 'Launch Deck');
  assert.equal(pdfBuf.subarray(0, 4).toString('utf8'), '%PDF');
});

test('PDF creation, inspection, and annotation flattening', async () => {
  const { buffer, content } = await createDefaultPdfBuffer('Signed Memo');
  assert.equal(buffer.subarray(0, 4).toString('utf8'), '%PDF');

  const inspected = await inspectPdfBuffer(buffer);
  assert.equal(inspected.pageCount, 1);

  content.annotations.push(
    { id: 'a1', page: 1, type: 'highlight', x: 0.1, y: 0.2, w: 0.3, h: 0.04, color: '#fde047' },
    { id: 'a2', page: 1, type: 'text', x: 0.1, y: 0.3, text: 'Approved', color: '#1d4ed8', fontSize: 14 },
    { id: 'a3', page: 1, type: 'redact', x: 0.1, y: 0.4, w: 0.25, h: 0.03 }
  );
  const flattened = await flattenPdfWithAnnotations(buffer, content);
  assert.equal(flattened.subarray(0, 4).toString('utf8'), '%PDF');
  assert.ok(flattened.length >= buffer.length);
});
