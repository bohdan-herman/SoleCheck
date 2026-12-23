import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.ts';
import type { Tx } from '../server/db/request-context.ts';

export type Plan = {
  'Node Type': string;
  'Relation Name'?: string | undefined;
  'Index Name'?: string | undefined;
  Plans?: Plan[] | undefined;
};
const PlanNode: z.ZodType<Plan> = z.lazy(() =>
  z.object({
    'Node Type': z.string(),
    'Relation Name': z.string().optional(),
    'Index Name': z.string().optional(),
    Plans: z.array(PlanNode).optional(),
  }),
);
const Explained = z.tuple([z.object({ 'QUERY PLAN': z.tuple([z.object({ Plan: PlanNode })]) })]);

const flatten = (node: Plan): Plan[] => [node, ...(node.Plans ?? []).flatMap(flatten)];

/** Every node of the plan of `statement`, for the role and settings of the transaction. */
export async function explain(tx: Tx, statement: Prisma.Sql): Promise<Plan[]> {
  const rows = await tx.$queryRaw`explain (format json) ${statement}`;
  return flatten(Explained.parse(rows)[0]['QUERY PLAN'][0].Plan);
}
