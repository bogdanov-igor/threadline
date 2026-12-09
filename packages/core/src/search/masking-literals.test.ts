// null, true и false под именем секрета в сжатом JSON: соседний ключ остаётся на месте, JSON разбирается.
import { describe, expect, it } from 'vitest';
import { maskText } from './masking.ts';

const NONE = new Set<string>();

describe('литерал под именем секрета', () => {
  it.each([
    '{"cardToken":null,"fiscal":{"performed":null}}',
    '{"password":true,"a":"b"}',
    '{"card_token":false,"next.key":"v"}',
    '{"cardToken":null,"a b":"c"}',
    '{"body":"{\\"cardToken\\":null,\\"a\\":\\"b\\"}"}',
  ])('%s', (s) => {
    expect(maskText(s, NONE)).toBe(s);
    expect(() => JSON.parse(maskText(s, NONE))).not.toThrow();
  });

  it('значение рядом по-прежнему скрыто', () => {
    expect(maskText('{"cardToken":null,"password":"S3cret!"}', NONE)).toBe('{"cardToken":null,"password":"***"}');
  });
});
