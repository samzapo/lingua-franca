export type PageTurnDirection = -1 | 0 | 1;

export interface SwipeOptions {
  /** Minimum horizontal travel (px) to trigger a page turn. */
  minDistance?: number;
  /** Minimum |dx| / |dy| ratio so diagonal vertical scrolls do not flip pages. */
  minHorizontalRatio?: number;
  /** Maximum duration (ms) for a deliberate swipe gesture. */
  maxDurationMs?: number;
}

export interface TapZoneOptions {
  /** Left fraction [0, leftFraction) turns one page back. */
  leftFraction?: number;
  /** Right fraction (rightFraction, 1] turns one page forward. */
  rightFraction?: number;
}

/**
 * Map a touch swipe delta to a page turn direction:
 * - Right swipe (dx > 0) -> -1 (one page back)
 * - Left swipe (dx < 0)  ->  1 (one page forward)
 */
export function classifySwipeGesture(
  dx: number,
  dy: number,
  dtMs: number,
  opts: SwipeOptions = {}
): PageTurnDirection {
  const minDistance = opts.minDistance ?? 52;
  const minHorizontalRatio = opts.minHorizontalRatio ?? 1.5;
  const maxDurationMs = opts.maxDurationMs ?? 600;

  if (dtMs < 0 || dtMs > maxDurationMs) return 0;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < minDistance) return 0;
  if (absX < absY * minHorizontalRatio) return 0;

  return dx > 0 ? -1 : 1;
}

/**
 * Map a tap horizontal coordinate inside a reader surface to a page turn direction:
 * - Left side  -> -1 (one page back)
 * - Right side ->  1 (one page forward)
 * - Center     ->  0 (no-op safe zone)
 */
export function classifyTapZone(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  opts: TapZoneOptions = {}
): PageTurnDirection {
  if (rectWidth <= 0) return 0;
  const leftFraction = opts.leftFraction ?? 0.35;
  const rightFraction = opts.rightFraction ?? 0.65;
  const rel = (clientX - rectLeft) / rectWidth;
  if (rel < 0 || rel > 1) return 0;
  if (rel < leftFraction) return -1;
  if (rel > rightFraction) return 1;
  return 0;
}

export const PAGE_GESTURE_IGNORE_SELECTOR = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  'label',
  '.ru-word',
  '.fallback-en-word',
  '.para-peek-btn',
  '.paper-btn',
  '.gloss-card',
  '.selection-card',
  '.drawer',
  '.popover',
  '.neural-block.showing-orig',
].join(', ');
