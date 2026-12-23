import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { optionalAuth, visitorOf } from '../server/auth/context.ts';
import { parseMediaKey } from '../server/media/keys.ts';
import { serveMedia } from '../server/media/serve.ts';
import { mediaVisibility } from '../server/media/visibility.ts';
import { ApiError } from '../server/security/errors.ts';
import { mediaRateLimit } from '../server/security/rate-limit.ts';

/**
 * Photos from the private R2 bucket (architecture.md § 12). A key outside the
 * pattern, a photo the caller may not see and a missing object all answer the
 * same 404.
 */
export const mediaRoutes = new Hono<AppEnv>().get('/:key', optionalAuth, mediaRateLimit, async (c) => {
  const key = parseMediaKey(c.req.param('key'));
  if (!key) throw new ApiError(404, 'not_found');
  const services = c.get('services');
  const deps = {
    prisma: services.prisma,
    cache: c.env.CACHE,
    bucket: c.env.MEDIA,
    defer: (work: Promise<unknown>) => {
      services.defer(work);
    },
  };
  const visibility = await mediaVisibility(deps, visitorOf(c).actor, key);
  if (visibility === 'none') throw new ApiError(404, 'not_found');
  const response = await serveMedia(c.env.MEDIA, key, visibility === 'public', c.req.header('if-none-match'));
  if (!response) throw new ApiError(404, 'not_found');
  return response;
});
