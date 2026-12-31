import { parseEpubBuffer } from './epub';
import { decompressPalmDoc } from './palmdoc';
import { htmlToBook, plainTextToBook } from './html';
import type { BookMetadata, ParsedBook } from './types';

export class MobiParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MobiParseError';
  }
}

export interface RawMobiExtract {
  html: string;
  metadata: BookMetadata;
  warnings: string[];
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  const end = Math.min(bytes.length, start + length);
  let s = '';
  for (let i = start; i < end; i++) {
    const c = bytes[i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

function decodeText(bytes: Uint8Array, codepage: number): string {
  if (codepage === 65001) {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  try {
    return new TextDecoder('windows-1252', { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

/**
 * Strip MOBI trailing extra data entries from a single text record based on extraDataFlags.
 * See Mobipocket specification:
 * - Bits 1..15: backwards variable-length encoded entry sizes
 * - Bit 0: multibyte UTF-8 overlap trailing byte(s)
 */
export function stripTrailingData(record: Uint8Array, extraDataFlags: number): Uint8Array {
  if (extraDataFlags === 0 || record.length === 0) return record;
  let end = record.length;

  // Higher bits (1..15): trailing entries measured from the end
  let flags = extraDataFlags >> 1;
  while (flags !== 0 && end > 0) {
    if (flags & 1) {
      let size = 0;
      let shift = 0;
      let consumed = 0;
      while (end - 1 - consumed >= 0 && consumed < 4) {
        const b = record[end - 1 - consumed];
        consumed++;
        size |= (b & 0x7f) << shift;
        shift += 7;
        if (b & 0x80) break;
      }
      if (size > 0 && size <= end) {
        end -= size;
      } else {
        break;
      }
    }
    flags >>= 1;
  }

  // Bit 0: multibyte character overlap bytes
  if ((extraDataFlags & 1) !== 0 && end > 0) {
    const overlap = (record[end - 1] & 0x03) + 1;
    if (overlap <= end) {
      end -= overlap;
    }
  }

  return record.subarray(0, end);
}

interface ExthData {
  author?: string;
  publisher?: string;
  description?: string;
  language?: string;
  updatedTitle?: string;
}

function parseExth(bytes: Uint8Array, offset: number, codepage: number): ExthData {
  const result: ExthData = {};
  if (offset + 12 > bytes.length) return result;
  const magic = readAscii(bytes, offset, 4);
  if (magic !== 'EXTH') return result;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(offset + 4, false);
  const recordCount = view.getUint32(offset + 8, false);
  const maxEnd = Math.min(bytes.length, offset + headerLen);

  let pos = offset + 12;
  for (let i = 0; i < recordCount && pos + 8 <= maxEnd; i++) {
    const recType = view.getUint32(pos, false);
    const recLen = view.getUint32(pos + 4, false);
    if (recLen < 8 || pos + recLen > bytes.length) break;
    const payload = bytes.subarray(pos + 8, pos + recLen);
    const text = decodeText(payload, codepage).trim();

    if (recType === 100 && text) {
      result.author = result.author ? `${result.author}, ${text}` : text;
    } else if (recType === 101 && text && !result.publisher) {
      result.publisher = text;
    } else if (recType === 103 && text && !result.description) {
      result.description = text;
    } else if (recType === 503 && text) {
      result.updatedTitle = text;
    } else if (recType === 524 && text && !result.language) {
      result.language = text;
    }

    pos += recLen;
  }

  return result;
}

export function extractMobiContent(buffer: ArrayBuffer, fileName = 'book.mobi'): RawMobiExtract {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 78) {
    throw new MobiParseError('File is too small to be a valid .mobi ebook.');
  }

  const view = new DataView(buffer);
  const pdbName = readAscii(bytes, 0, 32).replace(/_/g, ' ').trim();
  const pdbType = readAscii(bytes, 60, 4);
  const pdbCreator = readAscii(bytes, 64, 4);
  const recordCount = view.getUint16(76, false);

  if (recordCount === 0 || 78 + recordCount * 8 > bytes.length) {
    throw new MobiParseError('Invalid PalmDB record table. This file may be corrupted or not a .mobi ebook.');
  }

  const warnings: string[] = [];
  if (pdbType !== 'BOOK' && pdbType !== 'TEXt') {
    warnings.push(`Unexpected PalmDB type "${pdbType || 'unknown'}" (creator "${pdbCreator || 'unknown'}"). Attempting to parse anyway.`);
  }

  const offsets: number[] = [];
  for (let i = 0; i < recordCount; i++) {
    offsets.push(view.getUint32(78 + i * 8, false));
  }

  const getRecord = (index: number): Uint8Array => {
    const start = offsets[index];
    const end = index + 1 < offsets.length ? offsets[index + 1] : bytes.length;
    if (start >= bytes.length || end < start || end > bytes.length) {
      throw new MobiParseError(`Invalid record offset at index ${index}.`);
    }
    return bytes.subarray(start, end);
  };

  const rec0 = getRecord(0);
  if (rec0.length < 16) {
    throw new MobiParseError('Record 0 header is truncated.');
  }
  const rec0View = new DataView(rec0.buffer, rec0.byteOffset, rec0.byteLength);

  const compression = rec0View.getUint16(0, false);
  const textLength = rec0View.getUint32(4, false);
  const textRecordCount = rec0View.getUint16(8, false);
  const encryptionType = rec0View.getUint16(12, false);

  if (encryptionType !== 0) {
    throw new MobiParseError(
      'This ebook is DRM-protected (encrypted). Please open a DRM-free .mobi, .prc, .azw, .html, or .txt file.'
    );
  }

  if (compression !== 1 && compression !== 2) {
    if (compression === 17480) {
      throw new MobiParseError(
        'This .mobi file uses Huff/CDIC compression, which is not yet supported in this browser parser. Converting it to uncompressed/PalmDOC .mobi, .html, or .txt will let you open it immediately.'
      );
    }
    throw new MobiParseError(`Unsupported MOBI compression scheme (${compression}).`);
  }

  let codepage = 1252;
  let fullTitle = pdbName || fileName.replace(/\.[^.]+$/, '');
  let extraDataFlags = 0;
  let exth: ExthData = {};

  const hasMobiHeader = rec0.length >= 24 && readAscii(rec0, 16, 4) === 'MOBI';
  if (hasMobiHeader) {
    const mobiHeaderLength = rec0View.getUint32(20, false);
    if (rec0.length >= 32) {
      const enc = rec0View.getUint32(28, false);
      if (enc === 65001 || enc === 1252) {
        codepage = enc;
      }
    }

    if (rec0.length >= 92) {
      const fullNameOffset = rec0View.getUint32(84, false);
      const fullNameLength = rec0View.getUint32(88, false);
      if (fullNameOffset > 0 && fullNameLength > 0 && fullNameOffset + fullNameLength <= rec0.length) {
        const decoded = decodeText(rec0.subarray(fullNameOffset, fullNameOffset + fullNameLength), codepage).trim();
        if (decoded) fullTitle = decoded;
      }
    }

    if (rec0.length >= 132) {
      const exthFlags = rec0View.getUint32(128, false);
      if ((exthFlags & 0x40) !== 0) {
        const exthOffset = 16 + mobiHeaderLength;
        exth = parseExth(rec0, exthOffset, codepage);
        if (exth.updatedTitle) {
          fullTitle = exth.updatedTitle;
        }
      }
    }

    // extraDataFlags lives at offset 242 when MOBI header length >= 228 (16 + 228 = 244)
    if (mobiHeaderLength >= 228 && rec0.length >= 244) {
      extraDataFlags = rec0View.getUint16(242, false);
    }
  }

  const maxRecordIndex = Math.min(textRecordCount, recordCount - 1);
  if (maxRecordIndex <= 0) {
    throw new MobiParseError('No text records found inside this .mobi file.');
  }

  const chunks: Uint8Array[] = [];
  let totalDecodedBytes = 0;

  for (let i = 1; i <= maxRecordIndex; i++) {
    let raw = getRecord(i);
    if (extraDataFlags !== 0) {
      raw = stripTrailingData(raw, extraDataFlags);
    }
    const decoded = compression === 2 ? decompressPalmDoc(raw, 4096 + 64) : raw;
    chunks.push(decoded);
    totalDecodedBytes += decoded.length;
  }

  const combined = new Uint8Array(totalDecodedBytes);
  let pos = 0;
  for (const chunk of chunks) {
    combined.set(chunk, pos);
    pos += chunk.length;
  }

  // Trim any trailing padding beyond declared textLength if sane
  const finalBytes =
    textLength > 0 && textLength <= combined.length ? combined.subarray(0, textLength) : combined;

  const html = decodeText(finalBytes, codepage);
  const ext = fileName.split('.').pop()?.toLowerCase();
  const format: BookMetadata['format'] = ext === 'azw' ? 'azw' : ext === 'prc' ? 'prc' : 'mobi';

  return {
    html,
    metadata: {
      title: fullTitle || 'Untitled Book',
      author: exth.author || 'Unknown Author',
      publisher: exth.publisher,
      description: exth.description,
      language: exth.language,
      format,
      encoding: codepage === 65001 ? 'UTF-8' : 'Windows-1252',
      compression: compression === 2 ? 'PalmDOC LZ77' : 'None',
    },
    warnings,
  };
}

/** Deterministic lightweight string hash for localStorage book IDs */
export function hashBookId(seed: string, length: number): string {
  let h = 2166136261;
  const sample = seed.slice(0, 4096) + ':' + length;
  for (let i = 0; i < sample.length; i++) {
    h ^= sample.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'bk_' + (h >>> 0).toString(36);
}

export async function parseBookFile(file: File): Promise<ParsedBook> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    const text = await file.text();
    const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const chapters = plainTextToBook(text, title);
    const totalWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
    return {
      id: hashBookId(text, text.length),
      metadata: {
        title: title || 'Untitled Text',
        author: 'Imported Text',
        format: 'txt',
        encoding: 'UTF-8',
      },
      chapters,
      totalWords,
      warnings: [],
    };
  }

  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    const html = await file.text();
    const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const chapters = htmlToBook(html, title);
    const totalWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
    return {
      id: hashBookId(html, html.length),
      metadata: {
        title: title || 'Untitled HTML',
        author: 'Imported HTML',
        format: 'html',
        encoding: 'UTF-8',
      },
      chapters,
      totalWords,
      warnings: [],
    };
  }

  const buffer = await file.arrayBuffer();
  const header = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  const isZipMagic =
    header.length === 4 &&
    header[0] === 0x50 &&
    header[1] === 0x4b &&
    header[2] === 0x03 &&
    header[3] === 0x04;

  if (lower.endsWith('.epub') || isZipMagic) {
    return parseEpubBuffer(buffer, file.name);
  }

  const extracted = extractMobiContent(buffer, file.name);
  const chapters = htmlToBook(extracted.html, extracted.metadata.title);
  const totalWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);

  if (totalWords === 0) {
    throw new MobiParseError('Parsed the file successfully, but no readable text content was found.');
  }

  return {
    id: hashBookId(extracted.metadata.title + ':' + extracted.html.slice(0, 1024), buffer.byteLength),
    metadata: extracted.metadata,
    chapters,
    totalWords,
    warnings: extracted.warnings,
  };
}
