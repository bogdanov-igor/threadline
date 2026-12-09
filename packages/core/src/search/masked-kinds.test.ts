// Подпись «Скрыто маской» под телом: виды по частям записи, только коды.
import { describe, expect, it } from 'vitest';
import type { ViewRecord } from './api.ts';
import { firstPassKinds, maskedKinds } from './masked-kinds.ts';
import { BUILTIN_MASKING, maskKindsRecord, openRecordOf, sectionHits } from './mask-pass.ts';
import { maskDeep } from './masking.ts';

const NONE: ReadonlySet<string> = new Set();
const rec = (body: string | null, payload: unknown = null): ViewRecord => ({
  id: 'r',
  tsNs: '1',
  timeMs: 1,
  offsetMs: 0,
  kind: 'log',
  title: 't',
  message: '',
  level: null,
  isError: false,
  component: null,
  gateway: false,
  correlationId: null,
  requestId: null,
  http: null,
  sections: { headers: { Authorization: 'Bearer abcdef123456' }, body, payload, context: null },
  raw: '',
  match: null,
});

/** Оба прохода, как у сервера: базовая маска, затем виды. */
function both(r: ViewRecord) {
  const first = maskDeep(r, NONE);
  const m = maskKindsRecord(first, BUILTIN_MASKING, NONE);
  return { masked: maskedKinds(firstPassKinds(r, first, NONE), m.sections), m };
}

describe('виды под маской по частям записи', () => {
  it('тело с номером карты, паролем и телефоном: три вида в порядке таблицы', () => {
    const { masked } = both(rec('{"phone":"+998901234567","pan":"4111111111111111","password":"s3cret!"}'));
    expect(masked).toEqual({ body: ['card_number', 'secrets', 'phone'] });
  });

  it('заголовок Authorization скрыт, тело чистое: подписи у тела нет', () => {
    const { masked, m } = both(rec('{"a":1}'));
    expect(masked).toBeUndefined();
    expect(m.sections.body.size).toBe(0);
  });

  it('payload отдельно от тела', () => {
    const { masked } = both(rec('{"a":1}', { card_tokens: ['tok_1'], phone: '+998901234567' }));
    expect(masked).toEqual({ payload: ['card_token', 'phone'] });
  });

  it('первый проход без номеров карт: остаются только секреты; без прохода — ничего', () => {
    const r = rec('{"pan":"4111111111111111","password":"s3cret!"}');
    const opened = { ...r, sections: { ...r.sections, body: '{"pan":"4111111111111111","password":"***"}' } };
    expect([...firstPassKinds(r, opened, NONE).body]).toEqual(['secrets']);
    expect([...firstPassKinds(r, r, NONE).body]).toEqual([]);
  });

  it('значения в подпись не попадают: только коды видов', () => {
    const { masked } = both(rec('{"phone":"+998901234567","pan":"4111111111111111"}'));
    const text = JSON.stringify(masked);
    expect(text).not.toContain('998901234567');
    expect(text).not.toContain('4111');
  });

  it('сбор видов по частям не меняет значений, виды частей есть и в общих', () => {
    const r = maskDeep(rec('{"phone":"+998901234567","address":"ул. Мира, 1"}', { phone: '+998901234567' }), NONE);
    const own = sectionHits();
    expect(openRecordOf(r, BUILTIN_MASKING.strict, NONE, own)).toEqual(openRecordOf(r, BUILTIN_MASKING.strict, NONE));
    expect([...own.body]).toEqual(['phone', 'address']);
    const a = maskKindsRecord(r, BUILTIN_MASKING, NONE);
    for (const k of [...a.sections.body, ...a.sections.payload]) expect(a.hits.has(k)).toBe(true);
    expect(maskedKinds(sectionHits(), null)).toBeUndefined();
  });
});
