import { describe, expect, it } from 'vitest';
import {
  PAGE_GESTURE_IGNORE_SELECTOR,
  classifySwipeGesture,
  classifyTapZone,
} from '../src/ui/pageGestures';

describe('classifySwipeGesture', () => {
  it('maps right swipe to page back (-1) and left swipe to page forward (1)', () => {
    expect(classifySwipeGesture(90, 5, 180)).toBe(-1);
    expect(classifySwipeGesture(-90, -8, 220)).toBe(1);
    expect(classifySwipeGesture(52, 0, 600)).toBe(-1);
    expect(classifySwipeGesture(-52, 0, 0)).toBe(1);
  });

  it('ignores short swipes, vertical/diagonal scrolls, and slow drags', () => {
    expect(classifySwipeGesture(51, 0, 150)).toBe(0);
    expect(classifySwipeGesture(-40, 2, 120)).toBe(0);
    // Diagonal vertical scroll (|dx| < |dy| * 1.5)
    expect(classifySwipeGesture(60, 50, 180)).toBe(0);
    expect(classifySwipeGesture(-80, 60, 180)).toBe(0);
    // Too slow (likely dragging text selection handles)
    expect(classifySwipeGesture(120, 4, 650)).toBe(0);
    expect(classifySwipeGesture(-120, 4, -10)).toBe(0);
  });
});

describe('classifyTapZone', () => {
  it('maps left side to back (-1), right side to forward (1), and center to no-op (0)', () => {
    // 390px mobile viewport
    expect(classifyTapZone(12, 0, 390)).toBe(-1);
    expect(classifyTapZone(130, 0, 390)).toBe(-1);
    expect(classifyTapZone(195, 0, 390)).toBe(0);
    expect(classifyTapZone(260, 0, 390)).toBe(1);
    expect(classifyTapZone(385, 0, 390)).toBe(1);

    // Offset desktop container
    expect(classifyTapZone(250, 100, 1000)).toBe(-1);
    expect(classifyTapZone(600, 100, 1000)).toBe(0);
    expect(classifyTapZone(900, 100, 1000)).toBe(1);
  });

  it('ignores out-of-bounds or zero-width coordinates', () => {
    expect(classifyTapZone(-5, 0, 390)).toBe(0);
    expect(classifyTapZone(395, 0, 390)).toBe(0);
    expect(classifyTapZone(50, 0, 0)).toBe(0);
  });
});

describe('PAGE_GESTURE_IGNORE_SELECTOR', () => {
  it('excludes interactive controls, word tokens, peek pills, and overlays', () => {
    for (const part of [
      'button',
      '.ru-word',
      '.fallback-en-word',
      '.para-peek-btn',
      '.gloss-card',
      '.selection-card',
      '.neural-block.showing-orig',
    ]) {
      expect(PAGE_GESTURE_IGNORE_SELECTOR).toContain(part);
    }
  });
});
