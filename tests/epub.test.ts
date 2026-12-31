import { describe, expect, it } from 'vitest';
import { EpubParseError, parseEpubBuffer, resolveEpubPath } from '../src/mobi/epub';
import { ZipError } from '../src/mobi/zip';

interface ZipSpecEntry {
  name: string;
  content: string;
  method?: 0 | 8;
  dataDescriptor?: boolean;
}

async function deflateRaw(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const wp = writer.write(copy).then(() => writer.close());
  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await wp;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

async function buildSyntheticZip(entries: ZipSpecEntry[]): Promise<ArrayBuffer> {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    const raw = enc.encode(e.content);
    const method = e.method ?? 8;
    const payload = method === 8 ? await deflateRaw(raw) : raw;
    const flags = e.dataDescriptor ? 0x0808 : 0x0800;

    // Local File Header (30 + nameLen + payload + optional 16-byte data descriptor)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, e.dataDescriptor ? 0 : payload.length, true);
    lv.setUint32(22, e.dataDescriptor ? 0 : raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    const dd = e.dataDescriptor ? new Uint8Array(16) : new Uint8Array(0);
    if (e.dataDescriptor) {
      const dv = new DataView(dd.buffer);
      dv.setUint32(0, 0x08074b50, true);
      dv.setUint32(8, payload.length, true);
      dv.setUint32(12, raw.length, true);
    }

    // Central Directory File Header (46 + nameLen)
    const cdfh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdfh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdfh.set(nameBytes, 46);

    localParts.push(lfh, payload, dd);
    cdParts.push(cdfh);
    offset += lfh.length + payload.length + dd.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const all = [...localParts, ...cdParts, eocd];
  const total = all.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of all) {
    out.set(part, pos);
    pos += part.length;
  }
  return out.buffer;
}

describe('EPUB parser', () => {
  it('resolves relative POSIX paths cleanly', () => {
    expect(resolveEpubPath('OEBPS/text', '../nav.xhtml#toc')).toBe('OEBPS/nav.xhtml');
    expect(resolveEpubPath('', 'OEBPS/part0001.xhtml')).toBe('OEBPS/part0001.xhtml');
    expect(resolveEpubPath('OPS', 'ch%201.xhtml')).toBe('OPS/ch 1.xhtml');
  });

  it('parses an EPUB 2 with deflate + bit-3 data descriptors, metadata, and toc.ncx titles', async () => {
    const buf = await buildSyntheticZip([
      { name: 'mimetype', content: 'application/epub+zip', method: 0 },
      {
        name: 'META-INF/container.xml',
        dataDescriptor: true,
        content: `<?xml version="1.0"?>
          <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
            <rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles>
          </container>`,
      },
      {
        name: 'content.opf',
        dataDescriptor: true,
        content: `<?xml version="1.0" encoding="utf-8"?>
          <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
            <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
              <dc:title>Sample Novel</dc:title>
              <dc:creator>Ada Author</dc:creator>
              <dc:language>en</dc:language>
            </metadata>
            <manifest>
              <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
              <item id="cover" href="titlepage.xhtml" media-type="application/xhtml+xml"/>
              <item id="ch1" href="OEBPS/part0001.xhtml" media-type="application/xhtml+xml"/>
              <item id="ch2" href="OEBPS/part0002.xhtml" media-type="application/xhtml+xml"/>
            </manifest>
            <spine toc="ncx">
              <itemref idref="cover"/>
              <itemref idref="ch1"/>
              <itemref idref="ch2"/>
            </spine>
          </package>`,
      },
      {
        name: 'toc.ncx',
        dataDescriptor: true,
        content: `<?xml version="1.0" encoding="utf-8"?>
          <ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
            <navMap>
              <navPoint id="n1"><navLabel><text>Epigraph</text></navLabel><content src="OEBPS/part0001.xhtml"/></navPoint>
              <navPoint id="n2"><navLabel><text>Chapter 1</text></navLabel><content src="OEBPS/part0002.xhtml"/></navPoint>
            </navMap>
          </ncx>`,
      },
      {
        name: 'titlepage.xhtml',
        content: `<html><head><title>Cover</title></head><body><svg></svg></body></html>`,
      },
      {
        name: 'OEBPS/part0001.xhtml',
        dataDescriptor: true,
        content: `<?xml version="1.0" encoding="utf-8"?>
          <html><head><title>part0001</title></head><body>
            <p>All roads lead to the bright city at night.</p>
          </body></html>`,
      },
      {
        name: 'OEBPS/part0002.xhtml',
        dataDescriptor: true,
        content: `<?xml version="1.0" encoding="utf-8"?>
          <html><head><title>part0002</title></head><body>
            <p>He opened the door and saw a small cat sitting on the table.</p>
          </body></html>`,
      },
    ]);

    const book = await parseEpubBuffer(buf, 'sample.epub');
    expect(book.metadata.format).toBe('epub');
    expect(book.metadata.title).toBe('Sample Novel');
    expect(book.metadata.author).toBe('Ada Author');
    expect(book.metadata.language).toBe('en');
    // Image-only cover page skipped cleanly
    expect(book.chapters).toHaveLength(2);
    expect(book.chapters[0].title).toBe('Epigraph');
    expect(book.chapters[1].title).toBe('Chapter 1');
    expect(book.chapters[0].blocks[0].text).not.toContain('part0001');
    expect(book.totalWords).toBeGreaterThan(15);
  });

  it('allows font obfuscation in encryption.xml while rejecting encrypted content', async () => {
    const baseEntries: ZipSpecEntry[] = [
      {
        name: 'META-INF/container.xml',
        content: `<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>`,
      },
      {
        name: 'c.opf',
        content: `<package><metadata><dc:title>Book</dc:title></metadata>
          <manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest>
          <spine><itemref idref="c1"/></spine></package>`,
      },
      {
        name: 'ch1.xhtml',
        content: `<html><body><p>Hello world from a readable book.</p></body></html>`,
      },
    ];

    const fontObf = await buildSyntheticZip([
      ...baseEntries,
      {
        name: 'META-INF/encryption.xml',
        content: `<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/><CipherData><CipherReference URI="OEBPS/font.ttf"/></CipherData></EncryptedData></encryption>`,
      },
    ]);
    const ok = await parseEpubBuffer(fontObf);
    expect(ok.chapters).toHaveLength(1);

    const drm = await buildSyntheticZip([
      ...baseEntries,
      {
        name: 'META-INF/encryption.xml',
        content: `<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><CipherData><CipherReference URI="OEBPS/ch1.xhtml"/></CipherData></EncryptedData></encryption>`,
      },
    ]);
    await expect(parseEpubBuffer(drm)).rejects.toThrow(EpubParseError);
    await expect(parseEpubBuffer(drm)).rejects.toThrow(/DRM-protected/i);
  });

  it('rejects invalid non-ZIP buffers cleanly', async () => {
    await expect(parseEpubBuffer(new Uint8Array(64).buffer)).rejects.toThrow(ZipError);
  });
});
