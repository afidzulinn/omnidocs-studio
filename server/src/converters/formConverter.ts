import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { FormContent } from '../types.js';

export function createDefaultFormContent(title = 'Client Onboarding Form'): FormContent {
  return {
    description: 'Fill out this interactive form. Responses are automatically logged and exportable to CSV, XLSX, and PDF.',
    fields: [
      { id: 'f_name', label: 'Full Name', type: 'text', required: true, placeholder: 'Jane Doe' },
      { id: 'f_email', label: 'Work Email', type: 'email', required: true, placeholder: 'jane@company.com' },
      {
        id: 'f_dept',
        label: 'Department',
        type: 'select',
        required: true,
        options: ['Engineering', 'Product', 'Operations', 'Finance', 'Legal'],
      },
      { id: 'f_date', label: 'Requested Start Date', type: 'date', required: false },
      { id: 'f_notes', label: 'Project Scope / Notes', type: 'textarea', placeholder: 'Describe deliverables or requirements...' },
      { id: 'f_agree', label: 'I confirm all submitted information is accurate', type: 'checkbox', required: true },
      { id: 'f_sign', label: 'Digital Signature (Type Full Name)', type: 'signature', required: true, placeholder: 'Jane Doe' },
    ],
    submissions: [
      {
        id: 'sub-sample-1',
        submittedBy: 'Alex Rivera',
        submittedAt: new Date().toISOString(),
        answers: {
          f_name: 'Alex Rivera',
          f_email: 'alex@devxlabs.io',
          f_dept: 'Engineering',
          f_date: new Date().toISOString().slice(0, 10),
          f_notes: `Initial test entry for ${title}`,
          f_agree: true,
          f_sign: 'Alex Rivera',
        },
      },
    ],
  };
}

export function exportFormResponsesToCsv(content: FormContent): string {
  const headers = ['Submission ID', 'Submitted By', 'Submitted At', ...content.fields.map((f) => f.label)];
  const escape = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [headers.map(escape).join(',')];
  for (const sub of content.submissions) {
    const vals = [
      sub.id,
      sub.submittedBy,
      sub.submittedAt,
      ...content.fields.map((f) => sub.answers[f.id] ?? ''),
    ];
    rows.push(vals.map(escape).join(','));
  }
  return rows.join('\n');
}

export async function exportFormResponsesToXlsx(content: FormContent, title: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(title.slice(0, 31) || 'Responses');
  ws.addRow(['Submission ID', 'Submitted By', 'Submitted At', ...content.fields.map((f) => f.label)]);
  ws.getRow(1).font = { bold: true };
  for (const sub of content.submissions) {
    ws.addRow([
      sub.id,
      sub.submittedBy,
      sub.submittedAt,
      ...content.fields.map((f) => String(sub.answers[f.id] ?? '')),
    ]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function exportFormToPdf(content: FormContent, title: string): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const page = pdfDoc.addPage([595, 842]);
  let y = 790;
  page.drawText(title.replace(/[^\x20-\x7E]/g, ' '), { x: 48, y, size: 20, font: bold, color: rgb(0.08, 0.12, 0.2) });
  y -= 24;
  page.drawText((content.description || '').replace(/[^\x20-\x7E]/g, ' ').slice(0, 95), {
    x: 48,
    y,
    size: 10,
    font,
    color: rgb(0.35, 0.4, 0.5),
  });
  y -= 32;

  for (const field of content.fields) {
    if (y < 90) break;
    page.drawText(`${field.label}${field.required ? ' *' : ''} (${field.type})`.replace(/[^\x20-\x7E]/g, ' '), {
      x: 48,
      y,
      size: 11,
      font: bold,
      color: rgb(0.12, 0.16, 0.24),
    });
    y -= 24;
    const boxH = field.type === 'textarea' ? 42 : 20;
    page.drawRectangle({
      x: 48,
      y: y - boxH + 14,
      width: 495,
      height: boxH,
      borderColor: rgb(0.7, 0.75, 0.82),
      borderWidth: 1,
      color: rgb(0.98, 0.99, 1),
    });
    y -= boxH + 10;
  }

  page.drawText(`Total logged submissions: ${content.submissions.length}`, {
    x: 48,
    y: 36,
    size: 9,
    font,
    color: rgb(0.45, 0.5, 0.58),
  });

  pdfDoc.setTitle(title);
  return Buffer.from(await pdfDoc.save());
}
