// Сводка для роли «Бизнес»: названия систем и методов из справочника и числа. Ответ собирается из явного списка полей,
// поэтому новое поле само не уйдёт. Хостов, HTTP-статусов, кодов из ответов и текста ошибок нет.
// Строки, которые у Бизнеса неотличимы (методы не из справочника на разных хостах), складываются в одну. Браузер этот файл не импортирует.

import { bySeverity } from './aggregate.ts';
import { DIGEST_FAILURES, failuresOf, type DigestCounts, type DigestError, type DigestExample, type DigestOutcome, type DigestRow, type DigestState } from './api.ts';

const countsOf = (c: DigestCounts): DigestCounts => {
  const out: DigestCounts = {};
  for (const [k, n] of Object.entries(c) as [DigestOutcome, number][]) if (typeof n === 'number') out[k] = n;
  return out;
};

const sum = (a: DigestCounts, b: DigestCounts): DigestCounts => {
  const out = countsOf(a);
  for (const [k, n] of Object.entries(b) as [DigestOutcome, number][]) if (typeof n === 'number') out[k] = (out[k] ?? 0) + n;
  return out;
};

/** Причина: заголовок правила справочника или «ответа нет»; признаки из ответа — одной общей причиной без значений. */
function businessError(e: DigestError): DigestError {
  if (e.kind === 'rule' && e.title) return { kind: 'rule', title: e.title, http: null, code: null, count: e.count };
  if (e.kind === 'no-response') return { kind: 'no-response', title: null, http: null, code: null, count: e.count };
  return { kind: 'other', title: null, http: null, code: null, count: e.count };
}

const exampleOf = (x: DigestExample): DigestExample => ({ correlationId: x.correlationId, fromMs: x.fromMs, toMs: x.toMs, outcome: x.outcome });

/** Ключ строки у Бизнеса: метод, иначе система, иначе одна строка на все системы не из справочника. */
const businessKey = (r: DigestRow): string => (r.method ? `m:${r.method.id}` : r.system ? `s:${r.system.key}` : 'unknown');

function mergeErrors(list: readonly DigestError[]): DigestError[] {
  const by = new Map<string, DigestError>();
  for (const e of list.map(businessError)) {
    const k = `${e.kind}|${e.title ?? ''}`;
    const had = by.get(k);
    if (had) had.count += e.count;
    else by.set(k, e);
  }
  return [...by.values()].sort((a, b) => b.count - a.count).slice(0, 3);
}

function businessRow(group: readonly DigestRow[]): DigestRow {
  const first = group[0]!;
  const counts = group.reduce<DigestCounts>((acc, r) => sum(acc, r.counts), {});
  const trend = first.trend.map((_, i) => group.reduce<DigestCounts>((acc, r) => sum(acc, r.trend[i] ?? {}), {}));
  const examples = group
    .flatMap((r) => r.examples)
    .sort((a, b) => Number(DIGEST_FAILURES.has(b.outcome)) - Number(DIGEST_FAILURES.has(a.outcome)) || b.toMs - a.toMs)
    .filter((x, i, all) => all.findIndex((y) => y.correlationId === x.correlationId) === i)
    .slice(0, 3)
    .map(exampleOf);
  return {
    key: businessKey(first),
    system: first.system ? { key: first.system.key, name: first.system.name } : null,
    method: first.method ? { id: first.method.id, name: first.method.name } : null,
    host: null,
    total: group.reduce((n, r) => n + r.total, 0),
    counts,
    failures: failuresOf(counts),
    trend,
    errors: mergeErrors(group.flatMap((r) => r.errors)),
    examples,
  };
}

/** Состояние сводки для Бизнеса: те же числа, без технических имён. Подробности ошибки хранилища не уходят. */
export function businessDigest(s: DigestState): DigestState {
  const groups = new Map<string, DigestRow[]>();
  for (const r of s.rows) {
    const k = businessKey(r);
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  const rows = [...groups.values()].map(businessRow).sort(bySeverity);
  const c = s.coverage;
  return {
    id: s.id,
    status: s.status,
    period: { preset: s.period.preset, fromMs: s.period.fromMs, toMs: s.period.toMs, bucketMs: s.period.bucketMs, retentionDays: s.period.retentionDays },
    startedAt: s.startedAt,
    finishedAt: s.finishedAt,
    progress: { windowsDone: s.progress.windowsDone, windowsTotal: s.progress.windowsTotal },
    coverage: {
      linesRead: c.linesRead,
      share: c.share,
      buckets: [...c.buckets],
      windowsRead: c.windowsRead,
      windowsTotal: c.windowsTotal,
      windowsSkipped: c.windowsSkipped,
      stoppedBy: c.stoppedBy,
      filtered: c.filtered,
      limits: { maxLines: c.limits.maxLines, maxSeconds: c.limits.maxSeconds },
    },
    catalog: s.catalog,
    totals: { total: s.totals.total, counts: countsOf(s.totals.counts), failures: s.totals.failures, systems: s.totals.systems, rows: s.totals.rows - s.rows.length + rows.length },
    rows,
    error: s.error ? { code: s.error.code, ...(s.error.retryAfterSeconds !== undefined ? { retryAfterSeconds: s.error.retryAfterSeconds } : {}) } : null,
  };
}
