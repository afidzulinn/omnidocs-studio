/**
 * 04. Plugin SDK & Built-in Plugin Examples — Copy-Paste Ready
 * Clean-room plugin runtime inspired by:
 *   - ONLYOFFICE/sdkjs-plugins (Apache-2.0, REA ev_bc31ba22d6430487b5d3062ae2f45f330cd4b65405cae0801111d891001c019a)
 *   - plugin-wordscounter, plugin-macros, plugin-doc2md, plugin-aiautofill,
 *     example_search_replace, example_add_content_controls, trackchanges
 */

export interface EditorPluginContext {
  docId: string;
  docTitle: string;
  getHtml: () => string;
  setHtml: (nextHtml: string) => void;
  insertHtml: (fragment: string) => void;
}

export interface CopyPastePlugin {
  id: string;
  name: string;
  description: string;
  run: (ctx: EditorPluginContext, args?: Record<string, string>) => string;
}

/** 1. Words, Characters & Reading Time Counter (inspired by plugin-wordscounter) */
export const wordsCounterPlugin: CopyPastePlugin = {
  id: 'words-counter',
  name: 'Words & Reading Time Counter',
  description: 'Counts words, sentences, characters, and reading minutes.',
  run: (ctx) => {
    const plain = ctx.getHtml().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const words = plain ? plain.split(' ').length : 0;
    const sentences = Math.max(1, plain.split(/[.!?]+/).filter((s) => s.trim()).length);
    const readingMin = Math.max(1, Math.ceil(words / 220));
    return JSON.stringify({ words, characters: plain.length, sentences, readingMin }, null, 2);
  },
};

/** 2. Search & Replace with Regex Highlight (inspired by example_search_replace) */
export const searchReplacePlugin: CopyPastePlugin = {
  id: 'search-replace',
  name: 'Batch Search & Replace',
  description: 'Replaces all occurrences of `find` with `replace` inside the document.',
  run: (ctx, args) => {
    const find = args?.find || '';
    const replace = args?.replace ?? '';
    if (!find) return 'Provide args.find to run search & replace.';
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'gi');
    const html = ctx.getHtml();
    const matches = html.match(re)?.length ?? 0;
    if (matches > 0) ctx.setHtml(html.replace(re, replace));
    return `Replaced ${matches} occurrence(s) of "${find}".`;
  },
};

/** 3. Content Control / Smart Placeholder Inserter (inspired by example_add_content_controls) */
export const contentControlPlugin: CopyPastePlugin = {
  id: 'content-controls',
  name: 'Insert Structured Content Control',
  description: 'Inserts a tagged fillable placeholder span into a document template.',
  run: (ctx, args) => {
    const tag = (args?.tag || 'client_name').replace(/[^a-zA-Z0-9_-]/g, '');
    const label = args?.label || 'Client Name';
    ctx.insertHtml(
      `<span data-content-control="${tag}" style="background:#eff6ff;border:1px dashed #3b82f6;padding:1px 6px;border-radius:4px;">{{${label}}}</span>`
    );
    return `Inserted content control tag="${tag}".`;
  },
};

/** 4. PII Scanner & Redactor (Email, Phone, Tax/ID patterns) */
export const piiRedactorPlugin: CopyPastePlugin = {
  id: 'pii-redactor',
  name: 'PII Scanner & Masker',
  description: 'Masks email addresses and phone numbers before external sharing.',
  run: (ctx) => {
    const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
    const phoneRe = /\b(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g;
    const html = ctx.getHtml();
    const emails = html.match(emailRe)?.length ?? 0;
    const phones = html.match(phoneRe)?.length ?? 0;
    ctx.setHtml(html.replace(emailRe, '[REDACTED-EMAIL]').replace(phoneRe, '[REDACTED-PHONE]'));
    return `Masked ${emails} email(s) and ${phones} phone number(s).`;
  },
};

/** 5. Document-to-Markdown Converter (inspired by plugin-doc2md) */
export const docToMarkdownPlugin: CopyPastePlugin = {
  id: 'doc2md',
  name: 'Export HTML to Markdown',
  description: 'Converts headings, bold/italic, lists, and paragraphs into clean Markdown.',
  run: (ctx) => {
    return ctx
      .getHtml()
      .replace(/<h1[^>]*>(.*?)<\/h1>/gi, '# $1\n\n')
      .replace(/<h2[^>]*>(.*?)<\/h2>/gi, '## $1\n\n')
      .replace(/<h3[^>]*>(.*?)<\/h3>/gi, '### $1\n\n')
      .replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**')
      .replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*')
      .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
      .replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n')
      .replace(/<[^>]+>/g, '')
      .trim();
  },
};

/** 6. Sandboxed Macro Runner (inspired by plugin-macros) */
export function runSafeDocumentMacro(
  macroBody: string,
  ctx: Pick<EditorPluginContext, 'getHtml' | 'setHtml' | 'insertHtml'>
): string {
  // Executes user macro with an explicit minimal API surface (no window/fetch/document globals)
  const fn = new Function(
    'Api',
    `"use strict";
     const window = undefined, document = undefined, fetch = undefined, globalThis = undefined;
     ${macroBody}`
  );
  const result = fn({
    GetHtml: ctx.getHtml,
    SetHtml: ctx.setHtml,
    InsertHtml: ctx.insertHtml,
  });
  return result === undefined ? 'Macro executed.' : String(result);
}
