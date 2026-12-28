import { Conversation, Message, UploadedImage, type SendMessageInput } from '@solecheck/contracts';
import { expect } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import type { AppPrismaClient } from '../server/db/client.ts';
import { callApi } from './api.ts';
import { apiJson, randomIp } from './auth.ts';
import { createActiveListing } from './fixtures.ts';
import { testJpeg } from './jpeg.ts';
import { signedIn, type Person } from './sellers.ts';

/** The body of a response that has to match api.yaml. */
export async function bodyOf(res: Response, method: string, path: string, status = 200): Promise<unknown> {
  expect(res.status).toBe(status);
  const body: unknown = await res.json();
  expect(validateAgainst(responseSchemaPointer(method, path, status), body)).toEqual([]);
  return body;
}

export const get = (path: string, token?: string) =>
  apiJson(path, undefined, { method: 'GET', ...(token === undefined ? {} : { token }) });

export async function open(listingId: string, token: string, status = 201): Promise<Conversation> {
  const res = await apiJson('/conversations', { listingId }, { token });
  return Conversation.parse(await bodyOf(res, 'post', '/conversations', status));
}

type Text = { clientMessageId?: string | undefined } & Omit<Partial<SendMessageInput>, 'clientMessageId'>;

/** A raw attempt; `clientMessageId` is a new one unless given. */
export const post = (conversationId: string, token: string, input: Text) =>
  apiJson(
    `/conversations/${conversationId}/messages`,
    { clientMessageId: crypto.randomUUID(), ...input },
    { token },
  );

export async function send(
  conversationId: string,
  token: string,
  input: Text,
  status = 201,
): Promise<Message> {
  const res = await post(conversationId, token, input);
  return Message.parse(await bodyOf(res, 'post', '/conversations/{conversationId}/messages', status));
}

/** The only file of a multipart request, as the app sends it. */
export function uploadPhoto(
  method: 'POST' | 'PUT',
  path: string,
  token: string | undefined,
  bytes: BlobPart = testJpeg(),
) {
  const form = new FormData();
  form.append('full', new File([bytes], 'full.jpg', { type: 'image/jpeg' }));
  return callApi(`/api/v1${path}`, {
    method,
    headers: {
      'cf-connecting-ip': randomIp(),
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    body: form,
  });
}

/** A raw upload of a photo for a message. */
export const uploadImage = (conversationId: string, token: string | undefined, bytes?: BlobPart) =>
  uploadPhoto('POST', `/conversations/${conversationId}/images`, token, bytes);

export async function imageKeyOf(conversationId: string, token: string): Promise<string> {
  const res = await uploadImage(conversationId, token);
  return UploadedImage.parse(await bodyOf(res, 'post', '/conversations/{conversationId}/images', 201))
    .imageKey;
}

export const getMedia = (key: string, token?: string) =>
  callApi(`/api/v1/media/${encodeURIComponent(key)}`, {
    headers: {
      'cf-connecting-ip': randomIp(),
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
  });

export type Chat = { buyer: Person; seller: Person; listingId: string; id: string };

/** A buyer who has just opened a conversation about a pair of the seller. */
export async function startChat(prisma: AppPrismaClient): Promise<Chat> {
  const [buyer, seller] = await Promise.all([signedIn(prisma), signedIn(prisma)]);
  const { listing } = await createActiveListing(prisma, seller.id);
  const { id } = await open(listing.id, buyer.token);
  return { buyer, seller, listingId: listing.id, id };
}
