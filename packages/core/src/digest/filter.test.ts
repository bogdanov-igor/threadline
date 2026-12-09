// Условие на строку сводки: выводится из правил отправки и ответа, лишнего не теряет, без вывода — null.
import { describe, expect, it } from 'vitest';
import { lineTest } from '../backend/index.ts';
import { BUILTIN_PROFILE, builtinProfile } from '../profile/builtin.ts';
import type { Profile } from '../profile/types.ts';
import { exchangeFilter } from './filter.ts';

const line = (o: unknown) => ({ tsNs: '1', line: JSON.stringify(o), labels: {} });

describe('условие на строку', () => {
  it('встроенный формат json: ключ upstream, каждая отправка и ответ проходят, вход и запись приложения — нет', () => {
    const f = exchangeFilter(BUILTIN_PROFILE);
    expect(f).toEqual({ kind: 'contains', value: '"upstream' });
    const test = lineTest(f!);
    const send = line({ time: '2026-11-02T09:00:00Z', msg: 'send', correlation_id: 'c1', upstream: { method: 'POST', url: 'http://a.example/x', body: '{}' } });
    const resp = line({ time: '2026-11-02T09:00:01Z', msg: 'resp', correlation_id: 'c1', upstream: { method: 'POST', url: 'http://a.example/x', status: 200, body: '{}' } });
    const inc = line({ time: '2026-11-02T09:00:00Z', msg: 'in', correlation_id: 'c1', request: { method: 'GET', path: '/v1/x' } });
    const log = line({ time: '2026-11-02T09:00:00Z', msg: 'db query', correlation_id: 'c1', step: 'db' });
    for (const l of [send, resp]) {
      expect(test(l.line)).toBe(true);
      expect(['send', 'response']).toContain(builtinProfile().parse(l).kind);
    }
    expect(test(inc.line)).toBe(false);
    expect(test(log.line)).toBe(false);
  });

  it('разные обязательные ключи у отправки и ответа — выражение из обоих', () => {
    const profile: Profile = {
      variants: [
        {
          name: 'app',
          layers: [{ name: 'r', decode: 'json' }],
          fields: { message: 'r.msg', correlationId: 'r.cid', uri: 'r.url' },
          kinds: [
            { kind: 'send', when: { has: ['r.out.url'] } },
            { kind: 'response', when: { has: ['r.in.status', 'r.in.url'] } },
          ],
        },
      ],
    };
    const f = exchangeFilter(profile);
    expect(f).toEqual({ kind: 'regex', pattern: '"in|"out' });
  });

  it('обязательный путь варианта годится для всех его правил', () => {
    const profile: Profile = {
      variants: [{ name: 'http', when: { has: ['r.http'] }, layers: [{ name: 'r', decode: 'json' }], fields: { message: 'r.msg', correlationId: 'r.cid' }, kinds: [{ kind: 'send', when: { missing: ['r.http.status'] } }, { kind: 'response' }] }],
    };
    expect(exchangeFilter(profile)).toEqual({ kind: 'contains', value: '"http' });
  });

  it('вывести нельзя: путь в слое из другого поля, текстовый слой, правило без обязательного пути, нет отправок', () => {
    const nested: Profile = {
      variants: [
        {
          name: 'wrapped',
          layers: [
            { name: 'outer', decode: 'json' },
            { name: 'r', decode: 'json', from: 'outer.log' },
          ],
          fields: { message: 'r.msg', correlationId: 'r.cid' },
          kinds: [{ kind: 'send', when: { has: ['r.upstream'] } }],
        },
      ],
    };
    const text: Profile = { variants: [{ name: 't', layers: [{ name: 'x', decode: 'text', pattern: '(?P<m>.*)' }], fields: { message: 'x.m' }, kinds: [{ kind: 'response', when: { has: ['x.m'] } }] }] };
    const loose: Profile = { variants: [{ name: 'a', layers: [{ name: 'r', decode: 'json' }], fields: { message: 'r.msg', correlationId: 'r.cid' }, kinds: [{ kind: 'send', when: { equals: { 'r.kind': 'send' } } }] }] };
    const none: Profile = { variants: [{ name: 'a', layers: [{ name: 'r', decode: 'json' }], fields: { message: 'r.msg', correlationId: 'r.cid' }, kinds: [{ kind: 'incoming', when: { has: ['r.request'] } }] }] };
    for (const p of [nested, text, loose, none]) expect(exchangeFilter(p)).toBeNull();
  });
});
