// Запрос короткой историей: что делал запрос, на каком шаге и кто что ответил, чем кончилось. И шаги шкалы вокруг решающего шага.
// Только из того, что уже есть на странице: шаги трассы, имена справочника, причины, итог запроса. Новых данных сервер не присылает.
import type { ErrorReason, RequestSummary, Trace, TraceStep, ViewRecord } from '@threadline/core/search';
import { briefReason, catalogLine, catalogReasonView, entryName, stepCatalog, stepIsError, stepVerdict, systemName, undescribedReason, type CatalogReasonView } from '@/features/catalog/names.ts';
import { briefMethod, briefSystem } from '@/features/view/brief.ts';
import i18n from '@/i18n/index.ts';
import { errorParts, meaningOf } from '@/lib/error-text.ts';
import { readableTitle } from '@/lib/path-template.ts';
import { systemLabel } from '@/lib/systems.ts';
import { decisiveFirst, groupReasons, reasonsOverCap, rowAction, type ReasonRow } from './reasons.ts';
import { defaultSelection, stepOutcome } from './trace-model.ts';

// ---------- Решающий шаг ----------

const failed = (x: TraceStep, byId: ReadonlyMap<string, ViewRecord>) => stepIsError(x, stepCatalog(x, byId)) || (x.noResponse && !x.pending);

/**
 * Шаг, который решил исход: тот, что выбирается при открытии из-за ошибки, иначе отправка, которая ещё ждёт ответа.
 * У запроса без ошибок и без ожидания такого шага нет: null.
 */
export function decisiveStep(trace: Trace, byId: ReadonlyMap<string, ViewRecord>, steps: readonly TraceStep[] = trace.steps): string | null {
  const chosen = steps.find((x) => x.id === defaultSelection(trace, byId, steps));
  // Без ошибки по умолчанию выбран вход или первый шаг: исход решал не он.
  const fallback = steps.find((x) => x.kind === 'incoming') ?? steps[0];
  if (chosen && (chosen !== fallback || failed(chosen, byId))) return chosen.id;
  return steps.find((x) => x.kind === 'exchange' && x.noResponse && x.pending)?.id ?? null;
}

/** Шаг при открытии страницы: решающий, а без него — как раньше, вход или первый шаг. */
export function openingStep(trace: Trace, byId: ReadonlyMap<string, ViewRecord>, steps: readonly TraceStep[] = trace.steps): string | null {
  return decisiveStep(trace, byId, steps) ?? defaultSelection(trace, byId, steps);
}

// ---------- Свёрнутые шаги шкалы ----------

const NO_WORDS = { ok: '', pending: '', ignored: '' };

/**
 * Шаг прошёл: ошибки нет, ответ пришёл, итог не «ждёт». Тон итога только успех или спокойный:
 * любой другой тон, в том числе будущий, шаг на виду оставляет.
 */
export function passedStep(step: TraceStep, byId: ReadonlyMap<string, ViewRecord>): boolean {
  if (step.noResponse || step.pending) return false;
  const c = stepCatalog(step, byId);
  if (stepIsError(step, c)) return false;
  const verdict = stepVerdict(step, c);
  if (verdict !== null && verdict !== 'success' && verdict !== 'ignored') return false;
  const tone: string = catalogLine(stepOutcome(step, byId), step, c, NO_WORDS).tone;
  return tone === 'success' || tone === 'neutral';
}

export type TimelineRow = { kind: 'step'; step: TraceStep } | { kind: 'fold'; key: string; steps: TraceStep[]; startMs: number; endMs: number; depth: number };

/**
 * Строки шкалы: два и больше прошедших шага подряд — одна строка. На виду остаются шаги с ошибкой, решающий шаг,
 * первый вход, ожидание ответа и шаги, внутри которых есть такие: путь к ошибке не прячется.
 * opened — шаги, которые уже раскрыли: строка с любым из них раскрыта. Так раскрытое переживает смену режима, где часть логов скрыта.
 */
export function timelineRows(steps: readonly TraceStep[], byId: ReadonlyMap<string, ViewRecord>, decisive: string | null, opened: ReadonlySet<string>): TimelineRow[] {
  const shown = new Set<string>();
  if (decisive) shown.add(decisive);
  const entry = steps.find((s) => s.kind === 'incoming');
  if (entry) shown.add(entry.id);
  const parent = new Map(steps.map((s) => [s.id, s.parentId]));
  const passed = new Map(steps.map((s) => [s.id, passedStep(s, byId)]));
  for (const s of steps) {
    if (passed.get(s.id) && !shown.has(s.id)) continue;
    for (let up = parent.get(s.id) ?? null; up !== null && !shown.has(up); up = parent.get(up) ?? null) shown.add(up);
  }
  const rows: TimelineRow[] = [];
  let run: TraceStep[] = [];
  const flush = () => {
    const key = run[0]?.id;
    if (key !== undefined && run.length >= 2 && !run.some((s) => opened.has(s.id))) {
      rows.push({ kind: 'fold', key, steps: run, startMs: Math.min(...run.map((s) => s.startMs)), endMs: Math.max(...run.map((s) => s.endMs)), depth: Math.min(...run.map((s) => s.depth)) });
    } else for (const step of run) rows.push({ kind: 'step', step });
    run = [];
  };
  for (const step of steps) {
    if (passed.get(step.id) && !shown.has(step.id)) {
      run.push(step);
      continue;
    }
    flush();
    rows.push({ kind: 'step', step });
  }
  flush();
  return rows;
}

// ---------- Фраза ----------

/** Решающая часть фразы: кто и что ответил на каком шаге. */
export interface StoryStep {
  /** Шаг на странице: нажатие выбирает его. null — шага нет, часть не нажимается. */
  id: string | null;
  how: 'answer' | 'no-answer' | 'waiting' | 'unread';
  /** Имя системы; null — неизвестна. */
  system: string | null;
  /** Шаг — обмен с внешней системой: без имени это «внешняя система». */
  external: boolean;
  /** Что ответили: текст причины или итога; null — своих слов нет. */
  outcome: string | null;
  /** Название шага: у Бизнеса, когда текста нет. */
  name?: string | null;
  index: number | null;
  total: number | null;
}

/** Решающая часть словами: «система «Шлюз оплаты» ответила «cancelled» на шаге 5 из 6». */
export function stepPhrase(s: StoryStep): string {
  const t = i18n.t;
  // Общее «Внешняя система» вместо имени: слова о системе без имени.
  const system = s.system && s.system !== briefSystem(null) ? s.system : null;
  const placed = s.index !== null && s.total !== null;
  const at = placed ? ` ${t('request.story.at', { index: s.index, total: s.total })}` : '';
  if (s.how === 'waiting') return system ? t('request.story.waiting', { system, at }) : t('request.story.waitingAny', { at });
  if (s.how === 'unread') return system ? t('request.story.unread', { system }) : t('request.story.unreadAny');
  if (s.how === 'no-answer') return system ? t('request.story.noAnswer', { system, at }) : t('request.story.noAnswerAny', { at });
  if (s.outcome) {
    if (system) return t('request.story.answered', { system, outcome: s.outcome, at });
    return s.external ? t('request.story.answeredAny', { outcome: s.outcome, at }) : t('request.story.failed', { outcome: s.outcome, at });
  }
  if (s.name) return placed ? t('request.story.stepFailedAt', { step: s.name, index: s.index, total: s.total }) : t('request.story.stepFailed', { step: s.name });
  if (system) return t('request.story.answeredError', { system, at });
  return s.external ? t('request.story.answeredErrorAny', { at }) : t('request.story.failedAny', { at });
}

/** Итог запроса после решающего шага: текст правила итога у входа, иначе общие слова по статусу. */
export function resultWords(status: RequestSummary['status'], entryText: string | null = null): string {
  if (status === 'error') return entryText ?? i18n.t('request.story.result.error');
  if (status === 'decline') return entryText ?? i18n.t('request.story.result.decline');
  return i18n.t('request.story.result.success');
}

/** Что делал запрос: название входа из справочника, иначе путь; без входа — «Фоновый запрос». */
export function requestSubject(s: RequestSummary, brief: boolean): string {
  if (!s.incoming) return i18n.t('request.backgroundTitle');
  const uri = `${s.incoming.method} ${s.incoming.path}`;
  return entryName(s) ?? (brief ? briefMethod({ uri }) : readableTitle(uri));
}

export interface RequestStory {
  kind: 'error' | 'pending' | 'success';
  step: StoryStep | null;
  /** Чем кончился запрос; у ожидания и успеха null. */
  result: string | null;
  /** Коды причины: только в «Подробно». */
  codes: string[];
  /** Сколько одинаковых причин в решающей строке. */
  count: number;
  action: string | null;
  /** Строка причин, из которой взята фраза; -1 — фраза по самому шагу. Остальные строки раскрываются списком. */
  row: number;
  /** Подпись источника этой строки: «Ошибка внешней системы». */
  label: CatalogReasonView['label'] | null;
  source: CatalogReasonView['source'] | null;
  /** У успеха: сколько шагов прошло. */
  passed: number;
}

/** Адрес обмена, как его называет причина: «POST host:port/path». */
const targetOf = (step: TraceStep, byId: ReadonlyMap<string, ViewRecord>) => byId.get(step.recordIds[0] ?? '')?.title.replace(/ → \d{3}$/, '') ?? null;

/** Исходная причина строки: по тексту, как rowAction. */
const reasonOf = (row: ReasonRow, reasons: readonly ErrorReason[], views: readonly CatalogReasonView[]) => reasons[views.findIndex((v) => v.message === row.view.message)] ?? null;

export interface StoryInput {
  s: RequestSummary;
  trace: Trace;
  byId: ReadonlyMap<string, ViewRecord>;
  brief: boolean;
  /** Решающий шаг страницы. */
  decisive: string | null;
  /** Номер шага на графе и всего шагов. */
  stepNumber?: { order: ReadonlyMap<string, number>; total: number } | undefined;
  /** Операции обменов по адресу: «getCard» вместо пути в «Кратко». */
  operations: ReadonlyMap<string, string>;
}

/** Причины в порядке блока: ошибки, сверх обрезки сервера, ожидание. */
export function orderedReasons(s: RequestSummary, records: Iterable<ViewRecord>, restricted: boolean): ErrorReason[] {
  return [...decisiveFirst(s.reasons.filter((r) => r.kind !== 'pending')), ...reasonsOverCap(s, records, restricted), ...s.reasons.filter((r) => r.kind === 'pending')];
}

/**
 * История запроса для строки над схемой. Фраза о решающем шаге берётся из строки причин с тем же обменом;
 * у внутренней ошибки — из первой строки; если строки для шага нет, из итога самого шага.
 */
export function requestStory({ s, trace, byId, brief, decisive, stepNumber, operations }: StoryInput, rows: readonly ReasonRow[], reasons: readonly ErrorReason[], views: readonly CatalogReasonView[]): RequestStory {
  const step = decisive ? (trace.steps.find((x) => x.id === decisive) ?? null) : null;
  const total = stepNumber?.total ?? trace.steps.filter((x) => x.kind !== 'log').length;
  const index = step ? (stepNumber?.order.get(step.id) ?? null) : null;
  const errors = views.some((v) => v.source !== 'pending') || s.status === 'error' || s.status === 'decline' || (step !== null && failed(step, byId));
  const base = { codes: [] as string[], count: 1, action: null as string | null, row: -1, label: null, source: null, passed: total };
  const target = step ? targetOf(step, byId) : null;
  const match = target ? rows.findIndex((r) => r.view.target === target) : -1;
  // Внутренняя ошибка без адреса: у шага-лога своих слов нет, фраза из первой строки.
  const row = match >= 0 ? match : rows.length > 0 && (!step || (step.kind !== 'exchange' && !rows[0]!.view.target)) ? 0 : -1;
  const entry = trace.steps.find((x) => x.kind === 'incoming' && x.parentId === null);
  const entryOutcome = entry && entry !== step ? stepCatalog(entry, byId)?.outcome : null;
  const result = errors ? resultWords(s.status, entryOutcome?.kind === 'error' ? entryOutcome.text : null) : null;
  const kind: RequestStory['kind'] = errors ? 'error' : step || rows.length > 0 ? 'pending' : 'success';

  if (row >= 0) {
    const r = rows[row]!;
    const v = r.view;
    const reason = reasonOf(r, reasons, views);
    const short = brief ? briefReason(v, (v.target && operations.get(v.target)) || null) : null;
    const plain = reason ? undescribedReason(reason) : false;
    // Строка про этот шаг: нажатие выбирает его, номер его. Строка без шага — фраза без номера.
    const linked = step !== null && (match >= 0 || row === 0);
    const story: StoryStep = {
      id: linked ? step.id : null,
      how: v.source === 'pending' ? 'waiting' : reason?.kind === 'no-response' ? 'no-answer' : 'answer',
      // Запись уровня ERROR — ошибка самого сервиса, а не ответ системы.
      system: reason?.kind === 'level' ? null : short ? short.system : v.system,
      external: !!v.target || reason?.kind === 'http' || reason?.kind === 'business' || reason?.kind === 'outcome' || reason?.kind === 'no-response',
      // Общие слова вместо текста («Внешняя система ответила ошибкой») — не ответ системы: фраза без кавычек.
      outcome: plain ? null : short ? short.message : v.message,
      index: linked ? index : null,
      total: linked ? total : null,
    };
    return { ...base, kind, step: story, result, codes: short || plain ? [] : v.codes, count: r.count, action: rowAction(r, reasons, views), row, label: v.label, source: v.source };
  }
  if (step) {
    const c = stepCatalog(step, byId);
    const label = catalogLine(stepOutcome(step, byId), step, c, NO_WORDS).label;
    const parts = label ? errorParts(label) : { message: '', codes: [] };
    // Общее слово итога («Ошибка») не ответ системы.
    const message = label && label.toLowerCase() !== i18n.t('requests.status.error').toLowerCase() ? (brief ? meaningOf(label) : parts.message) : null;
    const host = step.kind === 'exchange' ? step.system : null;
    const story: StoryStep = {
      id: step.id,
      how: step.noResponse ? (step.pending ? 'waiting' : 'no-answer') : 'answer',
      system: systemName(c) ?? (host ? (brief ? briefSystem(host) : systemLabel(host)) : null),
      external: step.kind === 'exchange',
      outcome: step.noResponse ? null : message,
      index,
      total,
    };
    return { ...base, kind, step: story, result, codes: brief ? [] : parts.codes, action: c?.outcome?.action ?? c?.error?.action ?? null };
  }
  return { ...base, kind, step: null, result };
}

/** Строки причин страницы: те же, что в блоке причин. */
export function reasonRows(s: RequestSummary, byId: ReadonlyMap<string, ViewRecord>, restricted: boolean): { reasons: ErrorReason[]; views: CatalogReasonView[]; rows: ReasonRow[] } {
  const reasons = orderedReasons(s, byId.values(), restricted);
  const views = reasons.map((r) => catalogReasonView(r));
  return { reasons, views, rows: groupReasons(views) };
}

/** Фраза целиком текстом, как её читает человек: для проверок слов без разметки. */
export function storyText(subject: string, story: Pick<RequestStory, 'kind' | 'step' | 'result' | 'passed'>, durationMs: number, duration: (ms: number) => string): string {
  if (story.kind === 'success') return `${subject}: ${story.passed > 0 ? i18n.t(story.passed === 2 ? 'request.story.passedBoth' : 'request.story.passed', { count: story.passed, duration: duration(durationMs) }) : i18n.t('request.story.passedPlain', { duration: duration(durationMs) })}`;
  return [subject, story.step ? stepPhrase(story.step) : null, story.result].filter(Boolean).join(' → ');
}
