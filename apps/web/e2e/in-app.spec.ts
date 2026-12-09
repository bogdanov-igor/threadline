import { expect, test, type Locator, type Page } from '@playwright/test';
import { MOCK_HTML } from '../../server/src/backends/mock/dataset-pay.ts';
import { openData, viewer, viewerCode } from './helpers.ts';

// Окно приложения для компьютера: страница целиком не выделяется, Cmd/Ctrl+A как в программе, текст логов выделяется.
// Сервер приложения отвечает в /api/auth/me masksOff: true. Здесь поле добавляется в браузере, как в masking.spec.ts; без него — обычная страница.

const ROW_HIT = { position: { x: 8, y: 8 } };

const asApp = (page: Page) =>
  page.route('**/api/auth/me', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), masksOff: true } });
  });

const selected = (page: Page) => page.evaluate(() => document.getSelection()?.toString() ?? '');
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
const selectAll = (page: Page) => page.keyboard.press('ControlOrMeta+A');

/** Протянуть мышью от левого края одного элемента до правого края другого. */
async function drag(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + 4, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 4, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
}

async function startPage(page: Page) {
  await page.goto('/pay/demo');
  await expect(page.getByTestId('start-page')).toBeVisible();
}

const intro = (page: Page) => page.getByTestId('start-intro');

/** Запрос MOCK_HTML и ответ первого обмена в окне тела. */
async function openResponse(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/pay/demo');
  const input = page.getByRole('textbox', { name: 'Значения для поиска' });
  await input.fill(MOCK_HTML.cid);
  await input.press('Enter');
  await page
    .getByRole('group', { name: 'Период' })
    .getByRole('button', { name: '24 ч', exact: true })
    .click();
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(page.getByTestId('search-results')).toHaveAttribute('data-status', 'done', {
    timeout: 20_000,
  });
  await page
    .getByRole('list', { name: 'Найденные запросы' })
    .getByRole('listitem')
    .first()
    .locator('[data-row-link]')
    .click(ROW_HIT);
  await expect(page.getByTestId('flow-canvas')).toBeVisible({ timeout: 15_000 });
  await page
    .getByRole('group', { name: 'Схема запроса' })
    .locator('button[data-node][data-kind=exchange]')
    .first()
    .click();
  await openData(page, 'Ответ');
  const pre = viewerCode(page).locator('pre');
  await expect(pre).toBeVisible();
  return pre;
}

test.describe('приложение', () => {
  test.beforeEach(async ({ page }) => {
    await asApp(page);
  });

  test('Cmd+A на стартовой странице ничего не выделяет, заголовок и текст мышью тоже', async ({ page }) => {
    await startPage(page);
    await expect(page.locator('html')).toHaveClass(/(^|\s)in-app(\s|$)/);

    await blur(page);
    await selectAll(page);
    expect(await selected(page)).toBe('');

    // Нажатие на заголовок и протяжка по тексту под ним: оформление не выделяется.
    await drag(page, intro(page).locator('h2'), intro(page).locator('p').first());
    expect(await selected(page)).toBe('');
    await selectAll(page);
    expect(await selected(page)).toBe('');

    // Моноширинное значение выделяется само по себе, но в кнопке примера оно часть кнопки.
    const userSelect = (el: Element) => getComputedStyle(el).userSelect;
    expect(await page.getByTestId('search-example').first().locator('.font-mono').evaluate(userSelect)).toBe(
      'none',
    );
    expect(await page.getByTestId('search-examples').locator('code').first().evaluate(userSelect)).toBe(
      'text',
    );
  });

  test('поле ввода выделяет свой текст', async ({ page }) => {
    await startPage(page);
    const input = page.getByRole('textbox', { name: 'Значения для поиска' });
    await input.fill('getCard');
    await input.focus();
    await selectAll(page);
    expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
      0,
      'getCard'.length,
    ]);
    await page.keyboard.type('x');
    await expect(input).toHaveValue('x');
  });

  test('окно тела: Cmd+A выделяет только код, мышью выделяется кусок кода, заголовок окна — нет', async ({
    page,
  }) => {
    const pre = await openResponse(page);
    await expect(pre).toBeFocused();
    const code = (await pre.innerText()).trim();

    await selectAll(page);
    const all = (await selected(page)).trim();
    expect(all.length).toBeGreaterThan(20);
    expect(code).toContain(all.split('\n')[0]!.trim());
    expect(
      await pre.evaluate((el) => el.contains(document.getSelection()!.getRangeAt(0).commonAncestorContainer)),
    ).toBe(true);
    const title = (await viewer(page).getByTestId('viewer-title').innerText()).trim();
    expect(all).not.toContain(title);

    // Кусок мышью: от начала первой строки до конца второй.
    await page.evaluate(() => document.getSelection()?.removeAllRanges());
    const lines = pre.locator('[data-n]');
    await drag(page, lines.nth(0), lines.nth(1));
    const part = (await selected(page)).trim();
    expect(part.length).toBeGreaterThan(0);
    expect(code).toContain(part.split('\n')[0]!.trim());

    await page.evaluate(() => document.getSelection()?.removeAllRanges());
    await drag(page, viewer(page).getByTestId('viewer-title'), viewer(page).getByTestId('viewer-title'));
    expect(await selected(page)).toBe('');
  });
});

test.describe('браузер', () => {
  test('без признака приложения Cmd+A выделяет страницу, как в браузере', async ({ page }) => {
    await startPage(page);
    await expect(page.locator('html')).not.toHaveClass(/(^|\s)in-app(\s|$)/);
    await blur(page);
    await selectAll(page);
    expect(await selected(page)).toContain((await intro(page).locator('h2').innerText()).trim());
  });
});
