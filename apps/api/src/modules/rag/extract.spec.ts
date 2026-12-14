import { describe, expect, it } from 'vitest';
import {
  extractFileText,
  extensionOf,
  isSupportedExtension,
} from './extract.js';
import { RagRejectedError } from './rag.errors.js';

const MINIMAL_PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 12 Tf 10 50 Td (Hello PDF world) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R/Size 6>>
%%EOF`;

describe('file extraction (spec 013)', () => {
  it('recognises the supported extensions', () => {
    expect(
      ['.md', '.txt', '.pdf', '.doc', '.docx'].every(isSupportedExtension),
    ).toBe(true);
    expect(isSupportedExtension('.png')).toBe(false);
    expect(extensionOf('Report.FINAL.PDF')).toBe('.pdf');
  });

  it('reads .md and .txt as UTF-8', async () => {
    await expect(
      extractFileText('.md', Buffer.from('# Título\ncorpo')),
    ).resolves.toContain('Título');
    await expect(extractFileText('.txt', Buffer.from('plain'))).resolves.toBe(
      'plain',
    );
  });

  it('extracts text from a PDF', async () => {
    await expect(
      extractFileText('.pdf', Buffer.from(MINIMAL_PDF)),
    ).resolves.toContain('Hello PDF world');
  });

  it('rejects content that does not match the extension (CA8)', async () => {
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0,
    ]);
    for (const ext of ['.pdf', '.docx', '.doc', '.txt', '.md'] as const) {
      await expect(extractFileText(ext, png)).rejects.toThrow(RagRejectedError);
    }
  });

  it('rejects a corrupted file with a matching signature', async () => {
    await expect(
      extractFileText('.pdf', Buffer.from('%PDF-1.4 garbage')),
    ).rejects.toThrow(RagRejectedError);
    await expect(
      extractFileText('.docx', Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])),
    ).rejects.toThrow(RagRejectedError);
  });

  it('rejects files without extractable text (CA7)', async () => {
    await expect(
      extractFileText('.txt', Buffer.from('   \n  ')),
    ).rejects.toThrow(/no extractable text/);
  });
});
