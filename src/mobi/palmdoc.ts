/**
 * Standard PalmDOC LZ77 decompression used by compression=2 MOBI/PRC/AZW files.
 *
 * Byte rules:
 * - 0x00, 0x09..0x7F: literal byte
 * - 0x01..0x08: copy the next `byte` bytes literally
 * - 0x80..0xBF: 2-byte distance/length back-reference:
 *     combined = ((b << 8) | next) & 0x3FFF
 *     distance = combined >> 3
 *     length = (combined & 0x07) + 3
 * - 0xC0..0xFF: space (0x20) followed by (b ^ 0x80)
 */
export function decompressPalmDoc(input: Uint8Array, expectedMaxLength?: number): Uint8Array {
  const initialCap = expectedMaxLength ? Math.min(expectedMaxLength, input.length * 8) : input.length * 3;
  let out = new Uint8Array(Math.max(64, initialCap));
  let outPos = 0;

  const ensureCapacity = (extra: number): void => {
    const needed = outPos + extra;
    if (needed <= out.length) return;
    let nextCap = out.length * 2;
    while (nextCap < needed) nextCap *= 2;
    const grown = new Uint8Array(nextCap);
    grown.set(out.subarray(0, outPos));
    out = grown;
  };

  let i = 0;
  while (i < input.length) {
    const b = input[i++];
    if (b === 0x00 || (b >= 0x09 && b <= 0x7f)) {
      ensureCapacity(1);
      out[outPos++] = b;
    } else if (b >= 0x01 && b <= 0x08) {
      const count = b;
      const available = Math.min(count, input.length - i);
      ensureCapacity(available);
      for (let j = 0; j < available; j++) {
        out[outPos++] = input[i++];
      }
    } else if (b >= 0x80 && b <= 0xbf) {
      if (i >= input.length) break;
      const next = input[i++];
      const combined = ((b << 8) | next) & 0x3fff;
      const distance = combined >> 3;
      const length = (combined & 0x07) + 3;
      if (distance === 0 || distance > outPos) {
        // Malformed back-reference; stop copying this pair safely rather than throwing
        continue;
      }
      ensureCapacity(length);
      for (let j = 0; j < length; j++) {
        out[outPos] = out[outPos - distance];
        outPos++;
      }
    } else {
      // 0xC0..0xFF: space + (b ^ 0x80)
      ensureCapacity(2);
      out[outPos++] = 0x20;
      out[outPos++] = b ^ 0x80;
    }
  }

  return out.subarray(0, outPos);
}

/**
 * Simple PalmDOC LZ77 compressor (used primarily in unit tests and synthetic fixtures).
 */
export function compressPalmDoc(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < input.length) {
    // Check space + printable ASCII pair (0xC0..0xFF)
    if (
      i + 1 < input.length &&
      input[i] === 0x20 &&
      input[i + 1] >= 0x40 &&
      input[i + 1] <= 0x7f
    ) {
      out.push(input[i + 1] ^ 0x80);
      i += 2;
      continue;
    }

    // Look for LZ77 match in previous 2047 bytes
    let bestDist = 0;
    let bestLen = 0;
    const windowStart = Math.max(0, i - 2047);
    const maxLen = Math.min(10, input.length - i);
    if (maxLen >= 3) {
      for (let p = i - 1; p >= windowStart; p--) {
        let len = 0;
        while (len < maxLen && input[p + len] === input[i + len]) {
          len++;
        }
        if (len > bestLen && len >= 3) {
          bestLen = len;
          bestDist = i - p;
          if (bestLen === maxLen) break;
        }
      }
    }

    if (bestLen >= 3) {
      const code = 0x8000 | (bestDist << 3) | (bestLen - 3);
      out.push((code >> 8) & 0xff, code & 0xff);
      i += bestLen;
      continue;
    }

    const b = input[i++];
    if (b === 0x00 || (b >= 0x09 && b <= 0x7f)) {
      out.push(b);
    } else {
      // Collect up to 8 raw bytes for 0x01..0x08 escape
      const raw = [b];
      while (
        raw.length < 8 &&
        i < input.length &&
        (input[i] >= 0x80 || (input[i] >= 0x01 && input[i] <= 0x08))
      ) {
        raw.push(input[i++]);
      }
      out.push(raw.length, ...raw);
    }
  }
  return new Uint8Array(out);
}
