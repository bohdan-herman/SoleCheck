import type {
  AiCheck,
  ListingDetail,
  ListingPatch,
  ListingPhoto,
  ListingStatus,
  MyListingsPage,
  PhotoAngle,
} from '@solecheck/contracts';
import { skipToken, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { ApiError } from '../../api/client';
import {
  createListing,
  deleteListing,
  deleteListingPhoto,
  fetchMyListings,
  moveListing,
  submitListing,
  updateListing,
  uploadListingPhoto,
  type ListingMove,
} from '../../api/selling';
import { useSession } from '../../auth/session';
import { photoForm, withRetry } from '../../media/upload';
import type { PreparedPhoto } from '../../media/compress';
import { listingKey, visitorKey } from '../listing-detail/useListing';

export const MY_LISTINGS = 'my-listings';

const COUNTS = 'my-listings-counts';

/** The numbers by status as the newest page of any list told them; undefined before the first one. */
export function useMyListingCounts(): MyListingsPage['counts'] | undefined {
  const { state } = useSession();
  return useQuery<MyListingsPage['counts']>({ queryKey: [COUNTS, visitorKey(state)], queryFn: skipToken })
    .data;
}

/** The seller's own listings in these statuses, newest first. */
export function useMyListings(statuses: readonly ListingStatus[]) {
  const { state, withToken } = useSession();
  const client = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: [MY_LISTINGS, visitorKey(state), statuses],
    queryFn: async ({ pageParam }) => {
      const page = await withToken((token) => fetchMyListings(token, statuses, pageParam));
      client.setQueryData([COUNTS, visitorKey(state)], page.counts);
      return page;
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: state.status === 'signedIn',
  });
  return { query, listings: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

function replacePhoto(
  photos: readonly ListingPhoto[],
  angle: PhotoAngle,
  photo?: ListingPhoto,
): ListingPhoto[] {
  return [...photos.filter((item) => item.angle !== angle), ...(photo ? [photo] : [])].sort(
    (a, b) => a.position - b.position,
  );
}

/** Everything a seller does with a listing; each answer updates what the screens have cached. */
export function useSelling() {
  const { state, withToken } = useSession();
  const client = useQueryClient();
  const visitor = visitorKey(state);
  return useMemo(() => {
    const listsChanged = () => {
      void client.invalidateQueries({ queryKey: [MY_LISTINGS] });
    };
    const keep = (listing: ListingDetail): ListingDetail => {
      client.setQueryData(listingKey(listing.id, visitor), listing);
      listsChanged();
      return listing;
    };
    const reload = (id: string) => client.invalidateQueries({ queryKey: listingKey(id, visitor) });
    /** The server knows better: the screen shows the current state next to the error. */
    const changing = async <T>(id: string, request: Promise<T>): Promise<T> => {
      try {
        return await request;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
          await reload(id);
          listsChanged();
        }
        throw error;
      }
    };
    const setPhoto = (id: string, angle: PhotoAngle, photo?: ListingPhoto) => {
      client.setQueryData<ListingDetail>(
        listingKey(id, visitor),
        (listing) => listing && { ...listing, photos: replacePhoto(listing.photos, angle, photo) },
      );
      listsChanged();
    };
    return {
      create: async (productId: string) => keep(await withToken((token) => createListing(token, productId))),
      update: async (listing: ListingDetail, patch: ListingPatch) =>
        keep(
          await changing(
            listing.id,
            withToken((token) => updateListing(token, listing, patch)),
          ),
        ),
      move: async (id: string, move: ListingMove) => {
        const listing = keep(
          await changing(
            id,
            withToken((token) => moveListing(token, id, move)),
          ),
        );
        // It has just left the catalogue, or was not in it.
        void client.invalidateQueries({ queryKey: ['listings'] });
        return listing;
      },
      submit: async (id: string): Promise<AiCheck> => {
        const check = await changing(
          id,
          withToken((token) => submitListing(token, id)),
        );
        void reload(id);
        listsChanged();
        return check;
      },
      remove: async (id: string): Promise<void> => {
        await changing(
          id,
          withToken((token) => deleteListing(token, id)),
        );
        client.removeQueries({ queryKey: listingKey(id, visitor) });
        listsChanged();
      },
      uploadPhoto: async (id: string, angle: PhotoAngle, prepared: PreparedPhoto): Promise<void> => {
        const send = () =>
          withRetry(() => withToken((token) => uploadListingPhoto(token, id, angle, photoForm(prepared))));
        setPhoto(id, angle, await changing(id, send()));
      },
      removePhoto: async (id: string, angle: PhotoAngle): Promise<void> => {
        await changing(
          id,
          withToken((token) => deleteListingPhoto(token, id, angle)),
        );
        setPhoto(id, angle);
      },
    };
  }, [client, visitor, withToken]);
}

export type Selling = ReturnType<typeof useSelling>;
