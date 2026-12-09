import { describe, expect, it } from 'vitest';
import { longestLine, MEASURE_MAX_CHARS, VIEWER_MIN, viewerBox, viewerLimits, viewerWidth } from './viewer-box.ts';

const WIDE = { width: 1780, height: 1000 };
const LAPTOP = { width: 1280, height: 800 };
const TABLET = { width: 768, height: 1024 };
const PHONE = { width: 390, height: 844 };

describe('окно тела по содержимому', () => {
  it('самое большое — прежнее окно почти на весь экран, на узком экране поля 8 px', () => {
    expect(viewerLimits(WIDE)).toEqual({ minWidth: 640, maxWidth: 1724, minHeight: 240, maxHeight: 948 });
    expect(viewerLimits(TABLET)).toEqual({ minWidth: 640, maxWidth: 712, minHeight: 240, maxHeight: 972 });
    expect(viewerLimits(PHONE)).toEqual({ minWidth: 374, maxWidth: 374, minHeight: 240, maxHeight: 828 });
  });

  it('несколько коротких строк — маленькое окно по центру экрана', () => {
    expect(viewerBox({ width: 300, height: 180 }, WIDE, null)).toEqual({ x: 570, y: 380, width: VIEWER_MIN.width, height: VIEWER_MIN.height });
    expect(viewerBox({ width: 820.4, height: 455.6 }, LAPTOP, null)).toEqual({ x: 230, y: 172, width: 820, height: 456 });
  });

  it('длинное содержимое — самое большое окно; Infinity и NaN тоже', () => {
    for (const need of [{ width: 5000, height: 4000 }, { width: Infinity, height: Infinity }, { width: NaN, height: NaN }]) {
      expect(viewerBox(need, WIDE, null)).toEqual({ x: 28, y: 28, width: 1724, height: 948 });
    }
    expect(viewerBox({ width: Infinity, height: Infinity }, TABLET, null)).toEqual({ x: 28, y: 28, width: 712, height: 972 });
    expect(viewerBox({ width: Infinity, height: Infinity }, PHONE, null)).toEqual({ x: 8, y: 8, width: 374, height: 828 });
  });

  it('ширина по самой длинной строке, высота по строкам; выше экрана — самое большое окно и по ширине', () => {
    const wide = viewerBox({ width: 5000, height: 300 }, WIDE, null);
    expect([wide.width, wide.height, wide.x, wide.y]).toEqual([1724, 300, 28, 350]);
    expect(viewerBox({ width: 700, height: 948 }, WIDE, null)).toEqual({ x: 540, y: 28, width: 700, height: 948 });
    expect(viewerBox({ width: 700, height: 949 }, WIDE, null)).toEqual({ x: 28, y: 28, width: 1724, height: 948 });
    expect(viewerBox({ width: 0, height: Infinity }, LAPTOP, null)).toEqual({ x: 28, y: 28, width: 1224, height: 748 });
  });

  it('смена содержимого: шапка на месте, ширина снова по центру; выросшее окно поднимается ровно настолько, чтобы влезть', () => {
    const small = viewerBox({ width: 300, height: 300 }, WIDE, null);
    expect(small.y).toBe(350);
    const wider = viewerBox({ width: 1200, height: 500 }, WIDE, small);
    expect(wider).toEqual({ x: 290, y: 350, width: 1200, height: 500 });
    const taller = viewerBox({ width: 1200, height: 800 }, WIDE, wider);
    expect(taller.y).toBe(1000 - 24 - 800);
    expect(taller.y + taller.height).toBe(976);
    const longest = viewerBox({ width: 1200, height: 9000 }, WIDE, taller);
    expect(longest).toEqual({ x: 28, y: 28, width: 1724, height: 948 });
    // Снова короткое: окно не прыгает вниз, шапка там же.
    expect(viewerBox({ width: 300, height: 200 }, WIDE, longest)).toEqual({ x: 570, y: 28, width: 640, height: 240 });
  });

  it('экран стал меньше: окно в пределах, шапка не выше верхнего поля', () => {
    const big = viewerBox({ width: 1600, height: 900 }, WIDE, null);
    const after = viewerBox({ width: 1600, height: 900 }, LAPTOP, big);
    expect(after).toEqual({ x: 28, y: 28, width: 1224, height: 748 });
    const tiny = viewerBox({ width: 1600, height: 900 }, { width: 300, height: 200 }, after);
    expect(tiny.x).toBeGreaterThanOrEqual(0);
    expect(tiny.y).toBeGreaterThanOrEqual(0);
    expect(tiny.x + tiny.width).toBeLessThanOrEqual(300);
    expect(tiny.y + tiny.height).toBeLessThanOrEqual(200);
  });

  it('ширина отдельно: в пределах экрана, целые пиксели', () => {
    expect(viewerWidth(0, WIDE)).toBe(640);
    expect(viewerWidth(901.6, WIDE)).toBe(902);
    expect(viewerWidth(Infinity, LAPTOP)).toBe(1224);
  });
});

describe('самая длинная строка', () => {
  it('по числу знаков, табуляция — восемь пробелов', () => {
    expect(longestLine('{\n  "a": 1,\n  "long": "value"\n}')).toBe('  "long": "value"');
    expect(longestLine('')).toBe('');
    expect(longestLine('one line')).toBe('one line');
    expect(longestLine('a\n\tb\nccc')).toBe('        b');
    expect(longestLine('x\r\nyy\n')).toBe('x\r');
  });

  it('строка длиннее предела не меряется: окно и так самое широкое', () => {
    expect(longestLine(`short\n${'x'.repeat(MEASURE_MAX_CHARS + 1)}\nshort`)).toBeNull();
    expect(longestLine('x'.repeat(MEASURE_MAX_CHARS))).toHaveLength(MEASURE_MAX_CHARS);
  });
});
