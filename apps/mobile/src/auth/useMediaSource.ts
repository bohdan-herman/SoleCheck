import { readApiBaseUrl } from '../api/config';
import { useSession } from './session';

export type MediaSource = { uri: string; headers?: Record<string, string> };

/**
 * Where to load a photo from. One that is not open to everyone (a draft, a
 * chat) is served only to its people, so it is asked for with the session.
 * Public photos go without it: the server then need not look the session up.
 * The token never goes to an address outside our own API.
 */
export function useMediaSource(uri: string, isPrivate: boolean): MediaSource {
  const { state } = useSession();
  if (!isPrivate || state.status !== 'signedIn') return { uri };
  if (!uri.startsWith(`${readApiBaseUrl()}/`)) return { uri };
  return { uri, headers: { authorization: `Bearer ${state.token}` } };
}
