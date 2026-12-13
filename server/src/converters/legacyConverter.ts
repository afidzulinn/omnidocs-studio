import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const SOFFICE_CANDIDATES =
  process.platform === 'win32'
    ? [
        process.env.LIBREOFFICE_PATH || '',
        'soffice',
        'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
        'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
      ].filter(Boolean)
    : [process.env.LIBREOFFICE_PATH || '', 'soffice', 'libreoffice'].filter(Boolean);

let resolvedBinary: string | null | undefined;

export async function findLibreOfficeBinary(): Promise<string | null> {
  if (resolvedBinary !== undefined) return resolvedBinary;
  for (const bin of SOFFICE_CANDIDATES) {
    try {
      await execFileAsync(bin, ['--version'], { timeout: 3000 });
      resolvedBinary = bin;
      return bin;
    } catch {
      // try next candidate
    }
  }
  resolvedBinary = null;
  return null;
}

/**
 * Optional LibreOffice Headless converter for legacy formats (.doc, .odt -> .docx; .xls, .ods -> .xlsx; .ppt, .odp -> .pptx).
 */
export async function convertLegacyWithLibreOffice(
  buffer: Buffer,
  sourceExt: string,
  targetExt: 'docx' | 'xlsx' | 'pptx' | 'pdf'
): Promise<Buffer> {
  const bin = await findLibreOfficeBinary();
  if (!bin) {
    throw new Error(
      `Legacy format .${sourceExt} requires LibreOffice headless (soffice) installed on the server or LIBREOFFICE_PATH configured.`
    );
  }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'omnidocs-lo-'));
  try {
    const inputPath = path.join(tmpDir, `input.${sourceExt}`);
    await fs.writeFile(inputPath, buffer);
    await execFileAsync(bin, ['--headless', '--convert-to', targetExt, '--outdir', tmpDir, inputPath], {
      timeout: 30_000,
    });
    const outPath = path.join(tmpDir, `input.${targetExt}`);
    return await fs.readFile(outPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
