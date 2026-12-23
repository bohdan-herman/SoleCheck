import { create } from 'zustand';

/** A message on its way: shown at once, and replaced by the server's copy with the same `clientMessageId`. */
export type OutgoingMessage = {
  clientMessageId: string;
  conversationId: string;
  senderId: string;
  body: string | null;
  /** The uploaded photo and its copy on the device. */
  photo: { imageKey: string; uri: string } | null;
  createdAt: string;
  phase: 'sending' | 'failed';
};

type OutboxState = {
  messages: readonly OutgoingMessage[];
  /** Adds the message, or replaces the one with its id. */
  put: (message: OutgoingMessage) => void;
  /** The server has it: the copy shown until now goes. */
  settle: (sent: Pick<OutgoingMessage, 'clientMessageId' | 'senderId'>) => void;
};

/** The other person sees the ids of delivered messages, so an id alone does not make a message ours. */
export function isSame(
  a: Pick<OutgoingMessage, 'clientMessageId' | 'senderId'>,
  b: Pick<OutgoingMessage, 'clientMessageId' | 'senderId'>,
): boolean {
  return a.clientMessageId === b.clientMessageId && a.senderId === b.senderId;
}

/** In memory only: an unsent message outlives its screen, but not the app. */
export const useOutbox = create<OutboxState>()((set) => ({
  messages: [],
  put: (message) => {
    set(({ messages }) => {
      const isKnown = messages.some((item) => isSame(item, message));
      return {
        messages: isKnown
          ? messages.map((item) => (isSame(item, message) ? message : item))
          : [...messages, message],
      };
    });
  },
  settle: (sent) => {
    set(({ messages }) => ({ messages: messages.filter((item) => !isSame(item, sent)) }));
  },
}));
