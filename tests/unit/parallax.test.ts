import { describe, expect, it } from 'vitest';
import { frameProgress, pictureOffset } from '@/lib/parallax';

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
