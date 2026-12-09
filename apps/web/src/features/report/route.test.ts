import { describe, expect, it } from 'vitest';
import { GITHUB_REPO, githubIssueUrl, reportRoute } from './route.ts';

// «Сообщить о проблеме» без тупика: куда ведёт пункт и что уходит в адрес задачи на GitHub.

describe('куда ведёт «Сообщить о проблеме»', () => {
  const off = { text: null, url: null, send: false };

  it('отправка настроена — форма, даже если контакт задан; ответа ещё нет или он не пришёл — тоже форма', () => {
    expect(reportRoute({ ...off, send: true, url: 'https://support.example/ask' }, undefined)).toEqual({ kind: 'send' });
    expect(reportRoute(undefined, { local: true })).toEqual({ kind: 'send' });
    expect(reportRoute({ text: null, url: null }, undefined)).toEqual({ kind: 'send' });
  });

  it('без отправки: ссылка контакта открывается, только текст — форма показывает его', () => {
    expect(reportRoute({ ...off, url: 'https://support.example/ask', text: 'Дежурная смена' }, { local: true })).toEqual({ kind: 'contact', url: 'https://support.example/ask' });
    expect(reportRoute({ ...off, text: 'Дежурная смена' }, undefined)).toEqual({ kind: 'contact-text' });
  });

  it('ссылка не https или с учётными данными не открывается', () => {
    expect(reportRoute({ ...off, url: 'javascript:alert(1)' }, undefined)).toBeNull();
    expect(reportRoute({ ...off, url: 'https://user:pass@support.example' }, { local: true })).toEqual({ kind: 'github' });
  });

  it('ничего не настроено: локальный режим и приложение — GitHub, сервер — пункта нет', () => {
    expect(reportRoute(off, { local: true })).toEqual({ kind: 'github' });
    expect(reportRoute(off, { masksOff: true })).toEqual({ kind: 'github' });
    expect(reportRoute(off, {})).toBeNull();
    expect(reportRoute(off, undefined)).toBeNull();
  });
});

describe('адрес задачи на GitHub', () => {
  const parse = (url: string) => {
    const u = new URL(url);
    return { base: `${u.origin}${u.pathname}`, title: u.searchParams.get('title'), body: u.searchParams.get('body') };
  };

  it('новая задача в репозитории: заголовок — первая строка, в теле описание, версия и шаблон страницы без значений', () => {
    const issue = parse(githubIssueUrl({ text: '  Схема не та\nпосле шлюза  ', version: '0.3.2', path: '/pay/demo/requests/0192f0a1-7b2c-7d3e-8f40-5a6b7c8d9e0f?from=1' }));
    expect(issue.base).toBe(`${GITHUB_REPO}/issues/new`);
    expect(issue.title).toBe('Схема не та');
    expect(issue.body).toBe('Схема не та\nпосле шлюза\n\n---\nThreadline 0.3.2\nPage: /pay/demo/requests/***');
  });

  it('длинное описание обрезается, адрес помещается в предел; длинный заголовок с многоточием', () => {
    const url = githubIssueUrl({ text: 'я'.repeat(2000), version: undefined, path: '/about' });
    expect(url.length).toBeLessThanOrEqual(7000);
    const issue = parse(url);
    expect(issue.title).toHaveLength(80);
    expect(issue.title!.endsWith('…')).toBe(true);
    expect(issue.body).toMatch(/^я+…\n\n---\nThreadline \?\nPage: \/about$/);
  });
});
