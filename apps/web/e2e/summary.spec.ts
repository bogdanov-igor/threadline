import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { openProjectMenu } from './helpers.ts';

// «Сводка» демо-среды: имитация хранилища с набором Demo Pay и справочник набора e2e/catalog/pay.yaml.
// Неделя и сутки читаются целиком; таблица, слова о прочитанном, пример со ссылкой на запрос, CSV, переходы, ширина 768px и темы.

const body = (page: Page) => page.getByTestId('digest-body');
const rows = (page: Page) => page.getByTestId('digest-row');

async function waitDone(page: Page) {
  await expect(body(page)).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
}

const chargeRow = (page: Page) => rows(page).filter({ has: page.getByTestId('digest-method').getByText('Payment charge', { exact: true }) });

test.describe('сводка', () => {
  test('неделя по умолчанию: слова, прочитанная часть, таблица по сбоям с причинами и примерами', async ({ page }) => {
    await page.goto('/pay/demo/summary');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Сводка');
    await expect(page.getByTestId('digest-period-7d')).toHaveAttribute('aria-pressed', 'true');
    await waitDone(page);
    await expect(page.getByTestId('digest-story')).toContainText('За 7 дней Threadline увидел');
    await expect(page.getByTestId('digest-coverage')).toContainText('Прочитан весь период');
    await expect(page.getByTestId('digest-coverage')).toContainText('Читались только строки отправок и ответов.');
    expect(await rows(page).count()).toBeGreaterThan(3);
    // Строки по убыванию сбоев. Под числом сбоев бывает строка отказов: берётся только первое число.
    const failures = await page.locator('[data-testid=digest-row] td:nth-child(3) > div:first-child').allInnerTexts();
    const numbers = failures.map((x) => Number(x.replace(/\D/g, '')));
    expect(numbers).toEqual([...numbers].sort((a, b) => b - a));
    const charge = chargeRow(page);
    await expect(charge).toHaveCount(1);
    await expect(charge.getByTestId('digest-system')).toHaveText('Payment core');
    // Нехватка денег по справочнику — отказ: отказы своей строкой под нулём сбоев, в частые причины не входят.
    await expect(charge.locator('td:nth-child(3) > div:first-child')).toHaveText('0');
    await expect(charge.getByTestId('digest-declines')).toContainText('отказ');
    await expect(charge.getByTestId('digest-causes')).toHaveCount(0);
    await expect(rows(page).first().getByTestId('digest-causes').last()).toBeVisible();
    await expect(charge.getByTestId('digest-trend')).toHaveAttribute('aria-label', /^Сбои по дням: /);
    await expect(page.getByRole('columnheader', { name: 'По дням' })).toBeVisible();
  });

  test('сутки: период в адресе, точки по часам; пример открывает страницу запроса', async ({ page }) => {
    await page.goto('/pay/demo/summary');
    await waitDone(page);
    await page.getByTestId('digest-period-24h').click();
    await expect(page).toHaveURL(/\/pay\/demo\/summary\?period=24h$/);
    await waitDone(page);
    await expect(page.getByTestId('digest-story')).toContainText('За 24 часа');
    await expect(page.getByRole('columnheader', { name: 'По часам' })).toBeVisible();
    const example = chargeRow(page).getByTestId('digest-example').last();
    const cid = await example.getAttribute('title');
    expect(cid).toBeTruthy();
    await example.click();
    await expect(page).toHaveURL(new RegExp(`/pay/demo/requests/${cid}\\?from=\\d+&to=\\d+`));
    await expect(page.getByTestId('request-header')).toBeVisible({ timeout: 30_000 });
  });

  test('CSV: таблица файлом с заголовком на языке интерфейса', async ({ page }) => {
    await page.goto('/pay/demo/summary?period=24h');
    await waitDone(page);
    const download = page.waitForEvent('download');
    await page.getByTestId('digest-csv').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^summary-pay-demo-24h-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = await readFile((await file.path())!, 'utf8');
    expect(text.startsWith('\uFEFFСистема,Метод,Хост,Обращений,Сбоев')).toBe(true);
    expect(text).toContain('Payment core,Payment charge,ledger.pay.example:8080,');
    expect(text.trim().split('\r\n').length).toBe((await rows(page).count()) + 1);
  });

  test('переходы: ссылка со страницы среды, пункт меню проекта, назад к поиску', async ({ page }) => {
    await page.goto('/pay/demo');
    await page.getByTestId('start-summary').click();
    await expect(page).toHaveURL(/\/pay\/demo\/summary$/);
    await openProjectMenu(page);
    await expect(page.getByTestId('header-summary')).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('header-to-search').click();
    await expect(page).toHaveURL(/\/pay\/demo$/);
    await openProjectMenu(page);
    await page.getByTestId('header-summary').click();
    await expect(page).toHaveURL(/\/pay\/demo\/summary$/);
    await page.getByTestId('digest-to-search').click();
    await expect(page.getByTestId('start-page')).toBeVisible();
  });

  test('среда стендов: сводки нет, объяснение и путь к поиску', async ({ page }) => {
    await page.goto('/pay/pr/summary');
    await expect(page.getByRole('heading', { name: 'У среды стендов сводки нет' })).toBeVisible();
  });

  test('ширина 768px: страница без прокрутки вбок, причины и примеры под названием', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1000 });
    await page.goto('/pay/demo/summary?period=24h');
    await waitDone(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.getByRole('columnheader', { name: 'Частые причины' })).toBeHidden();
    // Первая строка — больше всего сбоев: у неё есть и причины, и примеры.
    await expect(rows(page).first().getByTestId('digest-causes').first()).toBeVisible();
    await expect(rows(page).first().getByTestId('digest-examples').first()).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`доступность и контраст, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/pay/demo/summary?period=24h');
      await waitDone(page);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});
