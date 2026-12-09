// Сводка и статус запроса.
import type { ErrorReason, RequestSummary, ViewRecord } from './api.ts';
import { businessError } from './business.ts';
import { withoutHtml } from './html-text.ts';
import { rpcAction } from '../catalog/rpc.ts';
import {
  bodyOf,
  callTitle,
  clipTitle,
  incomingOf,
  pairExchanges,
  sortRecords,
  statusOf,
  WARNING_LEVEL,
  type ParsedRecord,
} from './records.ts';
import { callKey, decisiveReason, recoveredAttempts, statusOfReasons } from './verdict.ts';

export { businessError };

export interface SummarizeOptions {
  match: 'exact' | 'inexact';
  /** Конец прочитанного для запроса, мс: окно пакета по now или время последней строки оборванного пакета. */
  readEndMs: number;
  incomplete: boolean;
}

/** Отправка без ответа — ошибка, только если записи полные и с отправки до конца прочитанного прошло больше этого. */
export const NO_RESPONSE_AFTER_MS = 30_000;

export const MAX_REASONS = 5;

/** Отправка без ответа ещё может получить ответ: записи неполные или до конца прочитанного меньше 30 с. */
export function isPendingSend(
  sendMs: number,
  opts: Pick<SummarizeOptions, 'readEndMs' | 'incomplete'>,
): boolean {
  return opts.incomplete || opts.readEndMs - sendMs <= NO_RESPONSE_AFTER_MS;
}

/** Проставляет pending отправкам без ответа по тому же правилу, что summarize. Возвращает новые записи. */
export function markPending(
  records: ViewRecord[],
  opts: Pick<SummarizeOptions, 'readEndMs' | 'incomplete'>,
): ViewRecord[] {
  return records.map((r) =>
    r.http?.noResponse ? { ...r, http: { ...r.http, pending: isPendingSend(r.timeMs, opts) } } : r,
  );
}

export function summarize(cid: string, records: ParsedRecord[], opts: SummarizeOptions): RequestSummary {
  const sorted = sortRecords(records);
  const firstMs = sorted[0]?.timeMs ?? 0;
  const lastMs = sorted[sorted.length - 1]?.timeMs ?? firstMs;
  const incomingRec = sorted.find((r) => r.kind === 'incoming');

  const pairs = pairExchanges(sorted);
  const answered = new Set(pairs.values());
  // Тексты причин маскируются до обрезки до 200 символов; correlation_id и request_id запроса остаются.
  const keep = new Set([cid]);
  for (const r of records) if (r.requestId) keep.add(r.requestId);
  const text = (s: string) => clipTitle(s, keep);
  const all: ErrorReason[] = [];
  // Запись каждой причины: по ней снимаются ошибки попыток, после которых вызов прошёл.
  const at: number[] = [];
  const push = (i: number, reason: ErrorReason) => {
    all.push(reason);
    at.push(i);
  };
  sorted.forEach((r, i) => {
    if ((r.levelNum ?? 0) >= WARNING_LEVEL) push(i, { kind: 'level', text: text(withoutHtml(r.message) || (r.level ?? '')) });
    if (r.kind === 'response') {
      const status = statusOf(r);
      if (status !== null && status >= 400) push(i, { kind: 'http', text: text(`HTTP ${status} · ${callTitle(r)}`) });
      const body = bodyOf(r);
      const business = body === null ? null : businessError(body);
      if (business) push(i, { kind: 'business', text: text(`${business} · ${callTitle(r)}`) });
    }
    if (r.kind === 'send' && !answered.has(i)) {
      push(
        i,
        isPendingSend(r.timeMs, opts)
          ? { kind: 'pending', text: text(`ответ ещё не пришёл · ${callTitle(r)}`) }
          : { kind: 'no-response', text: text(`ответ не найден · ${callTitle(r)}`) },
      );
    }
  });
  const retried = retriedRecords(sorted, pairs, reasonsAt(all, at), (send, resp) => {
    const s = send === null ? null : sorted[send]!;
    const a = resp === null ? null : sorted[resp]!;
    const action = (s ? rpcAction(bodyOf(s)) : '') || (a ? rpcAction(bodyOf(a), { response: true }) : '');
    return callKey(s?.method ?? a?.method ?? null, s?.uri ?? a?.uri ?? null, action);
  });
  const reasons = markRetried(all, at, retried);

  const status = statusOfReasons(reasons);
  const external = sorted.some((r) => r.kind === 'call' || r.kind === 'send' || r.kind === 'response');
  const kind = !incomingRec ? 'background' : !external && status === 'success' ? 'maybe-cached' : 'incoming';

  return {
    correlationId: cid,
    firstMs,
    lastMs,
    durationMs: Math.round((lastMs - firstMs) * 1000) / 1000,
    incoming: incomingRec ? incomingOf(incomingRec) : null,
    component: requestComponent(sorted, incomingRec),
    recordCount: records.length,
    status,
    kind,
    reasons: capReasons(reasons),
    match: opts.match,
    incomplete: opts.incomplete,
  };
}

/** Причины записей повторов с отметкой retried: в списке они остаются, итог решают, только если других нет. */
export function markRetried(all: readonly ErrorReason[], at: readonly number[], retried: ReadonlySet<number>): ErrorReason[] {
  return all.map((r, k) => (retried.has(at[k]!) && r.kind !== 'pending' ? { ...r, retried: true as const } : r));
}

/** Что известно о причинах записей: у записи есть настоящая причина, у отправки без ответа — ожидание. */
export interface RecordReasons {
  failed: (i: number) => boolean;
  pending: (i: number) => boolean;
}

/** Причины по записям: all[k] записана у записи at[k]. */
export function reasonsAt(all: readonly ErrorReason[], at: readonly number[]): RecordReasons {
  const failed = new Set<number>();
  const pending = new Set<number>();
  all.forEach((r, k) => (r.kind === 'pending' ? pending : failed).add(at[k]!));
  return { failed: (i) => failed.has(i), pending: (i) => pending.has(i) };
}

/**
 * Записи обменов, ошибки которых сняты повтором: тот же вызов потом прошёл (recoveredAttempts). Обмен — отправка с ответом
 * или ответ без отправки, по порядку записей; pairs — индекс ответа → индекс отправки. key — ключ вызова по отправке и ответу.
 */
export function retriedRecords(
  sorted: readonly { kind: string; timeMs: number }[],
  pairs: ReadonlyMap<number, number>,
  reasons: RecordReasons,
  key: (send: number | null, resp: number | null) => string | null,
): Set<number> {
  const sendToResp = new Map<number, number>();
  for (const [resp, send] of pairs) sendToResp.set(send, resp);
  const list: { send: number | null; resp: number | null }[] = [];
  sorted.forEach((r, i) => {
    if (r.kind === 'send') list.push({ send: i, resp: sendToResp.get(i) ?? null });
    else if (r.kind === 'response' && !pairs.has(i)) list.push({ send: null, resp: i });
  });
  const failed = (e: (typeof list)[number]) => (e.send !== null && reasons.failed(e.send)) || (e.resp !== null && reasons.failed(e.resp));
  const out = new Set<number>();
  // Ключи считаются, только когда повтор возможен: действие ищется в теле.
  if (list.length < 2 || !list.some(failed)) return out;
  const attempts = list.map((e) => ({
    key: key(e.send, e.resp),
    startMs: sorted[e.send ?? e.resp!]!.timeMs,
    endMs: sorted[e.resp ?? e.send!]!.timeMs,
    failed: failed(e),
    pending: e.resp === null && e.send !== null && reasons.pending(e.send),
  }));
  for (const k of recoveredAttempts(attempts)) {
    const e = list[k]!;
    if (e.send !== null) out.add(e.send);
    if (e.resp !== null) out.add(e.resp);
  }
  return out;
}

/**
 * До MAX_REASONS причин в порядке времени. Решающая причина остаётся всегда: она называет итог. pending — не причина ошибки:
 * такие занимают только места, оставшиеся после настоящих причин, иначе запрос «ошибка» мог бы остаться без причины.
 */
export function capReasons(all: ErrorReason[]): ErrorReason[] {
  const real = all.filter((r) => r.kind !== 'pending');
  const keep = new Set(real.slice(0, MAX_REASONS));
  const decisive = decisiveReason(all);
  if (decisive && !keep.has(decisive)) {
    keep.delete(real[MAX_REASONS - 1]!);
    keep.add(decisive);
  }
  let room = MAX_REASONS - keep.size;
  for (const r of all) {
    if (room === 0) break;
    if (r.kind === 'pending') {
      keep.add(r);
      room--;
    }
  }
  return all.filter((r) => keep.has(r));
}

/** Компонент первой записи приложения (не шлюза); иначе входящей записи; иначе первой записи. */
function requestComponent(sorted: ParsedRecord[], incoming: ParsedRecord | undefined): string | null {
  const app = sorted.find((r) => !r.gateway && r.component);
  if (app) return app.component;
  if (incoming) return incoming.component;
  return sorted[0]?.component ?? null;
}
