import type {
  CellContent,
  DocumentType,
  FormContent,
  PdfContent,
  SlideContent,
  StudioContent,
  VersionDiffLine,
  WordContent,
} from './types.js';

/**
 * Converts any StudioContent into human-readable normalized lines for clean structural diffing.
 */
export function contentToReadableLines(type: DocumentType, content: StudioContent): string[] {
  if (type === 'word') {
    const wc = content as WordContent;
    const text = (wc.html || '')
      .replace(/<\/(p|h1|h2|h3|h4|li|tr|blockquote|div)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"');
    const header = [
      `[Page: ${wc.pageSize} ${wc.orientation}]`,
      ...(wc.headerText ? [`[Header: ${wc.headerText}]`] : []),
      ...(wc.footerText ? [`[Footer: ${wc.footerText}]`] : []),
    ];
    const body = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return [...header, ...body];
  }

  if (type === 'cell') {
    const cc = content as CellContent;
    const lines: string[] = [];
    for (const sheet of cc.sheets || []) {
      lines.push(`=== Sheet: ${sheet.name} ===`);
      const refs = Object.keys(sheet.cells || {}).sort();
      for (const ref of refs) {
        const cell = sheet.cells[ref];
        if (cell?.raw) lines.push(`${ref}: ${cell.raw}`);
      }
    }
    return lines;
  }

  if (type === 'slide') {
    const sc = content as SlideContent;
    const lines: string[] = [`[Theme: ${sc.theme}]`];
    (sc.slides || []).forEach((s, i) => {
      lines.push(`=== Slide ${i + 1}: ${s.title} (${s.background}) ===`);
      for (const el of s.elements || []) {
        const desc = el.type === 'text' ? `"${(el.text || '').replace(/\n/g, ' / ')}"` : `${el.type} (${el.w}x${el.h})`;
        lines.push(`  [${el.type}@${Math.round(el.x)},${Math.round(el.y)}] ${desc}`);
      }
      if (s.notes) lines.push(`  Notes: ${s.notes}`);
    });
    return lines;
  }

  if (type === 'form') {
    const fc = content as FormContent;
    const lines: string[] = [];
    if (fc.description) lines.push(`Description: ${fc.description}`);
    for (const f of fc.fields || []) {
      lines.push(`Field [${f.type}${f.required ? '*' : ''}]: ${f.label}`);
    }
    lines.push(`Submissions: ${(fc.submissions || []).length}`);
    return lines;
  }

  const pc = content as PdfContent;
  const lines: string[] = [`Pages: ${pc.pageCount}`];
  for (const a of pc.annotations || []) {
    lines.push(`Page ${a.page} [${a.type}] @(${Math.round(a.x)},${Math.round(a.y)}): ${a.text || '(shape/mark)'}`);
  }
  return lines;
}

/**
 * LCS-based Myers-style line diff between oldLines (snapshot) and newLines (current).
 */
export function computeLineDiff(oldLines: string[], newLines: string[]): {
  lines: VersionDiffLine[];
  summary: { added: number; removed: number; unchanged: number };
} {
  const m = oldLines.length;
  const n = newLines.length;

  // Guard against huge tables blowing up memory
  if (m * n > 250_000) {
    const oldSet = new Set(oldLines);
    const newSet = new Set(newLines);
    const lines: VersionDiffLine[] = [];
    let added = 0;
    let removed = 0;
    let unchanged = 0;
    for (const l of oldLines) {
      if (!newSet.has(l)) {
        lines.push({ type: 'remove', text: l });
        removed++;
      }
    }
    for (const l of newLines) {
      if (oldSet.has(l)) {
        lines.push({ type: 'equal', text: l });
        unchanged++;
      } else {
        lines.push({ type: 'add', text: l });
        added++;
      }
    }
    return { lines, summary: { added, removed, unchanged } };
  }

  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: VersionDiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      lines.push({ type: 'equal', text: oldLines[i] });
      unchanged++;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'remove', text: oldLines[i] });
      removed++;
      i++;
    } else {
      lines.push({ type: 'add', text: newLines[j] });
      added++;
      j++;
    }
  }

  while (i < m) {
    lines.push({ type: 'remove', text: oldLines[i++] });
    removed++;
  }
  while (j < n) {
    lines.push({ type: 'add', text: newLines[j++] });
    added++;
  }

  return { lines, summary: { added, removed, unchanged } };
}
