// Счёт сводки: обмены запроса из размеченных записей и их сложение по методам. Чистые функции, без хранилища и времени.

import { hostLabel, uriParts } from '../catalog/host.ts';
import type { CatalogError, ViewRecord } from '../search/api.ts';
import { businessFact } from '../search/business.ts';
import { DIGEST_FAILURES, failuresOf, MAX_DIGEST_ROWS, type DigestCounts, type DigestError, type DigestExample, type DigestOutcome, type DigestRow, type DigestTotals } from './api.ts';

/** Причина сбоя без счётчика. */
export type DigestCause = Omit<DigestError, 'count'>;

/** Обмен для сводки: отправка с ответом, ответ без отправки или отправка без ответа. */
export interface ExchangeFact {
  rowKey: string;
  system: { key: string; name: string } | null;
  method: { id: number; name: string } | null;
  host: string | null;
  /** Начало обмена: время отправки, у ответа без отправки — время ответа. По нему обмен относится к окну. */
  atMs: number;
  /** null — не считать: отправка без ответа у края прочитанного, её ответ посчитает соседнее окно. */
  outcome: DigestOutcome | null;
  cause: DigestCause | null;
}

const MAX_CODE = 40;

/** Ключ строки: метод из справочника или хост, на котором методы не узнаны. */
export const rowKeyOf = (system: ExchangeFact['system'], method: ExchangeFact['method'], host: string | null): string =>
  method ? `m:${method.id}` : `h:${system?.key ?? ''}|${host ?? ''}`;

const clipCode = (code: string | null): string | null => (code === null ? null : code.length > MAX_CODE ? `${code.slice(0, MAX_CODE - 1)}…` : code);

/** Причина без правила: HTTP-статус от 400, иначе код ошибки из ответа, иначе общий признак. */
function plainCause(http: number | null, code: string | null): DigestCause {
  if (http !== null && http >= 400) return { kind: 'http', title: null, http, code: null };
  if (code !== null && code !== '') return { kind: 'code', title: null, http: null, code: clipCode(code) };
  return { kind: 'other', title: null, http: null, code: null };
}

/**
 * Причина по разметке справочника. Заголовок — только из справочника: у правила итога текст шаблона может нести значения
 * из ответа, поэтому берётся safeTitle (текст без мест подстановки или заголовок правила ошибки).
 */
function catalogCause(e: CatalogError): DigestCause {
  const title = e.rule?.kind === 'outcome' ? (e.safeTitle ?? null) : e.rule ? e.title : null;
  if (title) return { kind: 'rule', title, http: null, code: null };
  return plainCause(e.raw.http, e.raw.code);
}

function nameOf(r: ViewRecord): Pick<ExchangeFact, 'system' | 'method' | 'host'> {
  const name = r.catalog?.name ?? null;
  const system = name?.system ? { key: name.system.key, name: name.system.name } : null;
  const method = name?.method ? { id: name.method.id, name: name.method.name } : null;
  const host = name?.host ?? hostLabel(uriParts(r.http?.uri ?? null));
  return { system, method, host };
}

/** Итог ответа: правило итога справочника, иначе ошибка по признакам ответа, иначе успех. Без справочника — признаки записи. */
function responseOutcome(r: ViewRecord): { outcome: DigestOutcome; cause: DigestCause | null } {
  const c = r.catalog;
  if (c?.outcome) {
    if (c.outcome.kind === 'ignore') return { outcome: 'success', cause: null };
    // Правило итога «ошибка» вместе с правилом ошибки «отказ» — отказ, как на странице запроса.
    if (c.outcome.kind === 'error' && c.error?.severity === 'decline') return { outcome: 'decline', cause: null };
    const outcome = c.outcome.kind;
    if (!DIGEST_FAILURES.has(outcome)) return { outcome, cause: null };
    return { outcome, cause: c.error ? catalogCause(c.error) : plainCause(r.http?.status ?? null, null) };
  }
  if (c?.error) {
    if (c.error.severity === 'ok') return { outcome: 'success', cause: null };
    // Отказ считается отдельно от сбоев: штатный ответ партнёра, а не поломка.
    if (c.error.severity === 'decline') return { outcome: 'decline', cause: null };
    return { outcome: 'error', cause: catalogCause(c.error) };
  }
  // Справочника нет (поля catalog нет вовсе): ошибка — HTTP от 400 или признак ошибки в теле, как у сводки запроса.
  if (c === undefined && r.isError) {
    const status = r.http?.status ?? null;
    const body = r.sections.body;
    return { outcome: 'error', cause: plainCause(status, body ? (businessFact(body)?.code ?? null) : null) };
  }
  return { outcome: 'success', cause: null };
}

/**
 * Обмены запроса из записей после markPending и annotateRecords. Ответ несёт итог обмена; отправка без ответа — сбой «ответа нет»,
 * а у края прочитанного — «ответ ещё не пришёл». live — край прочитанного совпадает с текущим временем: только тогда такая отправка
 * считается ожидающей. Иначе её ответ лежит за окном, и обмен посчитает соседнее окно.
 */
export function exchangeFacts(view: readonly ViewRecord[], opts: { live: boolean }): ExchangeFact[] {
  const byId = new Map(view.map((r) => [r.id, r]));
  const out: ExchangeFact[] = [];
  for (const r of view) {
    if (r.kind === 'response') {
      const send = r.http?.pairId ? byId.get(r.http.pairId) : undefined;
      // Имя по отправке: у неё действие RPC и метод, ответ их часто не повторяет. Разметка у пары одна и та же.
      const names = nameOf(send?.catalog?.name ? send : r);
      const { outcome, cause } = responseOutcome(r);
      out.push({ rowKey: rowKeyOf(names.system, names.method, names.host), ...names, atMs: send?.timeMs ?? r.timeMs, outcome, cause });
    } else if (r.kind === 'send' && r.http?.noResponse) {
      const names = nameOf(r);
      const pending = r.http.pending;
      out.push({
        rowKey: rowKeyOf(names.system, names.method, names.host),
        ...names,
        atMs: r.timeMs,
        outcome: pending ? (opts.live ? 'pending' : null) : 'error',
        cause: pending ? null : { kind: 'no-response', title: null, http: null, code: null },
      });
    }
  }
  return out;
}

// ---------- Сложение ----------

interface RowAcc {
  key: string;
  system: ExchangeFact['system'];
  method: ExchangeFact['method'];
  hosts: Map<string, number>;
  total: number;
  counts: DigestCounts;
  trend: DigestCounts[];
  causes: Map<string, DigestError>;
  failed: DigestExample[];
  other: DigestExample[];
}

const EXAMPLES = 3;
const TOP_ERRORS = 3;

const causeKey = (c: DigestCause) => JSON.stringify([c.kind, c.title, c.http, c.code]);

/** Пример в список свежих: один запрос — один раз, не больше EXAMPLES. */
function keepExample(list: DigestExample[], ex: DigestExample): void {
  const at = list.findIndex((x) => x.correlationId === ex.correlationId);
  if (at >= 0) {
    if (list[at]!.toMs >= ex.toMs) return;
    list.splice(at, 1);
  }
  list.push(ex);
  list.sort((a, b) => b.toMs - a.toMs);
  if (list.length > EXAMPLES) list.length = EXAMPLES;
}

const add = (counts: DigestCounts, k: DigestOutcome, n = 1) => {
  counts[k] = (counts[k] ?? 0) + n;
};

export const bySeverity = (a: Pick<DigestRow, 'failures' | 'total' | 'key'>, b: Pick<DigestRow, 'failures' | 'total' | 'key'>): number =>
  b.failures - a.failures || b.total - a.total || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** Сложение обменов по строкам таблицы. Порядок add не важен: результат зависит только от набора обменов. */
export class DigestAggregator {
  readonly #buckets: number;
  readonly #rows = new Map<string, RowAcc>();

  constructor(buckets: number) {
    this.#buckets = buckets;
  }

  get size(): number {
    return this.#rows.size;
  }

  /** Обмен с итогом в точку bucket. example — запрос обмена, если его можно открыть по correlation_id. */
  add(fact: ExchangeFact & { outcome: DigestOutcome }, bucket: number, example: Omit<DigestExample, 'outcome'> | null): void {
    let row = this.#rows.get(fact.rowKey);
    if (!row) {
      row = { key: fact.rowKey, system: fact.system, method: fact.method, hosts: new Map(), total: 0, counts: {}, trend: Array.from({ length: this.#buckets }, () => ({})), causes: new Map(), failed: [], other: [] };
      this.#rows.set(fact.rowKey, row);
    }
    if (fact.host) row.hosts.set(fact.host, (row.hosts.get(fact.host) ?? 0) + 1);
    row.total++;
    add(row.counts, fact.outcome);
    const point = row.trend[Math.min(Math.max(bucket, 0), this.#buckets - 1)];
    if (point) add(point, fact.outcome);
    const failed = DIGEST_FAILURES.has(fact.outcome);
    if (failed && fact.cause) {
      const k = causeKey(fact.cause);
      const c = row.causes.get(k);
      if (c) c.count++;
      else row.causes.set(k, { ...fact.cause, count: 1 });
    }
    if (example) keepExample(failed ? row.failed : row.other, { ...example, outcome: fact.outcome });
  }

  /** Строки по убыванию сбоев, затем обменов; не больше limit. Итог — по всем строкам. */
  result(limit = MAX_DIGEST_ROWS): { rows: DigestRow[]; totals: DigestTotals } {
    const rows: DigestRow[] = [...this.#rows.values()].map((r) => ({
      key: r.key,
      system: r.system,
      method: r.method,
      host: topHost(r.hosts),
      total: r.total,
      counts: { ...r.counts },
      failures: failuresOf(r.counts),
      trend: r.trend.map((p) => ({ ...p })),
      errors: [...r.causes.values()].sort((a, b) => b.count - a.count || causeKey(a).localeCompare(causeKey(b))).slice(0, TOP_ERRORS).map((e) => ({ ...e })),
      examples: [...r.failed, ...r.other.filter((x) => !r.failed.some((f) => f.correlationId === x.correlationId))].slice(0, EXAMPLES),
    }));
    rows.sort(bySeverity);
    const counts: DigestCounts = {};
    let total = 0;
    const systems = new Set<string>();
    for (const r of rows) {
      total += r.total;
      for (const [k, n] of Object.entries(r.counts) as [DigestOutcome, number][]) add(counts, k, n);
      systems.add(r.system?.key ?? `host:${r.host ?? ''}`);
    }
    return { rows: rows.slice(0, limit), totals: { total, counts, failures: failuresOf(counts), systems: systems.size, rows: rows.length } };
  }
}

function topHost(hosts: ReadonlyMap<string, number>): string | null {
  let best: string | null = null;
  let n = 0;
  for (const [h, c] of hosts) {
    if (c > n || (c === n && best !== null && h < best)) {
      best = h;
      n = c;
    }
  }
  return best;
}
