// Единственная точка, где решается, работают ли маски. Всё, что маскирует данные на выходе, берёт функции отсюда:
// записи, сводки и страницы запроса и операции, показ скрытого, короткие ссылки, сводная страница и CSV,
// «Неизвестное» справочника, ошибки хранилища в ответах и журнале сервера, текст для тикета в браузере,
// подсказки «что останется скрытым» и закрытие номеров на странице из лога в браузере, а также проверки
// «значение похоже на скрываемое». Напрямую masking.ts, mask-pass.ts и функции таблицы mask-kinds.ts зовут только они сами.
// MASKS_ON в сервере всегда true (build-flags.ts), и тогда каждая функция ниже — та же самая функция
// masking.ts, mask-pass.ts или mask-kinds.ts, без обёртки. false бывает только в сборке приложения для компьютера:
// там функции возвращают значение как есть, ничего не скрыто. Новая функция маскирования добавляется сюда же,
// иначе mask-gate.test.ts назовёт её импорт в обход этого файла. Состояние масок для ответов и интерфейса — masksOn
// отсюда же: сам флаг больше никто не читает.

import { MASKS_ON } from '../build-flags.ts';
import * as base from './masking.ts';
import * as kinds from './mask-pass.ts';
import * as table from './mask-kinds.ts';

const same = <T>(value: T): T => value;

/** Маски работают. false — только в сборке приложения для компьютера: сервер говорит это браузеру в /api/auth/me. */
export const masksOn: boolean = MASKS_ON;

export const maskText: typeof base.maskText = MASKS_ON ? base.maskText : (s) => s;
export const maskDeep: typeof base.maskDeep = MASKS_ON ? base.maskDeep : same;
export const maskDeepOpeningCards: typeof base.maskDeepOpeningCards = MASKS_ON ? base.maskDeepOpeningCards : same;
export const notingHiddenCards: typeof base.notingHiddenCards = MASKS_ON ? base.notingHiddenCards : (fn) => ({ value: fn(), cardHidden: false });
export const maskPan: typeof base.maskPan = MASKS_ON ? base.maskPan : (digits) => digits;

export const maskKindsText: typeof kinds.maskKindsText = MASKS_ON ? kinds.maskKindsText : (s) => s;
export const maskKindsDeep: typeof kinds.maskKindsDeep = MASKS_ON ? kinds.maskKindsDeep : (v) => v;
export const maskKindsEnvelope: typeof kinds.maskKindsEnvelope = MASKS_ON ? kinds.maskKindsEnvelope : same;
export const formatKind: typeof kinds.formatKind = MASKS_ON ? kinds.formatKind : (_kind, raw) => raw;
export const maskKindsRecord: typeof kinds.maskKindsRecord = MASKS_ON
  ? kinds.maskKindsRecord
  : (r) => ({ record: { ...r }, hits: new Set(), sections: kinds.sectionHits(), openSections: null });
export const openRecordOf: typeof kinds.openRecordOf = MASKS_ON
  ? kinds.openRecordOf
  : (r) => ({ id: r.id, uri: r.http?.uri ?? null, sections: r.sections, raw: r.raw });

export const kindsStayingHidden: typeof table.kindsStayingHidden = MASKS_ON ? table.kindsStayingHidden : () => [];
export const hiddenInDetails: typeof table.hiddenInDetails = MASKS_ON ? table.hiddenInDetails : () => false;
