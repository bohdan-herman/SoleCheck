import { app } from './app.ts';
import { handleQueue } from './queues/index.ts';
import { log } from './server/security/log.ts';

export { UserHub } from './durable/user-hub.ts';

export default {
  fetch: app.fetch,
  queue(batch) {
    handleQueue(batch);
  },
  /** Cron jobs (expired reservations, auto-delivery, reconciliation) arrive with M5.4. */
  scheduled(controller) {
    log('info', { event: 'cron_noop', cron: controller.cron });
  },
} satisfies ExportedHandler<Env>;
