// Виды маски в теле и payload записи: подпись «Скрыто маской» под телом. Только коды видов, без значений, мест и счётчиков.
// Проход маски не меняется: первый проход сверяется до и после, второй сам сообщает, какие виды скрыл.

import type { MaskedKinds, ViewRecord } from './api.ts';
import { MASK_KIND_CODES } from './mask-kinds.ts';
import { sectionHits, type SectionHits } from './mask-pass.ts';
import { maskDeepOpeningCards } from './mask-gate.ts';

/** Тело и payload в том же месте записи, что при проходе всей записи: имена полей по пути те же. */
const part = (r: ViewRecord) => ({ sections: { body: r.sections.body, payload: r.sections.payload } });

const sameValue = (a: unknown, b: unknown): boolean => a === b || (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

/**
 * Что первый проход скрыл в теле и payload: запись до прохода и после. Отличие от прохода, который оставляет номера карт, — номер карты,
 * отличие исходного от того прохода — секрет. Часть без изменений второй раз не проходится. Тот же расчёт годится для любого первого
 * прохода зрителя: без прохода отличий нет, у прохода без номеров карт остаются только секреты.
 */
export function firstPassKinds(before: ViewRecord, after: ViewRecord, keep: ReadonlySet<string>): SectionHits {
  const out = sectionHits();
  const body = after.sections.body !== null && before.sections.body !== after.sections.body;
  const payload = after.sections.payload != null && !sameValue(before.sections.payload, after.sections.payload);
  if (!body && !payload) return out;
  const opened = maskDeepOpeningCards(part(before), keep).sections;
  if (body) {
    if (opened.body !== before.sections.body) out.body.add('secrets');
    if (opened.body !== after.sections.body) out.body.add('card_number');
  }
  if (payload) {
    if (!sameValue(opened.payload, before.sections.payload)) out.payload.add('secrets');
    if (!sameValue(opened.payload, after.sections.payload)) out.payload.add('card_number');
  }
  return out;
}

/** Виды обоих проходов по частям, в порядке таблицы видов. Ничего не скрыто — undefined: поля в ответе нет. */
export function maskedKinds(first: SectionHits, second: SectionHits | null): MaskedKinds | undefined {
  const out: MaskedKinds = {};
  for (const key of ['body', 'payload'] as const) {
    const list = MASK_KIND_CODES.filter((k) => first[key].has(k) || second?.[key].has(k));
    if (list.length > 0) out[key] = list;
  }
  return out.body || out.payload ? out : undefined;
}
