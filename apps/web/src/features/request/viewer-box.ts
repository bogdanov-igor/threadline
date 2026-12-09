// Размер и место окна тела: столько, сколько просит содержимое, в пределах прежнего окна почти на весь экран.
import type { Rect, Viewport } from './window-rect.ts';

/** Меньше окно не бывает: строка инструментов и пять строк кода помещаются. На узком экране — сколько есть. */
export const VIEWER_MIN = { width: 640, height: 240 };
/** Уже этого экрана поля у краёв узкие. */
const NARROW = 768;
/** Длиннее строка точно не поместится в самое широкое окно: её ширину не меряем. */
export const MEASURE_MAX_CHARS = 600;

interface Margins {
  side: number;
  top: number;
  bottom: number;
}

const marginsOf = (v: Viewport): Margins => (v.width < NARROW ? { side: 8, top: 8, bottom: 8 } : { side: 28, top: 28, bottom: 24 });

export interface ViewerLimits {
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
}

/** Самое большое окно — прежнее: поля 28 px по бокам и сверху, 24 px снизу, на узком экране 8 px. */
export function viewerLimits(v: Viewport): ViewerLimits {
  const m = marginsOf(v);
  const maxWidth = Math.max(0, v.width - 2 * m.side);
  const maxHeight = Math.max(0, v.height - m.top - m.bottom);
  return { minWidth: Math.min(VIEWER_MIN.width, maxWidth), maxWidth, minHeight: Math.min(VIEWER_MIN.height, maxHeight), maxHeight };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Ширина окна для такой ширины содержимого; Infinity — самое широкое. */
export function viewerWidth(need: number, v: Viewport): number {
  const { minWidth, maxWidth } = viewerLimits(v);
  return Math.round(clamp(Number.isNaN(need) ? maxWidth : need, minWidth, maxWidth));
}

/**
 * Окно по содержимому: need — ширина самой длинной строки с полями и высота шапок со всеми строками, Infinity — самое большое.
 * Содержимое выше экрана получает и самую большую ширину: длинное тело читается в большом окне, а не узкой колонкой.
 * Новое окно по центру экрана. prev — где окно стоит сейчас: по ширине оно снова по центру, а шапка остаётся на своей высоте,
 * пока окно помещается под ней; выросшее окно поднимается ровно настолько, чтобы влезть.
 */
export function viewerBox(need: { width: number; height: number }, v: Viewport, prev: Rect | null): Rect {
  const m = marginsOf(v);
  const { minHeight, maxWidth, maxHeight } = viewerLimits(v);
  const long = Number.isNaN(need.height) || need.height > maxHeight;
  const width = long ? maxWidth : viewerWidth(need.width, v);
  const height = long ? maxHeight : Math.round(Math.max(minHeight, need.height));
  const lowest = v.height - m.bottom - height;
  const y = prev ? clamp(prev.y, m.top, lowest) : Math.max(m.top, Math.min(lowest, Math.round((v.height - height) / 2)));
  return { x: Math.round((v.width - width) / 2), y: Math.max(0, y), width, height };
}

/** Самая длинная строка текста; null — длиннее MEASURE_MAX_CHARS: окно и так самое широкое. Табуляция считается восемью пробелами. */
export function longestLine(text: string): string | null {
  let best = '';
  for (let from = 0; from <= text.length; ) {
    const at = text.indexOf('\n', from);
    const end = at < 0 ? text.length : at;
    if (end - from > best.length) {
      const line = text.slice(from, end).replace(/\t/g, '        ');
      if (line.length > MEASURE_MAX_CHARS) return null;
      if (line.length > best.length) best = line;
    }
    if (at < 0) break;
    from = at + 1;
  }
  return best;
}
