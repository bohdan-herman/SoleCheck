import { z } from 'zod';
import {
  Cursor,
  cursorPage,
  Limit,
  ListingStatus,
  ReportReason,
  ReportStatus,
  SizeEu,
  Uuid,
} from './common.ts';
import { PublicUser } from './listings.ts';
import { freeText } from './query.ts';

const IsoDateTime = z.iso.datetime({ offset: true });

/** Longest text of one message (CHECK `messages_body_length_ck`). */
export const MESSAGE_MAX = 2000;
export const REPORT_NOTE_MAX = 500;

/** api.yaml `Message`; a hidden one has neither text nor photo, for anybody. */
export const Message = z.object({
  id: Uuid,
  conversationId: Uuid,
  senderId: Uuid,
  clientMessageId: Uuid,
  body: z.string().nullable(),
  imageUrl: z.url().nullable(),
  readAt: IsoDateTime.nullable(),
  isHidden: z.boolean(),
  /** True only for the person who has reported it; the sender never learns of a report. */
  reportedByMe: z.boolean().optional(),
  createdAt: IsoDateTime,
});
export type Message = z.infer<typeof Message>;

export const MessagePage = cursorPage(Message);
export type MessagePage = z.infer<typeof MessagePage>;

export const ConversationRole = z.enum(['buyer', 'seller']);
export type ConversationRole = z.infer<typeof ConversationRole>;

/** api.yaml `Conversation`. For the buyer a listing that has left the shop is always `withdrawn`. */
export const Conversation = z.object({
  id: Uuid,
  listing: z.object({
    id: Uuid,
    title: z.string(),
    sizeEu: SizeEu,
    priceCzk: z.number().int(),
    status: ListingStatus,
    /** Somebody is paying for the pair right now. */
    isReserved: z.boolean(),
    thumbUrl: z.url().nullable(),
    aiConditionScore: z.number().int().nullable(),
  }),
  buyer: PublicUser,
  seller: PublicUser,
  myRole: ConversationRole,
  lastMessage: Message.nullable(),
  lastMessageAt: IsoDateTime.nullable(),
  unreadCount: z.number().int(),
  createdAt: IsoDateTime,
});
export type Conversation = z.infer<typeof Conversation>;

export const ConversationPage = cursorPage(Conversation);
export type ConversationPage = z.infer<typeof ConversationPage>;

/** `GET /conversations`, parsed from the URL. */
export const ListConversationsQuery = z.object({ cursor: Cursor.optional(), limit: Limit });
export type ListConversationsQuery = z.output<typeof ListConversationsQuery>;

export const OpenConversationInput = z.strictObject({ listingId: Uuid });
export type OpenConversationInput = z.infer<typeof OpenConversationInput>;

/** `GET /conversations/{id}/messages`: newest first, or with `after` everything newer than it, oldest first. */
export const ListMessagesQuery = z.object({
  after: Uuid.optional(),
  cursor: Cursor.optional(),
  limit: Limit,
});
export type ListMessagesQuery = z.output<typeof ListMessagesQuery>;

/** `POST /conversations/{id}/messages`: a text, a photo, or both. */
export const SendMessageInput = z
  .strictObject({
    clientMessageId: Uuid,
    body: freeText(MESSAGE_MAX).optional(),
    imageKey: z.string().min(1).max(200).optional(),
  })
  .refine(({ body, imageKey }) => Boolean(body) || imageKey !== undefined, {
    path: ['body'],
    error: 'a message needs a text or a photo',
  });
export type SendMessageInput = z.output<typeof SendMessageInput>;

/** `POST /conversations/{id}/images`: the key goes into the message, unused ones are deleted after a day. */
export const UploadedImage = z.object({ imageKey: z.string(), imageUrl: z.url() });
export type UploadedImage = z.infer<typeof UploadedImage>;

export const MarkReadInput = z.strictObject({ lastMessageId: Uuid });
export type MarkReadInput = z.infer<typeof MarkReadInput>;

/** `POST /messages/{id}/report`: by the recipient; the sender is never told. */
export const ReportMessageInput = z.strictObject({
  reason: ReportReason,
  note: freeText(REPORT_NOTE_MAX).optional(),
});
export type ReportMessageInput = z.output<typeof ReportMessageInput>;

/** api.yaml `MessageReport`, for whoever wrote it and for admins. */
export const MessageReport = z.object({
  id: Uuid,
  messageId: Uuid,
  reason: ReportReason,
  note: z.string().nullable().optional(),
  status: ReportStatus,
  createdAt: IsoDateTime,
  resolvedAt: IsoDateTime.nullable().optional(),
});
export type MessageReport = z.infer<typeof MessageReport>;
