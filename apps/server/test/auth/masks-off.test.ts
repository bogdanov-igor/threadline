// /api/auth/me в сборке приложения, где маски выключены: интерфейс узнаёт это из поля masksOff.
// Флаг сборки подменён только в этом файле, как его подменяет сборка threadline-desktop; в сервере поля нет (local/run.test.ts).
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { AuthMe } from '@threadline/core/access';
import { buildApp } from '../../src/app.ts';
import { Backends } from '../../src/backends/registry.ts';
import { tempConfig } from '../catalog/fixture.ts';

vi.mock('../../../../packages/core/src/build-flags.ts', () => ({ MASKS_ON: false }));

describe('маски выключены сборкой', () => {
  const apps: { close(): Promise<unknown> }[] = [];
  afterAll(async () => {
    for (const a of apps) await a.close();
  });

  it('/api/auth/me отвечает masksOff: true', async () => {
    const { config } = await tempConfig();
    const app = await buildApp({ config, backends: new Backends(config) });
    apps.push(app);
    const me = (await app.inject('/api/auth/me')).json() as AuthMe;
    expect(me.mode).toBe('off');
    expect(me.masksOff).toBe(true);
  });
});
