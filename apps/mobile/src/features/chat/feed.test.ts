import { describe, expect, it } from '@jest/globals';
import { ME } from '../../test/api';
import { conversation, message, mine } from '../../test/chat';
import type { OutgoingMessage } from '../../state/outbox';
import { feedOf } from './feed';

const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
const NOW = new Date(2026, 11, 22, 18);

const waiting = (clientMessageId: string, overrides: Partial<OutgoingMessage> = {}): OutgoingMessage => ({
  clientMessageId,
  conversationId: conversation().id,
  senderId: ME.id,
  body: 'čeká',
  photo: null,
  createdAt: at(22, 17),
  phase: 'sending',
  ...overrides,
});

const shortly = (feed: ReturnType<typeof feedOf>) =>
  feed.map((item) => (item.kind === 'day' ? item.label : `${item.message.body} ${item.message.status}`));

describe('feedOf', () => {
  it('puts a heading above every day and waiting messages last', () => {
    const sent = [
      mine(4, { createdAt: at(22, 9), body: 'd' }),
      message(3, { createdAt: at(21, 20), body: 'c' }),
      mine(2, { createdAt: at(21, 8), body: 'b', readAt: at(21, 9) }),
      message(1, { createdAt: at(12, 8), body: 'a' }),
    ];
    const outgoing = [waiting('w1', { phase: 'failed' }), waiting('w2')];
    // The list is inverted: the first item is at the bottom.
    expect(shortly(feedOf(sent, outgoing, ME.id, NOW))).toEqual([
      'čeká sending',
      'čeká failed',
      'd sent',
      'Dnes',
      'c null',
      'b read',
      'Včera',
      'a null',
      '12. prosince',
    ]);
  });

  it('shows a message once when both copies are there, under the same key', () => {
    const sent = mine(1, { createdAt: at(22, 9), body: 'jednou' });
    const [before] = feedOf([], [waiting(sent.clientMessageId)], ME.id, NOW);
    const after = feedOf([sent], [waiting(sent.clientMessageId)], ME.id, NOW);
    expect(shortly(after)).toEqual(['jednou sent', 'Dnes']);
    expect(after[0]?.key).toBe(before?.key);
  });

  it("is not fooled by the other person's message with the same id", () => {
    const theirs = message(1, { createdAt: at(22, 9), body: 'cizí' });
    const feed = feedOf([theirs], [waiting(theirs.clientMessageId)], ME.id, NOW);
    expect(shortly(feed)).toEqual(['čeká sending', 'cizí null', 'Dnes']);
    expect(new Set(feed.map(({ key }) => key)).size).toBe(3);
  });
});
