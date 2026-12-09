import { formatBody } from '@threadline/core/search';
import { describe, expect, it } from 'vitest';
import { collapsedStarts, foldedByDefault, foldRegions, hidesAny, linesOf, type FoldRegion } from './folding.ts';

const json = (v: unknown) => formatBody(JSON.stringify(v)).text;
const at = (regions: readonly FoldRegion[], start: number) => regions.find((r) => r.start === start)!;

describe('области свёртки', () => {
  it('объекты и массивы JSON: уровень, число потомков, закрывающая строка', () => {
    const text = json({ a: { b: [1, 2, 3], c: {} }, d: 1 });
    // {
    //   "a": {
    //     "b": [
    //       1, 2, 3 — по строке
    //     ],
    //     "c": {}
    //   },
    //   "d": 1
    // }
    const regions = foldRegions(text, 'json');
    expect(regions.map((r) => [r.start, r.close, r.level, r.count, r.kind])).toEqual([
      [0, 10, 0, 2, 'object'],
      [1, 8, 1, 2, 'object'],
      [2, 6, 2, 3, 'array'],
    ]);
  });

  it('элементы XML; элемент с одним текстом в одну строку не сворачивается', () => {
    const text = formatBody('<Envelope><Body><resp><code>0</code><items><i>1</i><i>2</i></items></resp></Body></Envelope>').text;
    const regions = foldRegions(text, 'xml');
    expect(regions.map((r) => [r.level, r.count, r.kind])).toEqual([
      [0, 1, 'xml'],
      [1, 1, 'xml'],
      [2, 2, 'xml'],
      [3, 2, 'xml'],
    ]);
  });

  it('обрезанное тело: области без закрывающей идут до конца', () => {
    const text = formatBody('{"a":{"b":[1,2').text;
    const regions = foldRegions(text, 'json');
    expect(regions.map((r) => [r.start, r.close, r.end])).toEqual([
      [0, null, 4],
      [1, null, 4],
      [2, null, 4],
    ]);
  });

  it('текст и короткое тело без областей', () => {
    expect(foldRegions('a\nb\nc', 'text')).toEqual([]);
    expect(foldRegions('{"a":1}', 'json')).toEqual([]);
  });
});

describe('что свёрнуто', () => {
  /** Глубина 4 с соседями на каждом уровне и длинный массив: тело длиннее предела. */
  const text = json({ a: { a1: { q: 1 }, b: { b1: { q: 1 }, c: { c1: { q: 1 }, d: { e: 1 } } } }, list: Array.from({ length: 30 }, (_, i) => i) });
  const regions = foldRegions(text, 'json');
  const total = text.split('\n').length;

  it('сразу: глубже второго уровня и длиннее 20 строк; корень и короткое тело — нет', () => {
    const folded = regions.filter((r) => foldedByDefault(r, total)).map((r) => [r.level, r.kind, r.count]);
    expect(folded).toEqual([
      [3, 'object', 1],
      [3, 'object', 2],
      [4, 'object', 1],
      [4, 'object', 1],
      [1, 'array', 30],
    ]);
    const short = json({ a: { b: { c: { d: 1 } } } });
    for (const r of foldRegions(short, 'json')) expect(foldedByDefault(r, short.split('\n').length)).toBe(false);
  });

  it('обёртка уровнем не считается и сама не сворачивается: конверт и {"data": …} открыты до содержимого', () => {
    const wrapped = json({ data: { result: { card: { status: 'A', limits: { day: 1 }, flags: { hot: false } }, items: Array.from({ length: 22 }, (_, i) => i) } } });
    const rs = foldRegions(wrapped, 'json');
    expect(rs.map((r) => [r.level, r.depth, r.sole])).toEqual([
      [0, 0, false],
      [1, 0, true],
      [2, 0, true],
      [3, 1, false],
      [4, 2, false],
      [4, 2, false],
      [3, 1, false],
    ]);
    const lines = wrapped.split('\n').length;
    expect(rs.filter((r) => foldedByDefault(r, lines)).map((r) => r.kind)).toEqual(['array']);
    const soap = formatBody(`<Envelope><Body><getCardResponse><return><card><id>1</id><state><code>0</code></state></card>${'<x>1</x>'.repeat(20)}</return></getCardResponse></Body></Envelope>`).text;
    expect(foldRegions(soap, 'xml').filter((r) => foldedByDefault(r, soap.split('\n').length))).toEqual([]);
  });

  it('совпадение и строка причины раскрывают свою область; выбор человека важнее', () => {
    const list = regions.find((r) => r.kind === 'array')!;
    const hit = text.indexOf('17');
    const lines = linesOf(text, [hit]);
    expect(hidesAny(list, lines)).toBe(true);
    expect(collapsedStarts(regions, total, 'auto', new Map(), lines).has(list.start)).toBe(false);
    expect(collapsedStarts(regions, total, 'auto', new Map([[list.start, true]]), lines).has(list.start)).toBe(true);
  });

  it('«Развернуть всё» и «Свернуть всё»: корень открыт, совпадение раскрывает и при «свернуть»', () => {
    expect(collapsedStarts(regions, total, 'open', new Map(), []).size).toBe(0);
    const closed = collapsedStarts(regions, total, 'closed', new Map(), []);
    expect(closed.has(0)).toBe(false);
    expect(closed.size).toBe(regions.length - 1);
    const a = at(regions, 1);
    expect(collapsedStarts(regions, total, 'closed', new Map(), [a.start + 1]).has(a.start)).toBe(false);
  });

  it('номера строк по смещениям', () => {
    expect(linesOf('a\nbb\nccc', [0, 2, 3, 7])).toEqual([0, 1, 2]);
  });
});
