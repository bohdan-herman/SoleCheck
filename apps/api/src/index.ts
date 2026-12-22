import { app } from './app.ts';
import { handleQueue } from './queues/index.ts';
import { resendLostChecks } from './server/jobs/ai-checks.ts';
import { RequestServices } from './server/services.ts';

export { UserHub } from './durable/user-hub.ts';

export default {
  fetch: app.fetch,
  queue(batch) {
    handleQueue(batch);
  },
  /** Every 5 minutes; expired reservations, auto-delivery and reconciliation join in M5 and M6. */
  async scheduled(_controller, env) {
    const services = new RequestServices(env);
    try {
      await resendLostChecks(services.prisma, env.AI_CHECKS_QUEUE);
    } finally {
      await services.dispose();
    }
  },
} satisfies ExportedHandler<Env>;
