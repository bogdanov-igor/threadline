// Рисунки: каждый рисуется на обоих языках, цвета только из переменных темы, у каждого рисунка свои имена градиентов и узоров.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadBundle } from '@/i18n/bundles.ts';
import i18n from '@/i18n/index.ts';
import Picture, { type ArtName } from './pictures.tsx';

const NAMES: ArtName[] = ['hero', 'empty', 'storage', 'storage-mini', 'summary-empty', 'stands', 'lost', 'locked', 'all-known'];

beforeAll(async () => {
  await loadBundle('art');
});

/** Значения fill, stroke и stop-color, кроме переменных темы, ссылок на градиент и none. Белый — только у масок и градиентов прозрачности. */
const foreignColors = (svg: string) =>
  [...svg.matchAll(/(?:fill|stroke|stop-color)="([^"]+)"/g)].map((m) => m[1]!).filter((v) => !/^(?:var\(--[\w-]+\)|url\(#[\w-]+\)|none|#fff)$/.test(v));

describe('рисунки', () => {
  it.each(NAMES)('%s: svg, только цвета темы', (name) => {
    const svg = renderToStaticMarkup(<Picture name={name} />);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(foreignColors(svg)).toEqual([]);
  });

  it('путь запроса подписан на языке интерфейса, два рисунка на странице не делят имена градиентов', async () => {
    const twice = renderToStaticMarkup(
      <>
        <Picture name="hero" />
        <Picture name="hero" />
      </>,
    );
    expect(twice).toContain('Внешняя система');
    expect(twice).toContain('Нет ответа');
    const ids = [...twice.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    await i18n.changeLanguage('en');
    try {
      await loadBundle('art');
      const en = renderToStaticMarkup(<Picture name="hero" />);
      expect(en).toContain('External system');
      expect(en).not.toMatch(/[а-яё]/i);
    } finally {
      await i18n.changeLanguage('ru');
    }
  });
});
