// Сводка в интерфейсе: подписи строк и причин, точки линии хода, файл CSV. Чистые функции над ответом сервера.
import { DIGEST_FAILURES, planWindows, type DigestError, type DigestRow, type DigestState } from '@threadline/core/digest';
import type { TFunction } from 'i18next';

/** Доля сбоев от 0 до 1; без обращений — 0. */
export const shareOf = (failures: number, total: number): number => (total > 0 ? failures / total : 0);

/** Подпись строки: система и метод. Без системы — хост (у Бизнеса хоста нет: общие слова). */
export function rowName(t: TFunction, r: Pick<DigestRow, 'system' | 'method' | 'host' | 'key'>): { system: string; method: string | null; named: boolean } {
  if (r.system) return { system: r.system.name, method: r.method?.name ?? null, named: r.method !== null };
  if (r.host) return { system: r.host, method: null, named: false };
  return { system: t(r.key === 'unknown' ? 'digest.row.unknownSystems' : 'digest.row.unknownSystem'), method: null, named: false };
}

/** Причина сбоя одной строкой: заголовок правила справочника, иначе общие слова и код. */
export function causeText(t: TFunction, e: Pick<DigestError, 'kind' | 'title' | 'http' | 'code'>): string {
  switch (e.kind) {
    case 'rule':
      return e.title ?? t('digest.cause.untitled');
    case 'http':
      return e.http !== null ? t('digest.cause.http', { status: e.http }) : t('digest.cause.other');
    case 'code':
      return e.code !== null ? t('digest.cause.code', { code: e.code }) : t('digest.cause.other');
    case 'no-response':
      return t('digest.cause.noResponse');
    default:
      return t('digest.cause.other');
  }
}

export interface TrendPoint {
  fromMs: number;
  toMs: number;
  total: number;
  failures: number;
  /** Прочитанная доля точки, от 0 до 1. */
  coverage: number;
}

/** Точки линии хода строки: границы — как у сервера, от конца периода. */
export function trendOf(row: Pick<DigestRow, 'trend'>, s: Pick<DigestState, 'period' | 'coverage'>): TrendPoint[] {
  const { buckets } = planWindows(s.period.fromMs, s.period.toMs, { bucketMs: s.period.bucketMs, windowMs: s.period.bucketMs });
  return buckets.map((b, i) => {
    const c = row.trend[i] ?? {};
    let total = 0;
    let failures = 0;
    for (const [k, n] of Object.entries(c)) {
      total += n ?? 0;
      if (DIGEST_FAILURES.has(k as never)) failures += n ?? 0;
    }
    return { fromMs: b.fromMs, toMs: b.toMs, total, failures, coverage: s.coverage.buckets[i] ?? 0 };
  });
}

/** Строка с наибольшим числом сбоев: о ней первая фраза сводки. Без сбоев — null. */
export const leaderOf = (rows: readonly DigestRow[]): DigestRow | null => {
  const top = rows[0];
  return top && top.failures > 0 ? top : null;
};

/** Ячейка CSV: кавычки, если в значении разделитель, кавычка или перевод строки. Ведущие = + - @ гасятся: таблица не примет значение за формулу. */
function cell(v: string | number): string {
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Таблица в CSV: заголовок и строки как на экране. Хост — только если он есть хотя бы у одной строки. */
export function digestCsv(t: TFunction, s: Pick<DigestState, 'rows'>): string {
  const withHost = s.rows.some((r) => r.host !== null);
  const head = [
    t('digest.csvColumns.system'),
    t('digest.csvColumns.method'),
    ...(withHost ? [t('digest.csvColumns.host')] : []),
    t('digest.csvColumns.calls'),
    t('digest.csvColumns.failures'),
    t('digest.csvColumns.declines'),
    t('digest.csvColumns.share'),
    t('digest.csvColumns.success'),
    t('digest.csvColumns.pending'),
    t('digest.csvColumns.errors'),
    t('digest.csvColumns.examples'),
  ];
  const lines = s.rows.map((r) => {
    const name = rowName(t, r);
    return [
      name.system,
      name.method ?? (r.system ? t('digest.row.otherMethods') : ''),
      ...(withHost ? [r.host ?? ''] : []),
      r.total,
      r.failures,
      r.counts.decline ?? 0,
      (Math.round(shareOf(r.failures, r.total) * 1000) / 10).toFixed(1),
      r.counts.success ?? 0,
      r.counts.pending ?? 0,
      r.errors.map((e) => `${causeText(t, e)} × ${e.count}`).join('; '),
      r.examples.map((x) => x.correlationId).join(' '),
    ];
  });
  // Метка порядка байтов: таблица с кириллицей открывается без выбора кодировки.
  return `\uFEFF${[head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** Имя файла CSV: проект, среда, период и дата конца в UTC. */
export const csvName = (project: string, env: string, s: Pick<DigestState, 'period'>): string =>
  `summary-${project}-${env}-${s.period.preset}-${new Date(s.period.toMs).toISOString().slice(0, 10)}.csv`;
