// Итог страницы запроса по шагам трассы: решающий шаг, отказы и повторы. Правила те же, что у сводки (search/verdict.ts):
// красным показан только решающий шаг, ошибка попытки, после которой вызов прошёл, — повтор, остальные неудачи — тише.
import type { RequestStatus, ViewRecord } from '../search/api.ts';
import type { Trace, TraceStep } from '../search/trace.ts';
import { callKey, recoveredAttempts, type Attempt } from '../search/verdict.ts';
import { rpcAction } from '../catalog/rpc.ts';
import { catalogOf, markupFailure, type FlowCatalogMarkup } from './catalog.ts';

export type StepFailure = 'error' | 'decline';
/** decisive — шаг решил итог запроса; retry — повтор, после которого тот же вызов прошёл; minor — другая неудача запроса. */
export type StepRole = 'decisive' | 'retry' | 'minor';

export interface StepMark {
  failure: StepFailure;
  role: StepRole;
}

/** Вид неудачи на экране: danger — решающий сбой (красный, один на странице), decline — отказ, retry — повтор, minor — другая неудача. */
export type FailureLook = 'danger' | 'decline' | 'retry' | 'minor';

/** Повтор важнее отказа: попытка уже ничего не решила. */
export const markLook = (m: StepMark): FailureLook => (m.role === 'retry' ? 'retry' : m.failure === 'decline' ? 'decline' : m.role === 'minor' ? 'minor' : 'danger');

export interface TraceVerdict {
  /** Итог по шагам: то же правило, что у статуса сводки; все неудачи сняты повтором — всё равно не успех. */
  status: RequestStatus;
  /** Шаг, решивший итог; null — неудач нет или все сняты повтором. */
  decisive: string | null;
  /** Неудачные шаги: сбой или отказ и роль. */
  marks: ReadonlyMap<string, StepMark>;
}

type ById = ReadonlyMap<string, ViewRecord>;

function records(step: TraceStep, byId: ById): { send: ViewRecord | null; resp: ViewRecord | null; first: ViewRecord | null } {
  const list = step.recordIds.map((id) => byId.get(id)).filter((r): r is ViewRecord => r !== undefined);
  return { send: list.find((r) => r.kind === 'send') ?? null, resp: list.find((r) => r.kind === 'response') ?? null, first: list[0] ?? null };
}

/** Разметка обмена: итог — с ответа, ошибка — с ответа, без неё — с отправки. */
function exchangeMarkup(send: ViewRecord | null, resp: ViewRecord | null): FlowCatalogMarkup | null {
  const cs = send ? catalogOf(send) : null;
  const cr = resp ? catalogOf(resp) : null;
  return cr && cs ? { ...cr, error: cr.error ?? cs.error } : (cr ?? cs);
}

/** Неудача шага по записям и разметке справочника: сбой, отказ или нет. Ответ, который ещё может прийти, неудачей не считается. */
export function stepFailure(step: TraceStep, byId: ById): StepFailure | null {
  const { send, resp, first } = records(step, byId);
  if (step.kind === 'exchange') {
    if (step.noResponse) return step.pending ? null : 'error';
    return markupFailure(exchangeMarkup(send, resp), step.isError);
  }
  return markupFailure(first ? catalogOf(first) : null, step.isError);
}

/** Ключ вызова обмена: метод справочника, без него — адрес и действие. Как в сводке на сервере. */
function exchangeKey(step: TraceStep, byId: ById): string | null {
  const { send, resp } = records(step, byId);
  const method = (send ? catalogOf(send)?.name?.method : null) ?? (resp ? catalogOf(resp)?.name?.method : null);
  if (method) return `m:${method.id}`;
  const action = (send ? rpcAction(send.sections.body) : '') || (resp ? rpcAction(resp.sections.body, { response: true }) : '');
  return callKey(send?.http?.method ?? resp?.http?.method ?? null, send?.http?.uri ?? resp?.http?.uri ?? null, action);
}

/**
 * Итог по шагам трассы. Решающий шаг — первый неудачный обмен, без них — первый другой неудачный шаг (запись с ошибкой, вход, вызов);
 * неудачи попыток, после которых тот же вызов прошёл, не решают.
 */
export function traceVerdict(trace: Trace, byId: ById): TraceVerdict {
  const order = new Map(trace.steps.map((s, i) => [s.id, i]));
  const failures = new Map<string, StepFailure>();
  for (const s of trace.steps) {
    const f = stepFailure(s, byId);
    if (f) failures.set(s.id, f);
  }
  const exchanges = trace.steps.filter((s) => s.kind === 'exchange');
  const retried = new Set<string>();
  if (exchanges.length >= 2 && exchanges.some((s) => failures.has(s.id))) {
    const attempts: Attempt[] = exchanges.map((s) => ({
      key: exchangeKey(s, byId),
      startMs: s.startMs,
      // Шкала тянет шаг без ответа до конца запроса; попытка без ответа кончается там же, где началась, как в сводке.
      endMs: s.noResponse ? s.startMs : s.endMs,
      failed: failures.has(s.id),
      pending: s.noResponse && s.pending,
    }));
    for (const k of recoveredAttempts(attempts)) retried.add(exchanges[k]!.id);
  }
  const candidates = trace.steps
    .filter((s) => failures.has(s.id) && !retried.has(s.id))
    .sort((a, b) => a.startMs - b.startMs || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const decisive = (candidates.find((s) => s.kind === 'exchange') ?? candidates[0])?.id ?? null;
  const marks = new Map<string, StepMark>();
  for (const [id, failure] of failures) marks.set(id, { failure, role: id === decisive ? 'decisive' : retried.has(id) ? 'retry' : 'minor' });
  // Все неудачи сняты повтором: красного шага нет, но запрос всё равно не успешный — ошибка была. Как статус сводки.
  const first = decisive ?? [...failures.keys()].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))[0] ?? null;
  const status: RequestStatus = first === null ? 'success' : failures.get(first) === 'decline' ? 'decline' : 'error';
  return { status, decisive, marks };
}
