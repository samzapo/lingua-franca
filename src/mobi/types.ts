export type InlineStyle = 'normal' | 'italic' | 'bold' | 'bold-italic';

export interface TextRun {
  text: string;
  style: InlineStyle;
}

export type BlockKind = 'heading1' | 'heading2' | 'heading3' | 'paragraph' | 'blockquote' | 'list-item' | 'divider';

export interface BookBlock {
  kind: BlockKind;
  runs: TextRun[];
  /** Plain text concatenated from runs (useful for search/stats) */
  text: string;
}

export interface BookChapter {
  id: string;
  title: string;
  blocks: BookBlock[];
  wordCount: number;
}

export interface BookMetadata {
  title: string;
  author: string;
  publisher?: string;
  description?: string;
  language?: string;
  format: 'epub' | 'mobi' | 'azw' | 'prc' | 'html' | 'txt' | 'sample';
  encoding?: string;
  compression?: string;
}

export interface ParsedBook {
  /** Stable fingerprint used for persisting reading position in localStorage */
  id: string;
  metadata: BookMetadata;
  chapters: BookChapter[];
  totalWords: number;
  warnings: string[];
}
