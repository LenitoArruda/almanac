import mammoth from 'mammoth';
import { extractText as extractPdfText, getDocumentProxy } from 'unpdf';
import WordExtractor from 'word-extractor';
import { RagRejectedError } from './rag.errors.js';

export const SUPPORTED_EXTENSIONS = [
  '.md',
  '.txt',
  '.pdf',
  '.doc',
  '.docx',
] as const;
export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot < 0 ? '' : filename.slice(dot).toLowerCase();
}

export function isSupportedExtension(ext: string): ext is SupportedExtension {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
}

const startsWith = (buffer: Buffer, bytes: number[]) =>
  bytes.every((byte, index) => buffer[index] === byte);

/** Checks that the content matches the extension (spec 013, CA8). */
export function hasValidSignature(ext: SupportedExtension, buffer: Buffer) {
  switch (ext) {
    case '.pdf':
      return startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case '.docx':
      return startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]); // ZIP
    case '.doc':
      return startsWith(
        buffer,
        [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], // OLE2
      );
    default:
      // Plain text must not contain NUL bytes (binary content).
      return !buffer.subarray(0, 8192).includes(0);
  }
}

const INVALID = 'The file content does not match its extension.';
const NO_TEXT = 'The file has no extractable text.';

/** Extracts plain text from a validated upload. Throws RagRejectedError with a safe reason. */
export async function extractFileText(
  ext: SupportedExtension,
  buffer: Buffer,
): Promise<string> {
  if (!hasValidSignature(ext, buffer)) throw new RagRejectedError(INVALID);

  let text: string;
  try {
    switch (ext) {
      case '.pdf': {
        const pdf = await getDocumentProxy(new Uint8Array(buffer));
        const result = await extractPdfText(pdf, { mergePages: true });
        text = result.text;
        break;
      }
      case '.docx':
        text = (await mammoth.extractRawText({ buffer })).value;
        break;
      case '.doc':
        text = (await new WordExtractor().extract(buffer)).getBody();
        break;
      default:
        text = buffer.toString('utf8');
    }
  } catch {
    throw new RagRejectedError(INVALID);
  }

  if (text.trim() === '') throw new RagRejectedError(NO_TEXT);
  return text;
}
