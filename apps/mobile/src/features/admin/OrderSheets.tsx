import { CANCEL_REASON_MIN, ORDER_NOTE_MAX, type SetOrderStatusInput } from '@solecheck/contracts';
import { formatCzk } from '@solecheck/domain';
import { useState } from 'react';
import { Alert } from 'react-native';
import { CheckboxRow } from '../../ui/ChoiceRow';
import { Input } from '../../ui/Input';
import { OrderStepSheet, useSheetStep } from '../orders/OrderStepSheet';
import { nextStatus, STEP_LABELS } from './order-step';
import { useAdminOrderActions, useAnyOrder } from './useAdminOrders';

/** «Označit jako odeslané» and «Označit jako doručené» of AD11, with a note for the other admins. */
export function StatusSheet({ orderId }: { orderId: string }) {
  const { data: order } = useAnyOrder(orderId);
  /** As it was when the sheet opened: the order moves while the sheet is closing. */
  const [opened, setOpened] = useState<SetOrderStatusInput['status'] | null>(null);
  const [note, setNote] = useState('');
  const { busy, setStatus } = useAdminOrderActions(orderId);
  if (opened === null && order) {
    const next = nextStatus(order);
    if (next !== null) setOpened(next);
  }
  const status = opened ?? 'shipped';
  const text = note.trim();
  const { error, submit } = useSheetStep(() => setStatus({ status, ...(text === '' ? {} : { note: text }) }));
  return (
    <OrderStepSheet
      title={STEP_LABELS[status]}
      testID="status-sheet"
      error={error}
      confirm={{
        label: STEP_LABELS[status],
        onPress: () => void submit(),
        busy,
        disabled: opened === null,
      }}
    >
      <Input
        testID="status-note"
        label="Poznámka (nepovinné)"
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={ORDER_NOTE_MAX}
        helper={`${note.length}/${ORDER_NOTE_MAX}`}
      />
    </OrderStepSheet>
  );
}

/** «Zrušit a vrátit peníze» of AD11, the only way to cancel a paid order (D2-8). */
export function CancelOrderSheet({ orderId }: { orderId: string }) {
  const { data: order } = useAnyOrder(orderId);
  const { busy, cancel } = useAdminOrderActions(orderId);
  const [reason, setReason] = useState('');
  const [relistListing, setRelistListing] = useState(true);
  const text = reason.trim();
  const { error, submit } = useSheetStep(() => cancel({ reason: text, relistListing }));
  const ask = () => {
    if (!order) return;
    Alert.alert('Zrušit a vrátit peníze?', `Kupujícímu vrátíme ${formatCzk(order.totalCzk)}.`, [
      { text: 'Zpět', style: 'cancel' },
      { text: 'Zrušit a vrátit peníze', style: 'destructive', onPress: () => void submit() },
    ]);
  };
  return (
    <OrderStepSheet
      title="Zrušit a vrátit peníze"
      testID="cancel-sheet"
      error={error}
      confirm={{
        label: 'Zrušit a vrátit peníze',
        onPress: ask,
        busy,
        disabled: !order || text.length < CANCEL_REASON_MIN,
        danger: true,
      }}
    >
      <Input
        testID="cancel-reason"
        label="Důvod zrušení"
        value={reason}
        onChangeText={setReason}
        multiline
        maxLength={ORDER_NOTE_MAX}
        helper={`Uvidí ho kupující i prodejce. ${reason.length}/${ORDER_NOTE_MAX}`}
      />
      <CheckboxRow
        testID="relist"
        label="Vrátit pár do prodeje"
        selected={relistListing}
        onPress={() => {
          setRelistListing(!relistListing);
        }}
      />
    </OrderStepSheet>
  );
}
