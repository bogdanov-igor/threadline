// Повторы в списке запросов: одинаковые успешные запросы подряд, например опрос статуса раз в секунду, сворачиваются в одну строку.
// Только по уже загруженным строкам, в том порядке, в каком их показывает список. Сбой, отказ и пометки повтор прерывают: они всегда видны.
import { rowKey, type RequestSummary } from '@threadline/core/search';
import { titleTemplate } from '@/lib/path-template.ts';

/** Сворачивается повтор не короче стольких запросов. */
export const MIN_REPEAT = 3;
/** Соседние запросы повтора не дальше друг от друга: сворачивается опрос, а не одинаковые запросы, разнесённые на часы. */
export const REPEAT_GAP_MS = 5 * 60_000;

export interface RepeatRun {
  /** Ключ строки самого свежего запроса: пока список дочитывается, он не меняется, пакеты второго прохода идут от свежих к старым. */
  id: string;
  /** От новых к старым, как в списке. */
  rows: RequestSummary[];
}

/** Элемент списка: строка запроса или свёрнутый повтор. index — место первой строки в исходном списке. */
export type ListItem = { kind: 'row'; row: RequestSummary; index: number } | { kind: 'run'; run: RepeatRun; index: number };

/**
 * Ключ повтора: среда, метод, шаблон пути, компонент и итог со всеми пометками строки. null — строка не сворачивается: сбой и отказ,
 * запрос без входа, «ответ ещё не пришёл» и «записи неполные» говорят о том, что нужно увидеть.
 */
export function repeatKey(r: RequestSummary): string | null {
  if (r.status !== 'success' || !r.incoming || r.incomplete) return null;
  if (r.reasons.some((x) => x.kind === 'pending')) return null;
  const t = titleTemplate(`${r.incoming.method} ${r.incoming.path}`);
  return JSON.stringify([r.env ?? '', t.method ?? r.incoming.method, t.host ?? '', t.template, r.component ?? '', r.status, r.match, r.kind]);
}

/**
 * Строки списка с повторами: подряд от MIN_REPEAT строк с одним ключом, в один день (days — подпись дня каждой строки)
 * и не дальше REPEAT_GAP_MS друг от друга.
 */
export function listItems(rows: readonly RequestSummary[], days: readonly (string | null)[] = []): ListItem[] {
  const keys = rows.map(repeatKey);
  const out: ListItem[] = [];
  for (let i = 0; i < rows.length; ) {
    const key = keys[i];
    let end = i + 1;
    if (key !== null) {
      while (end < rows.length && keys[end] === key && days[end] === days[i] && Math.abs(rows[end - 1]!.firstMs - rows[end]!.firstMs) <= REPEAT_GAP_MS) end++;
    }
    if (end - i >= MIN_REPEAT) {
      out.push({ kind: 'run', run: { id: rowKey(rows[i]!), rows: rows.slice(i, end) }, index: i });
    } else {
      for (let k = i; k < end; k++) out.push({ kind: 'row', row: rows[k]!, index: k });
    }
    i = end;
  }
  return out;
}

/** Повтор, в котором есть строка с этим ключом. */
export function runOf(items: readonly ListItem[], key: string): RepeatRun | null {
  for (const it of items) if (it.kind === 'run' && it.run.rows.some((r) => rowKey(r) === key)) return it.run;
  return null;
}
