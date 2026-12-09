// Условие на строку для сводки: только отправки и ответы. Выводится из описания формата записей; не вывелось — читаются все строки.

import type { Filter } from '../backend/index.ts';
import type { Layer, Profile, When } from '../profile/types.ts';

const EXCHANGE_KINDS = new Set(['send', 'response']);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Обязательная подстрока записи с путём path: ключ верхнего уровня объекта JSON, разобранного из всей строки, стоит в ней как `"ключ`.
 * Слой из другого поля (from) или текстовый слой подстроки не дают: ключ там экранирован или его нет вовсе. null — подстроки нет.
 * Ключ, записанный через \uXXXX, условие пропустит; так ключи не пишет ни один известный журнал.
 */
function literalOf(path: string, layers: ReadonlyMap<string, Layer>): string | null {
  const [layerName = '', key] = path.split('.');
  const layer = layers.get(layerName);
  if (!layer || layer.decode !== 'json' || layer.from !== undefined || !key) return null;
  return `"${key}`;
}

/** Первая обязательная подстрока условия: все пути has обязательны, хватает одного. */
function requiredLiteral(when: When | undefined, layers: ReadonlyMap<string, Layer>): string | null {
  for (const p of when?.has ?? []) {
    const lit = literalOf(p, layers);
    if (lit) return lit;
  }
  return null;
}

/**
 * Условие, которое пропускает каждую запись отправки и ответа: у каждого правила вида send и response есть обязательный путь
 * (has у правила или у его варианта) в слое json всей строки. Лишние строки разбор отбросит, а нужная строка не потеряется.
 * null — у какого-то правила такого пути нет или отправок и ответов формат не знает: читаются все строки.
 */
export function exchangeFilter(profile: Profile): Filter | null {
  const literals = new Set<string>();
  let rules = 0;
  for (const v of profile.variants) {
    const layers = new Map<string, Layer>();
    for (const l of profile.layers ?? []) layers.set(l.name, l);
    for (const l of v.layers ?? []) layers.set(l.name, l);
    const own = requiredLiteral(v.when, layers);
    for (const k of v.kinds ?? []) {
      if (!EXCHANGE_KINDS.has(k.kind)) continue;
      rules++;
      const lit = requiredLiteral(k.when, layers) ?? own;
      if (!lit) return null;
      literals.add(lit);
    }
  }
  if (rules === 0) return null;
  const list = [...literals].sort();
  return list.length === 1 ? { kind: 'contains', value: list[0]! } : { kind: 'regex', pattern: list.map(escapeRe).join('|') };
}
