// Окна чтения сводки и порядок их чтения. Окна и точки линии хода отсчитываются от конца периода: окно целиком лежит в одной точке.

import type { DigestPeriodPlan } from './api.ts';

export interface DigestWindow {
  /** Номер по времени, 0 — самое раннее окно. */
  index: number;
  fromMs: number;
  toMs: number;
  /** Точка линии хода, в которой лежит окно. */
  bucket: number;
}

export interface DigestLayout {
  windows: DigestWindow[];
  /** Точки линии хода от начала периода; первая может быть короче, если начало сдвинуто сроком хранения. */
  buckets: { fromMs: number; toMs: number }[];
}

/** Окна и точки периода. Последнее окно кончается в toMs, первое может быть короче. */
export function planWindows(fromMs: number, toMs: number, plan: Pick<DigestPeriodPlan, 'bucketMs' | 'windowMs'>): DigestLayout {
  const span = Math.max(0, toMs - fromMs);
  const nb = Math.max(1, Math.ceil(span / plan.bucketMs));
  const buckets = Array.from({ length: nb }, (_, j) => ({ fromMs: Math.max(fromMs, toMs - (nb - j) * plan.bucketMs), toMs: toMs - (nb - j - 1) * plan.bucketMs }));
  const nw = Math.ceil(span / plan.windowMs);
  const windows = Array.from({ length: nw }, (_, k): DigestWindow => {
    const end = toMs - (nw - k - 1) * plan.windowMs;
    return { index: k, fromMs: Math.max(fromMs, end - plan.windowMs), toMs: end, bucket: bucketOf(end - 1, toMs, nb, plan.bucketMs) };
  });
  return { windows, buckets };
}

/** Точка линии хода момента t: от конца периода, вне периода — крайняя. */
export function bucketOf(t: number, toMs: number, count: number, bucketMs: number): number {
  if (t >= toMs) return count - 1;
  return Math.max(0, count - 1 - Math.floor((toMs - t - 1) / bucketMs));
}

function reverseBits(i: number, bits: number): number {
  let r = 0;
  for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
  return r;
}

/**
 * Порядок чтения окон: самое свежее первым, затем середины промежутков (обратный порядок битов). Любое начало порядка
 * ложится по периоду ровно, поэтому оборванное пределом чтение всё равно видит весь период выборкой, а не его конец.
 */
export function spreadOrder(n: number): number[] {
  if (n <= 0) return [];
  let bits = 0;
  while (1 << bits < n) bits++;
  const out: number[] = [];
  for (let i = 0; i < 1 << bits; i++) {
    const r = reverseBits(i, bits);
    if (r < n) out.push(n - 1 - r);
  }
  return out;
}
