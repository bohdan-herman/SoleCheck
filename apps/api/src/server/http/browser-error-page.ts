import type { Context } from 'hono';
import type { AppEnv } from '../../env.ts';
import { ApiError } from '../security/errors.ts';

/**
 * The Google steps run in the system browser, not in the app: a failure there
 * is a small Czech page (api.yaml: «HTML-страница с ошибкой»), not JSON.
 */
export function browserErrorPage(c: Context<AppEnv>, error: unknown): Response {
  if (!(error instanceof ApiError) || error.status !== 400) throw error;
  return c.html(
    '<!doctype html><html lang="cs"><meta charset="utf-8"><title>SoleCheck</title>' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<h1>Přihlášení přes Google se nezdařilo.</h1><p>Vraťte se do aplikace SoleCheck a zkuste to znovu.</p>',
    400,
  );
}
