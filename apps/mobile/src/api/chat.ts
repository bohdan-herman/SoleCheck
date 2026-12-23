import {
  Badges,
  Conversation,
  ConversationPage,
  Message,
  MessagePage,
  MessageReport,
  RealtimeTicket,
  UploadedImage,
  type MarkReadInput,
  type OpenConversationInput,
  type RealtimeTicketInput,
  type ReportMessageInput,
  type SendMessageInput,
} from '@solecheck/contracts';
import { chatPhotoForm } from '../media/upload';
import type { PreparedPhoto } from '../media/compress';
import { requestJson, requestNoContent } from './client';

/** Conversations, their messages and the connection that announces them (docs/api.yaml: chat, realtime). */
const path = (id: string) => `/conversations/${encodeURIComponent(id)}`;

const UPLOAD_TIMEOUT_MS = 60_000;

export function fetchConversations(token: string, cursor: string | null): Promise<ConversationPage> {
  const query = cursor === null ? '' : `?${new URLSearchParams({ cursor }).toString()}`;
  return requestJson(`/conversations${query}`, ConversationPage, { token });
}

/** The buyer's conversation about a listing; the first time it is created. */
export function openConversation(token: string, listingId: string): Promise<Conversation> {
  const body: OpenConversationInput = { listingId };
  return requestJson('/conversations', Conversation, { method: 'POST', token, body });
}

export function fetchConversation(token: string, id: string): Promise<Conversation> {
  return requestJson(path(id), Conversation, { token });
}

/** Newest first; with `after` everything newer than that message, oldest first. */
export function fetchMessages(
  token: string,
  id: string,
  position: { cursor?: string | null; after?: string } = {},
): Promise<MessagePage> {
  const params = new URLSearchParams();
  if (position.cursor) params.append('cursor', position.cursor);
  if (position.after !== undefined) params.append('after', position.after);
  const query = params.toString();
  return requestJson(`${path(id)}/messages${query ? `?${query}` : ''}`, MessagePage, { token });
}

export function sendMessage(token: string, id: string, body: SendMessageInput): Promise<Message> {
  return requestJson(`${path(id)}/messages`, Message, { method: 'POST', token, body });
}

export function uploadChatPhoto(token: string, id: string, photo: PreparedPhoto): Promise<UploadedImage> {
  return requestJson(`${path(id)}/images`, UploadedImage, {
    method: 'POST',
    token,
    body: chatPhotoForm(photo),
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
}

export function markConversationRead(token: string, id: string, lastMessageId: string): Promise<void> {
  const body: MarkReadInput = { lastMessageId };
  return requestNoContent(`${path(id)}/read`, { method: 'POST', token, body });
}

export function reportMessage(
  token: string,
  messageId: string,
  body: ReportMessageInput,
): Promise<MessageReport> {
  return requestJson(`/messages/${encodeURIComponent(messageId)}/report`, MessageReport, {
    method: 'POST',
    token,
    body,
  });
}

export function fetchBadges(token: string): Promise<Badges> {
  return requestJson('/me/badges', Badges, { token });
}

export function createRealtimeTicket(token: string, deviceId: string): Promise<RealtimeTicket> {
  const body: RealtimeTicketInput = { deviceId };
  return requestJson('/realtime/ticket', RealtimeTicket, { method: 'POST', token, body });
}
