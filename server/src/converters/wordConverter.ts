import mammoth from 'mammoth';
import { marked } from 'marked';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  ImageRun,
  HeadingLevel,
  AlignmentType,
  Table,
  TableRow,
  TableCell,
  WidthType,
  Header,
  Footer,
  PageNumber,
  BorderStyle,
} from 'docx';
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import type { WordContent } from '../types.js';

export function createDefaultWordContent(title = 'Untitled Document'): WordContent {
  return {
    html: `<h1>${escapeHtml(title)}</h1><p>Start writing your document here. Use the ribbon toolbar above to format text, add headings, tables, checklists, links, and images, or export to <strong>DOCX</strong>, <strong>PDF</strong>, <strong>HTML</strong>, <strong>Markdown</strong>, and <strong>TXT</strong>.</p><h2>Key Highlights</h2><ul><li>Clean-room, self-hosted browser editor with real OOXML (.docx) import &amp; export</li><li>Page layout controls (A4 / Letter / Legal, margins, headers &amp; footers)</li><li>Comments, version history, and instant file conversion</li></ul>`,
    pageSize: 'A4',
    orientation: 'portrait',
    margins: { top: 24, right: 24, bottom: 24, left: 24 },
    headerText: title,
    footerText: 'Created with OmniDocs Studio',
    showPageNumbers: true,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function stripRtf(rtf: string): string {
  return rtf
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\tab/g, '\t')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

export async function importWordBuffer(buffer: Buffer, ext: string, title: string): Promise<WordContent> {
  const lower = ext.toLowerCase();
  let html = '';

  if (lower === 'docx') {
    const res = await mammoth.convertToHtml({ buffer });
    html = res.value || '<p></p>';
  } else if (lower === 'md' || lower === 'markdown') {
    html = await marked.parse(buffer.toString('utf8'));
  } else if (lower === 'html' || lower === 'htm') {
    const raw = buffer.toString('utf8');
    const bodyMatch = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    html = bodyMatch ? bodyMatch[1] : raw;
  } else if (lower === 'rtf') {
    const plain = stripRtf(buffer.toString('utf8'));
    html = plain
      .split(/\r?\n\r?\n/)
      .map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br/>')}</p>`)
      .join('');
  } else {
    const plain = buffer.toString('utf8');
    html = plain
      .split(/\r?\n\r?\n/)
      .map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br/>')}</p>`)
      .join('');
  }

  return {
    html: html || '<p></p>',
    pageSize: 'A4',
    orientation: 'portrait',
    margins: { top: 24, right: 24, bottom: 24, left: 24 },
    headerText: title,
    footerText: '',
    showPageNumbers: true,
  };
}

function decodeEntities(str: string): string {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
}

function parseInlineRuns(html: string): TextRun[] {
  const runs: TextRun[] = [];
  const tokenRegex = /<(strong|b|em|i|u|s|code|mark|span)([^>]*)>([\s\S]*?)<\/\1>|([^<]+)/gi;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(html)) !== null) {
    if (match[4]) {
      const txt = decodeEntities(match[4]);
      if (txt) runs.push(new TextRun({ text: txt }));
    } else {
      const tag = match[1].toLowerCase();
      const attrs = match[2] || '';
      const innerText = stripTags(match[3]);
      if (!innerText) continue;

      const colorMatch = attrs.match(/color:\s*#([0-9a-fA-F]{6})/i);
      runs.push(
        new TextRun({
          text: innerText,
          bold: tag === 'strong' || tag === 'b',
          italics: tag === 'em' || tag === 'i',
          underline: tag === 'u' ? {} : undefined,
          strike: tag === 's',
          font: tag === 'code' ? 'Courier New' : undefined,
          color: colorMatch ? colorMatch[1] : undefined,
          highlight: tag === 'mark' ? 'yellow' : undefined,
        })
      );
    }
  }

  return runs.length > 0 ? runs : [new TextRun({ text: stripTags(html) })];
}

function parseAlign(attrs: string): (typeof AlignmentType)[keyof typeof AlignmentType] | undefined {
  if (/text-align:\s*center/i.test(attrs)) return AlignmentType.CENTER;
  if (/text-align:\s*right/i.test(attrs)) return AlignmentType.RIGHT;
  if (/text-align:\s*justify/i.test(attrs)) return AlignmentType.JUSTIFIED;
  return undefined;
}

export async function exportWordToDocx(content: WordContent): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [];
  const blockRegex = /<(h1|h2|h3|h4|p|blockquote|pre|ul|ol|table)([^>]*)>([\s\S]*?)<\/\1>|<img([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;

  const tryCreateImageParagraph = (attrs: string): Paragraph | null => {
    const srcMatch = attrs.match(/src=["'](data:image\/(png|jpeg|jpg|gif);base64,([^"']+))["']/i);
    if (!srcMatch) return null;
    try {
      const imgType = srcMatch[2].toLowerCase() === 'jpeg' ? 'jpg' : (srcMatch[2].toLowerCase() as 'png' | 'jpg' | 'gif');
      const data = Buffer.from(srcMatch[3], 'base64');
      return new Paragraph({
        children: [
          new ImageRun({
            type: imgType,
            data,
            transformation: { width: 420, height: 240 },
          }),
        ],
        spacing: { before: 120, after: 120 },
      });
    } catch {
      return null;
    }
  };

  while ((match = blockRegex.exec(content.html)) !== null) {
    if (match[4] !== undefined) {
      const imgPara = tryCreateImageParagraph(match[4]);
      if (imgPara) children.push(imgPara);
      continue;
    }
    const tag = match[1].toLowerCase();
    const attrs = match[2] || '';
    const inner = match[3] || '';
    const alignment = parseAlign(attrs);

    // Check for embedded base64 images nested inside <p>
    if (tag === 'p' && /<img[^>]+src=["']data:image\//i.test(inner)) {
      const imgTag = inner.match(/<img([^>]*?)\/?>/i);
      if (imgTag) {
        const imgPara = tryCreateImageParagraph(imgTag[1]);
        if (imgPara) children.push(imgPara);
      }
      if (!stripTags(inner).trim()) continue;
    }

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const levelMap = {
        h1: HeadingLevel.HEADING_1,
        h2: HeadingLevel.HEADING_2,
        h3: HeadingLevel.HEADING_3,
        h4: HeadingLevel.HEADING_4,
      };
      children.push(
        new Paragraph({
          heading: levelMap[tag],
          alignment,
          children: parseInlineRuns(inner),
          spacing: { before: 240, after: 120 },
        })
      );
    } else if (tag === 'ul' || tag === 'ol') {
      const liRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
      let liMatch: RegExpExecArray | null;
      let idx = 1;
      while ((liMatch = liRegex.exec(inner)) !== null) {
        const prefix = tag === 'ol' ? `${idx++}. ` : '';
        children.push(
          new Paragraph({
            bullet: tag === 'ul' ? { level: 0 } : undefined,
            children: prefix
              ? [new TextRun({ text: prefix }), ...parseInlineRuns(liMatch[1])]
              : parseInlineRuns(liMatch[1]),
            spacing: { after: 80 },
          })
        );
      }
    } else if (tag === 'table') {
      const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      const rows: TableRow[] = [];
      let trMatch: RegExpExecArray | null;
      while ((trMatch = trRegex.exec(inner)) !== null) {
        const cellRegex = /<(td|th)[^>]*>([\s\S]*?)<\/\1>/gi;
        const cells: TableCell[] = [];
        let cMatch: RegExpExecArray | null;
        while ((cMatch = cellRegex.exec(trMatch[1])) !== null) {
          const isHeader = cMatch[1].toLowerCase() === 'th';
          cells.push(
            new TableCell({
              shading: isHeader ? { fill: 'EEF2F7' } : undefined,
              children: [
                new Paragraph({
                  children: isHeader
                    ? [new TextRun({ text: stripTags(cMatch[2]), bold: true })]
                    : parseInlineRuns(cMatch[2]),
                }),
              ],
            })
          );
        }
        if (cells.length > 0) rows.push(new TableRow({ children: cells }));
      }
      if (rows.length > 0) {
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows,
          })
        );
      }
    } else if (tag === 'blockquote') {
      children.push(
        new Paragraph({
          indent: { left: 720 },
          border: {
            left: { style: BorderStyle.SINGLE, size: 12, color: '3B82F6', space: 10 },
          },
          children: parseInlineRuns(inner),
          spacing: { before: 120, after: 120 },
        })
      );
    } else if (tag === 'pre') {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: stripTags(inner), font: 'Courier New', size: 20 })],
          spacing: { before: 120, after: 120 },
        })
      );
    } else {
      children.push(
        new Paragraph({
          alignment,
          children: parseInlineRuns(inner),
          spacing: { after: 140 },
        })
      );
    }
  }

  if (content.footnotes && content.footnotes.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_3,
        children: [new TextRun({ text: 'Footnotes', bold: true })],
        spacing: { before: 320, after: 100 },
      })
    );
    content.footnotes.forEach((fn, i) => {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `[${i + 1}] ${fn.text}`, size: 18, color: '475569' })],
          spacing: { after: 60 },
        })
      );
    });
  }

  if (children.length === 0) {
    children.push(new Paragraph({ children: [new TextRun({ text: stripTags(content.html) || ' ' })] }));
  }

  const mmToTwip = (mm: number) => Math.round(mm * 56.6929);

  const doc = new Document({
    sections: [
      {
        properties: {
          column:
            content.columns && content.columns > 1
              ? { count: content.columns, space: 708, equalWidth: true }
              : undefined,
          page: {
            margin: {
              top: mmToTwip(content.margins.top),
              right: mmToTwip(content.margins.right),
              bottom: mmToTwip(content.margins.bottom),
              left: mmToTwip(content.margins.left),
            },
          },
        },
        headers: content.headerText
          ? {
              default: new Header({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [new TextRun({ text: content.headerText, color: '64748B', size: 18 })],
                  }),
                ],
              }),
            }
          : undefined,
        footers:
          content.footerText || content.showPageNumbers
            ? {
                default: new Footer({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        ...(content.footerText
                          ? [new TextRun({ text: `${content.footerText}  •  `, color: '64748B', size: 18 })]
                          : []),
                        ...(content.showPageNumbers
                          ? [new TextRun({ children: ['Page ', PageNumber.CURRENT], color: '64748B', size: 18 })]
                          : []),
                      ],
                    }),
                  ],
                }),
              }
            : undefined,
        children,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

export function exportWordToHtml(content: WordContent, title: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: Inter, Segoe UI, system-ui, sans-serif; max-width: 780px; margin: 40px auto; line-height: 1.65; color: #0f172a; padding: 0 24px; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
  blockquote { border-left: 4px solid #3b82f6; margin: 16px 0; padding-left: 16px; color: #334155; }
  pre { background: #0f172a; color: #f8fafc; padding: 14px; border-radius: 6px; overflow-x: auto; }
</style>
</head>
<body>
${content.html}
</body>
</html>`;
}

export function exportWordToMarkdown(content: WordContent): string {
  return content.html
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, t) => `# ${stripTags(t)}\n\n`)
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, t) => `## ${stripTags(t)}\n\n`)
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, t) => `### ${stripTags(t)}\n\n`)
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**')
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `- ${stripTags(t)}\n`)
    .replace(/<\/(ul|ol)>/gi, '\n')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, t) => `${stripTags(t)}\n\n`)
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function exportWordToTxt(content: WordContent): string {
  return exportWordToMarkdown(content)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1');
}

export async function exportWordToPdf(content: WordContent, title: string): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = content.orientation === 'landscape' ? 842 : 595;
  const pageHeight = content.orientation === 'landscape' ? 595 : 842;
  const marginX = Math.max(36, Math.round(content.margins.left * 2.5));
  const marginTop = Math.max(48, Math.round(content.margins.top * 2.5));
  const marginBottom = Math.max(48, Math.round(content.margins.bottom * 2.5));
  const maxWidth = pageWidth - marginX * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - marginTop;

  const newPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    cursorY = pageHeight - marginTop;
  };

  const drawWrapped = (text: string, size: number, isBold: boolean, spacingAfter: number) => {
    const activeFont = isBold ? boldFont : font;
    const safeText = text.replace(/[^\x20-\x7E\n]/g, ' ');
    const paragraphs = safeText.split('\n');

    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (activeFont.widthOfTextAtSize(candidate, size) > maxWidth && line) {
          if (cursorY < marginBottom) newPage();
          page.drawText(line, { x: marginX, y: cursorY, size, font: activeFont, color: rgb(0.08, 0.1, 0.16) });
          cursorY -= size * 1.45;
          line = word;
        } else {
          line = candidate;
        }
      }
      if (line) {
        if (cursorY < marginBottom) newPage();
        page.drawText(line, { x: marginX, y: cursorY, size, font: activeFont, color: rgb(0.08, 0.1, 0.16) });
        cursorY -= size * 1.45;
      }
    }
    cursorY -= spacingAfter;
  };

  const md = exportWordToMarkdown(content);
  const lines = md.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      cursorY -= 6;
      continue;
    }
    if (line.startsWith('# ')) {
      drawWrapped(line.slice(2), 20, true, 10);
    } else if (line.startsWith('## ')) {
      drawWrapped(line.slice(3), 15, true, 8);
    } else if (line.startsWith('### ')) {
      drawWrapped(line.slice(4), 13, true, 6);
    } else {
      drawWrapped(line.replace(/\*\*/g, ''), 11, false, 4);
    }
  }

  // Stamp header, page numbers & enterprise watermark
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    if (content.watermarkText) {
      p.drawText(content.watermarkText.replace(/[^\x20-\x7E]/g, ' ').toUpperCase(), {
        x: pageWidth * 0.18,
        y: pageHeight * 0.42,
        size: 46,
        font: boldFont,
        color: rgb(0.75, 0.78, 0.84),
        opacity: 0.28,
        rotate: degrees(35),
      });
    }
    if (content.headerText) {
      p.drawText(content.headerText.replace(/[^\x20-\x7E]/g, ' '), {
        x: marginX,
        y: pageHeight - 28,
        size: 9,
        font,
        color: rgb(0.45, 0.5, 0.58),
      });
    }
    const footer = [content.footerText, content.showPageNumbers ? `Page ${idx + 1} / ${pages.length}` : '']
      .filter(Boolean)
      .join('   •   ');
    if (footer) {
      p.drawText(footer.replace(/[^\x20-\x7E]/g, ' '), {
        x: marginX,
        y: 22,
        size: 9,
        font,
        color: rgb(0.45, 0.5, 0.58),
      });
    }
  });

  pdfDoc.setTitle(title);
  return Buffer.from(await pdfDoc.save());
}
