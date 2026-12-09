// Окна сводки: от конца периода, окно в одной точке линии хода, порядок чтения ровно по периоду.
import { describe, expect, it } from 'vitest';
import { DIGEST_PERIODS } from './api.ts';
import { bucketOf, planWindows, spreadOrder } from './windows.ts';

const H = 3_600_000;
const T = Date.UTC(2026, 10, 2, 9, 30, 0);

describe('окна и точки', () => {
  it('неделя: 84 окна по 2 часа в 7 точках по суткам, последнее окно кончается в конце периода', () => {
    const { windows, buckets } = planWindows(T - 7 * 24 * H, T, DIGEST_PERIODS['7d']);
    expect(windows).toHaveLength(84);
    expect(buckets).toHaveLength(7);
    expect(windows.at(-1)).toEqual({ index: 83, fromMs: T - 2 * H, toMs: T, bucket: 6 });
    expect(windows[0]).toEqual({ index: 0, fromMs: T - 168 * H, toMs: T - 166 * H, bucket: 0 });
    for (const w of windows) {
      const b = buckets[w.bucket]!;
      expect(w.fromMs >= b.fromMs && w.toMs <= b.toMs).toBe(true);
    }
  });

  it('начало, сдвинутое сроком хранения: первое окно и первая точка короче', () => {
    const { windows, buckets } = planWindows(T - 30 * H - 10 * 60_000, T, DIGEST_PERIODS['30d']);
    expect(buckets).toHaveLength(2);
    expect(buckets[0]).toEqual({ fromMs: T - 30 * H - 10 * 60_000, toMs: T - 24 * H });
    expect(windows[0]!.fromMs).toBe(T - 30 * H - 10 * 60_000);
    expect(windows[0]!.toMs).toBe(T - 30 * H);
    expect(windows.map((w) => w.bucket)).toEqual([0, 0, 1, 1, 1, 1]);
  });

  it('точка момента: конец периода — последняя, раньше начала — первая', () => {
    expect(bucketOf(T, T, 24, H)).toBe(23);
    expect(bucketOf(T - 1, T, 24, H)).toBe(23);
    expect(bucketOf(T - H, T, 24, H)).toBe(23);
    expect(bucketOf(T - H - 1, T, 24, H)).toBe(22);
    expect(bucketOf(T - 100 * H, T, 24, H)).toBe(0);
  });
});

describe('порядок чтения', () => {
  it('каждое окно один раз, самое свежее первым', () => {
    for (const n of [1, 2, 7, 96, 168, 180]) {
      const order = spreadOrder(n);
      expect(order).toHaveLength(n);
      expect(new Set(order).size).toBe(n);
      expect(order[0]).toBe(n - 1);
    }
    expect(spreadOrder(0)).toEqual([]);
  });

  it('любое начало порядка ложится по периоду ровно: в каждой четверти своя доля окон', () => {
    const n = 168;
    const order = spreadOrder(n);
    for (const take of [8, 16, 42, 84]) {
      const quarters = [0, 0, 0, 0];
      for (const i of order.slice(0, take)) quarters[Math.floor((i * 4) / n)]!++;
      for (const q of quarters) expect(Math.abs(q - take / 4)).toBeLessThanOrEqual(Math.max(2, take / 8));
    }
  });
});
