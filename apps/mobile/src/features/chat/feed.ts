import type { Message } from '@solecheck/contracts';
import { formatDayHeading } from '@solecheck/domain';
import { isSame, type OutgoingMessage } from '../../state/outbox';

export type DeliveryStatus = 'sending' | 'sent' | 'read' | 'failed';

export type ChatMessage = {
  /** The same before and after sending, so the bubble does not blink. */
  key: string;
  isMine: boolean;
  body: string | null;
  photo: { uri: string; isOnDevice: boolean } | null;
  isHidden: boolean;
  isReported: boolean;
  createdAt: string;
  /** Of my own messages; about the other person's there is nothing to say. */
  status: DeliveryStatus | null;
} & ({ sent: Message; outgoing: null } | { sent: null; outgoing: OutgoingMessage });

export type FeedItem =
  { kind: 'message'; key: string; message: ChatMessage } | { kind: 'day'; key: string; label: string };

function fromServer(message: Message, myId: string): ChatMessage {
  const isMine = message.senderId === myId;
  return {
    key: isMine ? message.clientMessageId : message.id,
    isMine,
    body: message.body,
    photo: message.imageUrl === null ? null : { uri: message.imageUrl, isOnDevice: false },
    isHidden: message.isHidden,
    isReported: message.reportedByMe === true,
    createdAt: message.createdAt,
    status: isMine ? (message.readAt === null ? 'sent' : 'read') : null,
    sent: message,
    outgoing: null,
  };
}

function fromOutbox(message: OutgoingMessage): ChatMessage {
  return {
    key: message.clientMessageId,
    isMine: true,
    body: message.body,
    photo: message.photo && { uri: message.photo.uri, isOnDevice: true },
    isHidden: false,
    isReported: false,
    createdAt: message.createdAt,
    status: message.phase,
    sent: null,
    outgoing: message,
  };
}

/**
 * What the inverted list shows, newest first: messages on their way, then the
 * server's (newest first already), with a heading above the first of each day.
 */
export function feedOf(
  sent: readonly Message[],
  outgoing: readonly OutgoingMessage[],
  myId: string,
  now: Date,
): FeedItem[] {
  const waiting = outgoing.filter((item) => !sent.some((message) => isSame(message, item)));
  const messages = [
    ...waiting.map(fromOutbox).reverse(),
    ...sent.map((message) => fromServer(message, myId)),
  ];
  const days = messages.map(({ createdAt }) => formatDayHeading(new Date(createdAt), now));
  return messages.flatMap((message, index): FeedItem[] => {
    const item = { kind: 'message', key: message.key, message } as const;
    const label = days[index];
    if (label === undefined || label === days[index + 1]) return [item];
    return [item, { kind: 'day', key: `day-${message.key}`, label }];
  });
}
