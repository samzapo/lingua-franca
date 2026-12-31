import { describe, expect, it } from 'vitest';
import { compressPalmDoc } from '../src/mobi/palmdoc';
import { MobiParseError, extractMobiContent, stripTrailingData } from '../src/mobi/parser';

interface SyntheticMobiOpts {
  title: string;
  author?: string;
  publisher?: string;
  language?: string;
  html: string;
  compression?: 1 | 2 | 17480;
  encoding?: 1252 | 65001;
  encryptionType?: number;
  extraDataFlags?: number;
}

function buildExthRecord(type: number, value: string, encoder: TextEncoder): Uint8Array {
  const payload = encoder.encode(value);
  const rec = new Uint8Array(8 + payload.length);
  const dv = new DataView(rec.buffer);
  dv.setUint32(0, type, false);
  dv.setUint32(4, rec.length, false);
  rec.set(payload, 8);
  return rec;
}

function buildSyntheticMobi(opts: SyntheticMobiOpts): ArrayBuffer {
  const enc = new TextEncoder();
  const encoding = opts.encoding ?? 65001;
  const compression = opts.compression ?? 2;
  const encryptionType = opts.encryptionType ?? 0;

  const textBytes = enc.encode(opts.html);
  const chunkSize = 128;
  const textRecords: Uint8Array[] = [];
  for (let i = 0; i < textBytes.length; i += chunkSize) {
    let chunk: Uint8Array = textBytes.subarray(i, Math.min(textBytes.length, i + chunkSize));
    if (compression === 2) {
      chunk = compressPalmDoc(chunk);
    }
    textRecords.push(chunk);
  }

  // Build EXTH header if metadata provided
  const exthRecords: Uint8Array[] = [];
  if (opts.author) exthRecords.push(buildExthRecord(100, opts.author, enc));
  if (opts.publisher) exthRecords.push(buildExthRecord(101, opts.publisher, enc));
  if (opts.language) exthRecords.push(buildExthRecord(524, opts.language, enc));

  let exthBuf = new Uint8Array(0);
  if (exthRecords.length > 0) {
    const bodyLen = exthRecords.reduce((s, r) => s + r.length, 0);
    const totalLen = 12 + bodyLen;
    exthBuf = new Uint8Array(totalLen);
    const dv = new DataView(exthBuf.buffer);
    exthBuf.set(enc.encode('EXTH'), 0);
    dv.setUint32(4, totalLen, false);
    dv.setUint32(8, exthRecords.length, false);
    let pos = 12;
    for (const r of exthRecords) {
      exthBuf.set(r, pos);
      pos += r.length;
    }
  }

  const mobiHeaderLen = 232;
  const titleBytes = enc.encode(opts.title);
  const fullNameOffset = 16 + mobiHeaderLen + exthBuf.length;
  const rec0 = new Uint8Array(fullNameOffset + titleBytes.length);
  const r0v = new DataView(rec0.buffer);

  // PalmDOC header
  r0v.setUint16(0, compression, false);
  r0v.setUint32(4, textBytes.length, false);
  r0v.setUint16(8, textRecords.length, false);
  r0v.setUint16(10, 4096, false);
  r0v.setUint16(12, encryptionType, false);

  // MOBI header
  rec0.set(enc.encode('MOBI'), 16);
  r0v.setUint32(20, mobiHeaderLen, false);
  r0v.setUint32(28, encoding, false);
  r0v.setUint32(84, fullNameOffset, false);
  r0v.setUint32(88, titleBytes.length, false);
  r0v.setUint32(128, exthBuf.length > 0 ? 0x40 : 0, false);
  if (opts.extraDataFlags) {
    r0v.setUint16(242, opts.extraDataFlags, false);
  }

  if (exthBuf.length > 0) {
    rec0.set(exthBuf, 16 + mobiHeaderLen);
  }
  rec0.set(titleBytes, fullNameOffset);

  const allRecords = [rec0, ...textRecords];
  const headerLen = 78 + allRecords.length * 8 + 2;
  const totalSize = headerLen + allRecords.reduce((s, r) => s + r.length, 0);
  const out = new Uint8Array(totalSize);
  const dv = new DataView(out.buffer);

  const pdbName = enc.encode(opts.title.slice(0, 31));
  out.set(pdbName, 0);
  out.set(enc.encode('BOOK'), 60);
  out.set(enc.encode('MOBI'), 64);
  dv.setUint16(76, allRecords.length, false);

  let dataOffset = headerLen;
  for (let i = 0; i < allRecords.length; i++) {
    dv.setUint32(78 + i * 8, dataOffset, false);
    dataOffset += allRecords[i].length;
  }

  let writePos = headerLen;
  for (const r of allRecords) {
    out.set(r, writePos);
    writePos += r.length;
  }

  return out.buffer;
}

describe('MOBI binary parser', () => {
  it('parses an uncompressed UTF-8 MOBI with EXTH metadata', () => {
    const html = '<html><body><h1>Chapter I</h1><p>Alice opened the door and saw a bright garden.</p></body></html>';
    const buf = buildSyntheticMobi({
      title: 'Test Book',
      author: 'Jane Example',
      publisher: 'Static Press',
      language: 'en',
      html,
      compression: 1,
      encoding: 65001,
    });

    const extracted = extractMobiContent(buf, 'test.mobi');
    expect(extracted.metadata.title).toBe('Test Book');
    expect(extracted.metadata.author).toBe('Jane Example');
    expect(extracted.metadata.publisher).toBe('Static Press');
    expect(extracted.metadata.language).toBe('en');
    expect(extracted.metadata.encoding).toBe('UTF-8');
    expect(extracted.metadata.compression).toBe('None');
    expect(extracted.html).toContain('Alice opened the door');
  });

  it('parses a multi-record PalmDOC LZ77 compressed MOBI', () => {
    const html =
      '<h1>Chapter 1</h1>' +
      '<p>The old man walked down the road with his dog. The sky was dark and cold. </p>'.repeat(8);
    const buf = buildSyntheticMobi({
      title: 'Compressed Story',
      author: 'Alex Reader',
      html,
      compression: 2,
      encoding: 65001,
    });

    const extracted = extractMobiContent(buf, 'story.azw');
    expect(extracted.metadata.format).toBe('azw');
    expect(extracted.metadata.compression).toBe('PalmDOC LZ77');
    expect(extracted.html).toBe(html);
  });

  it('rejects DRM-protected MOBI files with a friendly error', () => {
    const buf = buildSyntheticMobi({
      title: 'Locked Book',
      html: '<p>Secret text</p>',
      encryptionType: 2,
    });

    expect(() => extractMobiContent(buf)).toThrow(MobiParseError);
    expect(() => extractMobiContent(buf)).toThrow(/DRM-protected/i);
  });

  it('rejects Huff/CDIC compressed files with a clear explanation', () => {
    const buf = buildSyntheticMobi({
      title: 'Huff Book',
      html: '<p>Compressed</p>',
      compression: 17480,
    });

    expect(() => extractMobiContent(buf)).toThrow(/Huff\/CDIC/i);
  });

  it('rejects truncated non-MOBI buffers', () => {
    const tiny = new Uint8Array(16).buffer;
    expect(() => extractMobiContent(tiny)).toThrow(MobiParseError);
  });

  it('strips trailing multibyte overlap bytes cleanly', () => {
    // Bit 0 set: trailing byte 0x01 means overlap length = (1 & 3) + 1 = 2 bytes stripped
    const rec = new Uint8Array([0x41, 0x42, 0x43, 0x44, 0x01]);
    const stripped = stripTrailingData(rec, 1);
    expect(Array.from(stripped)).toEqual([0x41, 0x42, 0x43]);
  });
});
