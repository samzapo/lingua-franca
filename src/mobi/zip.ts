/**
 * Minimal zero-dependency ZIP archive reader using Central Directory headers
 * and native Web DecompressionStream('deflate-raw').
 *
 * Supports STORE (0) and DEFLATE (8), including entries with bit-3 data descriptors.
 */
export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CDFH_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

export class ZipArchive {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private readonly entries = new Map<string, ZipEntry>();
  private readonly decoder = new TextDecoder('utf-8', { fatal: false });

  constructor(buffer: ArrayBuffer) {
    this.bytes = new Uint8Array(buffer);
    this.view = new DataView(buffer);
    this.parseCentralDirectory();
  }

  private parseCentralDirectory(): void {
    const len = this.bytes.length;
    if (len < 22) {
      throw new ZipError('File is too small to be a valid EPUB/ZIP archive.');
    }

    // Search backwards for End of Central Directory signature (allowing up to 64 KiB comment)
    const minOffset = Math.max(0, len - 65557);
    let eocdOffset = -1;
    for (let i = len - 22; i >= minOffset; i--) {
      if (this.view.getUint32(i, true) === EOCD_SIG) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new ZipError('Invalid EPUB archive: ZIP central directory not found.');
    }

    const totalEntries = this.view.getUint16(eocdOffset + 10, true);
    const cdOffset = this.view.getUint32(eocdOffset + 16, true);
    if (cdOffset === 0xffffffff || totalEntries === 0xffff) {
      throw new ZipError('ZIP64 EPUB archives are not supported.');
    }
    if (cdOffset >= len) {
      throw new ZipError('Invalid EPUB archive: corrupted central directory offset.');
    }

    let pos = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (pos + 46 > len || this.view.getUint32(pos, true) !== CDFH_SIG) {
        break;
      }
      const method = this.view.getUint16(pos + 10, true);
      const compressedSize = this.view.getUint32(pos + 20, true);
      const uncompressedSize = this.view.getUint32(pos + 24, true);
      const nameLen = this.view.getUint16(pos + 28, true);
      const extraLen = this.view.getUint16(pos + 30, true);
      const commentLen = this.view.getUint16(pos + 32, true);
      const localHeaderOffset = this.view.getUint32(pos + 42, true);

      if (pos + 46 + nameLen > len) break;
      const name = this.decoder.decode(this.bytes.subarray(pos + 46, pos + 46 + nameLen));
      this.entries.set(name, {
        name,
        method,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
      });

      pos += 46 + nameLen + extraLen + commentLen;
    }
  }

  listNames(): string[] {
    return Array.from(this.entries.keys());
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  findEntryCaseInsensitive(target: string): ZipEntry | undefined {
    const exact = this.entries.get(target);
    if (exact) return exact;
    const lower = target.toLowerCase();
    for (const [k, v] of this.entries) {
      if (k.toLowerCase() === lower) return v;
    }
    return undefined;
  }

  async readBytes(name: string): Promise<Uint8Array> {
    const entry = this.findEntryCaseInsensitive(name);
    if (!entry) {
      throw new ZipError(`Missing entry in EPUB archive: ${name}`);
    }

    const lfh = entry.localHeaderOffset;
    if (lfh + 30 > this.bytes.length || this.view.getUint32(lfh, true) !== LFH_SIG) {
      throw new ZipError(`Corrupted local header for ${entry.name}`);
    }

    const nameLen = this.view.getUint16(lfh + 26, true);
    const extraLen = this.view.getUint16(lfh + 28, true);
    const dataStart = lfh + 30 + nameLen + extraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > this.bytes.length) {
      throw new ZipError(`Truncated data for ${entry.name}`);
    }

    const payload = this.bytes.subarray(dataStart, dataEnd);
    if (entry.method === 0) {
      return payload.slice();
    }
    if (entry.method === 8) {
      return inflateRaw(payload);
    }
    throw new ZipError(`Unsupported ZIP compression method (${entry.method}) for ${entry.name}`);
  }

  async readText(name: string): Promise<string> {
    const bytes = await this.readBytes(name);
    return this.decoder.decode(bytes);
  }
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new ZipError('Your browser does not support native Deflate decompression (DecompressionStream).');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const writePromise = writer.write(copy).then(() => writer.close());

  const reader = ds.readable.getReader();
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
  await writePromise;

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
