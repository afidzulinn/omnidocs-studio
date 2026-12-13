import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { CellContent, CellData, SheetTab } from '../types.js';

export function colIndexToLetter(index: number): string {
  let letter = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

export function letterToColIndex(col: string): number {
  let idx = 0;
  const upper = col.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

export function createDefaultCellContent(title = 'Budget & Tracker'): CellContent {
  const sheet1: SheetTab = {
    id: 'sheet-1',
    name: 'Overview',
    rows: 40,
    cols: 16,
    colWidths: { 0: 180, 1: 110, 2: 110, 3: 110, 4: 120 },
    cells: {
      A1: { raw: title, style: { bold: true, fontSize: 14, color: '#0f172a' } },
      A3: { raw: 'Item', style: { bold: true, bg: '#e2e8f0' } },
      B3: { raw: 'Q1', style: { bold: true, bg: '#e2e8f0', align: 'right' } },
      C3: { raw: 'Q2', style: { bold: true, bg: '#e2e8f0', align: 'right' } },
      D3: { raw: 'Q3', style: { bold: true, bg: '#e2e8f0', align: 'right' } },
      E3: { raw: 'Total', style: { bold: true, bg: '#dbeafe', align: 'right' } },
      A4: { raw: 'Infrastructure' },
      B4: { raw: '1200', style: { format: 'currency', align: 'right' } },
      C4: { raw: '1350', style: { format: 'currency', align: 'right' } },
      D4: { raw: '1420', style: { format: 'currency', align: 'right' } },
      E4: { raw: '=SUM(B4:D4)', style: { bold: true, format: 'currency', align: 'right' } },
      A5: { raw: 'Design & Research' },
      B5: { raw: '850', style: { format: 'currency', align: 'right' } },
      C5: { raw: '920', style: { format: 'currency', align: 'right' } },
      D5: { raw: '1100', style: { format: 'currency', align: 'right' } },
      E5: { raw: '=SUM(B5:D5)', style: { bold: true, format: 'currency', align: 'right' } },
      A6: { raw: 'Engineering' },
      B6: { raw: '3200', style: { format: 'currency', align: 'right' } },
      C6: { raw: '3400', style: { format: 'currency', align: 'right' } },
      D6: { raw: '3650', style: { format: 'currency', align: 'right' } },
      E6: { raw: '=SUM(B6:D6)', style: { bold: true, format: 'currency', align: 'right' } },
      A7: { raw: 'Grand Total', style: { bold: true, bg: '#f1f5f9' } },
      B7: { raw: '=SUM(B4:B6)', style: { bold: true, bg: '#f1f5f9', format: 'currency', align: 'right' } },
      C7: { raw: '=SUM(C4:C6)', style: { bold: true, bg: '#f1f5f9', format: 'currency', align: 'right' } },
      D7: { raw: '=SUM(D4:D6)', style: { bold: true, bg: '#f1f5f9', format: 'currency', align: 'right' } },
      E7: { raw: '=SUM(E4:E6)', style: { bold: true, bg: '#bfdbfe', format: 'currency', align: 'right' } },
      A9: { raw: 'Average / Quarter', style: { italic: true, color: '#475569' } },
      B9: { raw: '=AVERAGE(B4:B6)', style: { format: 'currency', align: 'right' } },
      C9: { raw: '=AVERAGE(C4:C6)', style: { format: 'currency', align: 'right' } },
      D9: { raw: '=AVERAGE(D4:D6)', style: { format: 'currency', align: 'right' } },
      E9: { raw: '=AVERAGE(E4:E6)', style: { bold: true, format: 'currency', align: 'right' } },
    },
  };
  return { sheets: [sheet1], activeSheetId: sheet1.id };
}

function parseDelimitedText(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(current);
      current = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(current);
      rows.push(row);
      row = [];
      current = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(current);
      rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.length > 0 || row.length > 0) {
    row.push(current);
    rows.push(row);
  }
  return rows;
}

export async function importCellBuffer(buffer: Buffer, ext: string): Promise<CellContent> {
  const lower = ext.toLowerCase();

  if (lower === 'csv' || lower === 'tsv') {
    const delimiter = lower === 'tsv' ? '\t' : ',';
    const matrix = parseDelimitedText(buffer.toString('utf8'), delimiter);
    const cells: Record<string, CellData> = {};
    let maxCol = 12;
    matrix.forEach((r, rIdx) => {
      if (r.length > maxCol) maxCol = r.length;
      r.forEach((val, cIdx) => {
        if (val !== '') {
          const ref = `${colIndexToLetter(cIdx)}${rIdx + 1}`;
          cells[ref] = {
            raw: val,
            style: rIdx === 0 ? { bold: true, bg: '#f1f5f9' } : undefined,
          };
        }
      });
    });
    const sheet: SheetTab = {
      id: 'sheet-1',
      name: lower.toUpperCase() + ' Import',
      rows: Math.max(40, matrix.length + 10),
      cols: Math.max(16, maxCol + 4),
      colWidths: {},
      cells,
    };
    return { sheets: [sheet], activeSheetId: sheet.id };
  }

  if (lower === 'json') {
    try {
      const parsed = JSON.parse(buffer.toString('utf8'));
      if (parsed && Array.isArray(parsed.sheets)) {
        return parsed as CellContent;
      }
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const keys = Array.from(
        new Set(arr.flatMap((item) => (item && typeof item === 'object' ? Object.keys(item) : ['value'])))
      );
      const cells: Record<string, CellData> = {};
      keys.forEach((k, cIdx) => {
        cells[`${colIndexToLetter(cIdx)}1`] = { raw: k, style: { bold: true, bg: '#e2e8f0' } };
      });
      arr.forEach((item, rIdx) => {
        keys.forEach((k, cIdx) => {
          const v = item && typeof item === 'object' ? (item as Record<string, unknown>)[k] : item;
          if (v !== undefined && v !== null) {
            cells[`${colIndexToLetter(cIdx)}${rIdx + 2}`] = { raw: String(v) };
          }
        });
      });
      const sheet: SheetTab = {
        id: 'sheet-1',
        name: 'JSON Data',
        rows: Math.max(40, arr.length + 10),
        cols: Math.max(16, keys.length + 4),
        colWidths: {},
        cells,
      };
      return { sheets: [sheet], activeSheetId: sheet.id };
    } catch {
      return createDefaultCellContent('Imported JSON');
    }
  }

  // Real .xlsx import using ExcelJS
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const sheets: SheetTab[] = [];

  wb.eachSheet((ws, sheetId) => {
    const cells: Record<string, CellData> = {};
    const colWidths: Record<number, number> = {};
    ws.columns?.forEach((col, i) => {
      if (col.width) colWidths[i] = Math.round(col.width * 7.5);
    });

    ws.eachRow((row, rowNumber) => {
      row.eachCell((cell, colNumber) => {
        const ref = `${colIndexToLetter(colNumber - 1)}${rowNumber}`;
        let raw = '';
        const val = cell.value;
        if (val !== null && val !== undefined) {
          if (typeof val === 'object' && 'formula' in val && val.formula) {
            raw = val.formula.startsWith('=') ? val.formula : `=${val.formula}`;
          } else if (typeof val === 'object' && 'richText' in val && Array.isArray(val.richText)) {
            raw = val.richText.map((r) => r.text).join('');
          } else if (typeof val === 'object' && 'text' in val && typeof val.text === 'string') {
            raw = val.text;
          } else if (val instanceof Date) {
            raw = val.toISOString().slice(0, 10);
          } else {
            raw = String(val);
          }
        }

        const style: CellData['style'] = {};
        if (cell.font?.bold) style.bold = true;
        if (cell.font?.italic) style.italic = true;
        if (cell.font?.underline) style.underline = true;
        if (cell.font?.color?.argb && cell.font.color.argb.length === 8) {
          style.color = `#${cell.font.color.argb.slice(2)}`;
        }
        if (cell.fill && cell.fill.type === 'pattern' && cell.fill.fgColor?.argb && cell.fill.fgColor.argb.length === 8) {
          style.bg = `#${cell.fill.fgColor.argb.slice(2)}`;
        }
        if (cell.alignment?.horizontal === 'center' || cell.alignment?.horizontal === 'right' || cell.alignment?.horizontal === 'left') {
          style.align = cell.alignment.horizontal;
        }
        if (cell.numFmt?.includes('%')) style.format = 'percent';
        else if (cell.numFmt?.includes('$') || cell.numFmt?.includes('Rp')) style.format = 'currency';

        cells[ref] = { raw, style: Object.keys(style).length ? style : undefined };
      });
    });

    sheets.push({
      id: `sheet-${sheetId}`,
      name: ws.name || `Sheet ${sheetId}`,
      rows: Math.max(40, ws.rowCount + 10),
      cols: Math.max(16, ws.columnCount + 4),
      colWidths,
      cells,
    });
  });

  if (sheets.length === 0) return createDefaultCellContent('Workbook');
  return { sheets, activeSheetId: sheets[0].id };
}

export async function exportCellToXlsx(content: CellContent): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'OmniDocs Studio';
  wb.created = new Date();

  for (const sheet of content.sheets) {
    const ws = wb.addWorksheet(sheet.name.slice(0, 31) || 'Sheet');
    Object.entries(sheet.colWidths || {}).forEach(([colIdx, px]) => {
      const col = ws.getColumn(Number(colIdx) + 1);
      col.width = Math.max(8, Math.round(px / 7.5));
    });

    for (const [ref, cellData] of Object.entries(sheet.cells)) {
      if (!cellData || (cellData.raw === '' && !cellData.style)) continue;
      const cell = ws.getCell(ref);
      const raw = cellData.raw.trim();

      if (raw.startsWith('=')) {
        cell.value = { formula: raw.slice(1) };
      } else if (raw !== '' && !Number.isNaN(Number(raw))) {
        cell.value = Number(raw);
      } else {
        cell.value = cellData.raw;
      }

      if (cellData.style) {
        cell.font = {
          bold: cellData.style.bold,
          italic: cellData.style.italic,
          underline: cellData.style.underline,
          size: cellData.style.fontSize || 11,
          color: cellData.style.color ? { argb: `FF${cellData.style.color.replace('#', '')}` } : undefined,
        };
        if (cellData.style.bg) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: `FF${cellData.style.bg.replace('#', '')}` },
          };
        }
        if (cellData.style.align) {
          cell.alignment = { horizontal: cellData.style.align };
        }
        if (cellData.style.format === 'currency') cell.numFmt = '$#,##0.00';
        else if (cellData.style.format === 'percent') cell.numFmt = '0.0%';
        else if (cellData.style.format === 'number') cell.numFmt = '#,##0.00';
      }
    }
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function exportCellToCsv(content: CellContent): string {
  const active = content.sheets.find((s) => s.id === content.activeSheetId) || content.sheets[0];
  if (!active) return '';

  let maxR = 0;
  let maxC = 0;
  for (const ref of Object.keys(active.cells)) {
    const m = ref.match(/^([A-Z]+)(\d+)$/);
    if (!m) continue;
    maxC = Math.max(maxC, letterToColIndex(m[1]));
    maxR = Math.max(maxR, Number(m[2]));
  }

  const lines: string[] = [];
  for (let r = 1; r <= maxR; r++) {
    const cols: string[] = [];
    for (let c = 0; c <= maxC; c++) {
      const val = active.cells[`${colIndexToLetter(c)}${r}`]?.raw ?? '';
      const escaped = /[",\r\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
      cols.push(escaped);
    }
    lines.push(cols.join(','));
  }
  return lines.join('\n');
}

export async function exportCellToPdf(content: CellContent, title: string): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const active = content.sheets.find((s) => s.id === content.activeSheetId) || content.sheets[0];
  const page = pdfDoc.addPage([842, 595]);
  page.drawText(`${title} — ${active?.name || 'Sheet1'}`.replace(/[^\x20-\x7E]/g, ' '), {
    x: 36,
    y: 558,
    size: 14,
    font: bold,
    color: rgb(0.08, 0.12, 0.2),
  });

  if (active) {
    let maxR = 1;
    let maxC = 0;
    for (const ref of Object.keys(active.cells)) {
      const m = ref.match(/^([A-Z]+)(\d+)$/);
      if (!m) continue;
      maxC = Math.max(maxC, Math.min(9, letterToColIndex(m[1])));
      maxR = Math.max(maxR, Math.min(24, Number(m[2])));
    }

    const colW = Math.floor(770 / Math.max(1, maxC + 1));
    const rowH = 20;
    const startY = 528;

    for (let r = 1; r <= maxR; r++) {
      const y = startY - (r - 1) * rowH;
      for (let c = 0; c <= maxC; c++) {
        const x = 36 + c * colW;
        const cell = active.cells[`${colIndexToLetter(c)}${r}`];
        page.drawRectangle({
          x,
          y: y - rowH + 4,
          width: colW,
          height: rowH,
          borderWidth: 0.5,
          borderColor: rgb(0.8, 0.84, 0.88),
          color: cell?.style?.bg ? rgb(0.94, 0.96, 0.98) : undefined,
        });
        if (cell?.raw) {
          const safe = cell.raw.replace(/[^\x20-\x7E]/g, ' ').slice(0, Math.floor(colW / 5.5));
          page.drawText(safe, {
            x: x + 4,
            y: y - 10,
            size: 9,
            font: cell.style?.bold ? bold : font,
            color: rgb(0.1, 0.14, 0.2),
          });
        }
      }
    }
  }

  return Buffer.from(await pdfDoc.save());
}
