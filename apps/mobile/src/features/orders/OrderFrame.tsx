import type { Order } from '@solecheck/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { DetailFrame } from '../../ui/DetailFrame';
import { OrderFacts } from './OrderFacts';

type Props = {
  title: string;
  testID: string;
  query: UseQueryResult<Order>;
  people: (order: Order) => ReactNode;
  /** Under the facts, scrolled with them. */
  notes?: (order: Order) => ReactNode;
  /** The sticky bar. */
  actions: (order: Order) => ReactNode;
};

/** The detail of one order, for either of its sides and for an admin. */
export function OrderFrame({ title, testID, query, people, notes, actions }: Props) {
  return (
    <DetailFrame title={title} testID={testID} name="order" query={query} actions={actions}>
      {(order) => (
        <>
          <OrderFacts order={order} people={people(order)} />
          {notes?.(order)}
        </>
      )}
    </DetailFrame>
  );
}
