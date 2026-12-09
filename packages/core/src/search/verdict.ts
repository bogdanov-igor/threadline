// Итог запроса: решающая причина, отказ и повторы. Одно правило у сводки на сервере, у страницы запроса и у графа.
// Решающая — первая неудача обмена: запись приложения о ней обычно пишет уже следствие. Без неудач обменов — первая запись с ошибкой.
// Ошибка попытки, после которой тот же вызов прошёл, — повтор: решающей она становится, только если других неудач нет.
// Тогда запрос всё равно «Сбой» (ошибка была), но красного шага на странице нет.
import type { ErrorReason, RequestStatus } from './api.ts';

/** Допуск пересечения попыток, мс: как у веток графа. */
const OVERLAP_MS = 1;

/** Попытка вызова для поиска повторов. */
export interface Attempt {
  /** Ключ вызова (callKey): одинаковый у попыток одного вызова. null — повтором не считается. */
  key: string | null;
  startMs: number;
  endMs: number;
  /** Сбой, отказ или ответ не найден. */
  failed: boolean;
  /** Ответ ещё может прийти: попытка не упала, но и не прошла. */
  pending: boolean;
}

/**
 * Неудачные попытки, после которых тот же вызов прошёл: индексы в list. Повторы — попытки одного ключа подряд, каждая не раньше
 * конца предыдущей; последняя с ответом и без ошибки. Одновременные вызовы одного метода повторами не считаются.
 */
export function recoveredAttempts(list: readonly Attempt[]): Set<number> {
  const order = list.map((_, i) => i).sort((a, b) => list[a]!.startMs - list[b]!.startMs || a - b);
  const out = new Set<number>();
  let i = 0;
  while (i < order.length) {
    const head = list[order[i]!]!;
    let end = head.endMs;
    let j = i + 1;
    while (head.key !== null && j < order.length) {
      const next = list[order[j]!]!;
      if (next.key !== head.key || next.startMs < end - OVERLAP_MS) break;
      end = Math.max(end, next.endMs);
      j++;
    }
    const last = list[order[j - 1]!]!;
    if (j - i >= 2 && !last.failed && !last.pending) {
      for (let k = i; k < j - 1; k++) if (list[order[k]!]!.failed) out.add(order[k]!);
    }
    i = j;
  }
  return out;
}

/** Ключ вызова без справочника: метод, хост и путь без строки запроса, действие SOAP или JSON-RPC. Адреса нет — null. */
export function callKey(method: string | null, uri: string | null, action: string): string | null {
  if (!uri) return null;
  const at = uri.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/[?#].*$/s, '');
  return `${(method ?? '').toUpperCase()} ${at}|${action}`;
}

/**
 * Причина, решившая итог запроса: первая причина обмена, без неё — первая причина-запись. Причина повтора — только если других нет.
 * Ожидание ответа причиной не считается.
 */
export function decisiveReason<R extends Pick<ErrorReason, 'kind' | 'retried'>>(reasons: readonly R[]): R | null {
  const real = reasons.filter((r) => r.kind !== 'pending');
  const own = real.filter((r) => !r.retried);
  return own.find((r) => r.kind !== 'level') ?? own[0] ?? real[0] ?? null;
}

/** Итог по причинам: причин нет — успех; решающая причина — отказ по справочнику — отказ; иначе сбой. */
export function statusOfReasons(reasons: readonly ErrorReason[]): RequestStatus {
  const d = decisiveReason(reasons);
  return d === null ? 'success' : d.error?.severity === 'decline' ? 'decline' : 'error';
}
