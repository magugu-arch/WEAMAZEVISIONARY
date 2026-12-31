import { describe, expect, it } from 'vitest';
import { frameProgress, pictureOffset, textOffset } from '@/lib/parallax';

describe('parallax fallback maths', () => {
  it('cover progress runs from entering at the bottom to leaving at the top, clamped', () => {
    expect(frameProgress(900, 400, 900, 'cover')).toBe(0); // top edge at viewport bottom
    expect(frameProgress(-400, 400, 900, 'cover')).toBe(1); // bottom edge at viewport top
    expect(frameProgress(250, 400, 900, 'cover')).toBeCloseTo(0.5);
    expect(frameProgress(2000, 400, 900, 'cover')).toBe(0);
    expect(frameProgress(-2000, 400, 900, 'cover')).toBe(1);
  });
  it('entry ends when the whole frame is on screen, or fills it; exit is the reverse', () => {
    expect(frameProgress(900, 400, 900, 'entry')).toBe(0);
    expect(frameProgress(700, 400, 900, 'entry')).toBeCloseTo(0.5);
    expect(frameProgress(500, 400, 900, 'entry')).toBe(1); // bottom edge at viewport bottom
    expect(frameProgress(0, 1500, 900, 'entry')).toBe(1); // taller than the screen: fills it
    expect(frameProgress(0, 900, 900, 'exit')).toBe(0);
    expect(frameProgress(-450, 900, 900, 'exit')).toBeCloseTo(0.5);
    expect(frameProgress(-900, 900, 900, 'exit')).toBe(1);
    expect(frameProgress(-600, 1500, 900, 'exit')).toBe(0); // its end has just come on screen
  });
  it('a picture slides in from above its place, rests, and slides on below it', () => {
    expect(pictureOffset(900, 400, 900, 88)).toBe(-88);
    expect(pictureOffset(700, 400, 900, 88)).toBeCloseTo(-22);
    for (const top of [500, 250, 0]) expect(pictureOffset(top, 400, 900, 88)).toBeCloseTo(0);
    expect(pictureOffset(-200, 400, 900, 88)).toBeCloseTo(22);
    expect(pictureOffset(-400, 400, 900, 88)).toBe(88);
  });
  it('never uncovers a part of the frame that is on screen, whatever the sizes', () => {
    for (const height of [120, 400, 900, 1500]) {
      for (let top = 900; top >= -height; top -= 7) {
        const y = pictureOffset(top, height, 900, height * 0.22);
        const below = Math.max(0, top + height - 900); // px of the frame under the lower edge of the screen
        const above = Math.max(0, -top);
        if (y < 0) expect(-y).toBeLessThanOrEqual(below + 1e-6);
        if (y > 0) expect(y).toBeLessThanOrEqual(above + 1e-6);
      }
    }
  });
});

describe('text on the screen', () => {
  const at = (top: number, vh = 900) => textOffset(top, vh, 88, 36, 32);
  it('rises into place from the lower edge, stands still while it is read, and draws away under the header', () => {
    expect(at(900)).toBe(36);
    expect(at(1400)).toBe(36); // waiting below the screen
    expect(at(720)).toBeCloseTo(9); // half way in, three quarters of the way there
    for (const top of [540, 420, 290]) expect(at(top)).toBeCloseTo(0, 1);
    expect(at(88)).toBe(-32);
    expect(at(-300)).toBe(-32);
  });
  it('never lets a line close up on the one above or below it, on any height of screen', () => {
    for (const vh of [320, 640, 844, 900, 1400, 2400]) {
      for (let top = vh + 50; top > -200; top -= 3) expect(at(top, vh)).toBeGreaterThanOrEqual(at(top - 3, vh) - 1e-9);
    }
  });
});
