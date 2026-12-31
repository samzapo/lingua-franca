import { describe, expect, it } from 'vitest';
import { compressPalmDoc, decompressPalmDoc } from '../src/mobi/palmdoc';

describe('PalmDOC LZ77 codec', () => {
  it('round-trips plain English prose with spaces and punctuation', () => {
    const text =
      'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.';
    const input = new TextEncoder().encode(text);
    const compressed = compressPalmDoc(input);
    const decoded = decompressPalmDoc(compressed);
    expect(new TextDecoder().decode(decoded)).toBe(text);
  });

  it('round-trips repetitive HTML markup using back-references', () => {
    const html = '<p>Hello world! Hello world! Hello world! </p>'.repeat(12);
    const input = new TextEncoder().encode(html);
    const compressed = compressPalmDoc(input);
    expect(compressed.length).toBeLessThan(input.length);
    const decoded = decompressPalmDoc(compressed);
    expect(new TextDecoder().decode(decoded)).toBe(html);
  });

  it('round-trips UTF-8 multibyte characters (smart quotes, em-dash, Cyrillic)', () => {
    const text = '“Well!” thought Alice — ‘Это книга,’ she said.';
    const input = new TextEncoder().encode(text);
    const compressed = compressPalmDoc(input);
    const decoded = decompressPalmDoc(compressed);
    expect(new TextDecoder('utf-8').decode(decoded)).toBe(text);
  });

  it('handles malformed back-reference distances safely without throwing', () => {
    const bad = new Uint8Array([0x80, 0x00, 0x41]); // distance 0 followed by 'A'
    const decoded = decompressPalmDoc(bad);
    expect(new TextDecoder().decode(decoded)).toBe('A');
  });
});
