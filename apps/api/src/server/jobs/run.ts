import { errorFields } from '../security/error-code.ts';
import { log } from '../security/log.ts';

export type Job = readonly [name: string, run: () => Promise<void>];

/**
 * The jobs of one Cron run, one after another. They have nothing to do with
 * each other, so one that fails is logged and the rest still runs; every job
 * picks up again where it stopped with the next run.
 */
export async function runJobs(jobs: readonly Job[]): Promise<void> {
  for (const [name, run] of jobs) {
    try {
      await run();
    } catch (error) {
      log('error', {
        event: 'job_failed',
        cron: name,
        ...errorFields(error),
      });
    }
  }
}
