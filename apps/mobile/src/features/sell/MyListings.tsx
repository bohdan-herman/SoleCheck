import type { ListingStatus, MyListingSummary } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { formatCzk, formatSize } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useAuthGate } from '../../auth/gate';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { useActionMenu, type MenuItem } from '../../ui/ActionMenu';
import { Badge } from '../../ui/Badge';
import { FilterChip } from '../../ui/Chip';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { PackageOpenIcon, WifiOffIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { TextButton } from '../../ui/TextButton';
import { TitledScreen } from '../../ui/TitledScreen';
import { useToast } from '../../ui/Toast';
import { DraftRow } from './DraftRow';
import { ListingRow } from './ListingRow';
import { statusLook, statusText } from './status';
import { useListingActions, useOpenWizard } from './useListingActions';
import { useMyListingCounts, useMyListings } from './useSelling';

const SEGMENTS: readonly { status: ListingStatus; label: string; empty: string }[] = [
  { status: 'active', label: 'Aktivní', empty: 'Žádné aktivní inzeráty' },
  { status: 'checking', label: 'Na kontrole', empty: 'Žádné inzeráty na kontrole' },
  { status: 'draft', label: 'Koncepty', empty: 'Žádné koncepty' },
  { status: 'rejected', label: 'Zamítnuté', empty: 'Žádné zamítnuté inzeráty' },
  { status: 'withdrawn', label: 'Stažené', empty: 'Žádné stažené inzeráty' },
  { status: 'sold', label: 'Prodané', empty: 'Žádné prodané páry' },
];
const SKELETON_ROWS = [0, 1, 2, 3];
const NEW_LISTING = '/sell/model';

/** What the owner can do in each status (design.md § 6.6 U4, § 6.8). */
function useRowActions(): (listing: MyListingSummary) => readonly MenuItem[] {
  const router = useRouter();
  const actions = useListingActions(useOpenWizard());
  return (listing) => {
    const { id, status, aiCheckStatus } = listing;
    const remove = {
      label: 'Smazat',
      danger: true,
      onPress: () => {
        actions.confirmRemoval(listing);
      },
    };
    switch (status) {
      case 'active':
        return [
          {
            label: 'Upravit cenu a popis',
            onPress: () => {
              router.push({ pathname: '/listing/[id]/edit', params: { id } });
            },
          },
          {
            label: 'Upravit fotky',
            onPress: () => {
              actions.confirmEditPhotos(id);
            },
          },
          {
            label: 'Stáhnout z prodeje',
            danger: true,
            onPress: () => {
              actions.confirmWithdraw(id);
            },
          },
        ];
      case 'checking':
        return aiCheckStatus === 'queued'
          ? [
              {
                label: 'Zrušit odeslání',
                danger: true,
                onPress: () => {
                  actions.confirmUnsubmit(id);
                },
              },
            ]
          : [];
      case 'rejected':
        return [
          { label: 'Upravit a zkusit znovu', onPress: () => void actions.reopen(id, 'photos') },
          remove,
        ];
      case 'withdrawn':
        return [
          { label: 'Upravit a vrátit do prodeje', onPress: () => void actions.reopen(id, 'summary') },
          remove,
        ];
      // A draft has a row of its own, and a sold pair stays as it is.
      case 'draft':
      case 'sold':
        return [];
    }
  };
}

function factsOf({ sizeEu, priceCzk, aiConditionScore }: MyListingSummary): string {
  return [
    sizeEu === null ? null : formatSize('EU', sizeEu),
    priceCzk === null ? null : formatCzk(priceCzk),
    aiConditionScore === null ? null : `AI ${aiConditionScore}/10`,
  ]
    .filter((fact) => fact !== null)
    .join(' · ');
}

function Segments({ value, onChange }: { value: ListingStatus; onChange: (status: ListingStatus) => void }) {
  const counts = useMyListingCounts();
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          gap: spacing[2],
          paddingHorizontal: layout.gutter,
          paddingVertical: spacing[3],
        }}
      >
        {SEGMENTS.map(({ status, label }) => (
          <FilterChip
            key={status}
            testID={`segment-${status}`}
            label={counts ? `${label} ${counts[status]}` : label}
            selected={status === value}
            onPress={() => {
              onChange(status);
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function Listings({ status, empty }: { status: ListingStatus; empty: string }) {
  const router = useRouter();
  const online = useOnline();
  const toast = useToast();
  const requireVerifiedUser = useAuthGate();
  const { menu, openMenu } = useActionMenu();
  const actionsOf = useRowActions();
  const { query, listings } = useMyListings([status]);
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);

  const open = ({ id }: MyListingSummary) => {
    if (status === 'checking' || status === 'rejected') {
      router.push({ pathname: '/sell/result/[listingId]', params: { listingId: id } });
    } else {
      router.push({ pathname: '/listing/[id]', params: { id } });
    }
  };
  const openActions = (listing: MyListingSummary, items: readonly MenuItem[]) => {
    if (online) openMenu({ title: `${listing.product.model} ${listing.product.colorway}`, items });
    else toast(OFFLINE_HINT);
  };

  const nothing = () => {
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (query.data) {
      return (
        <EmptyState
          testID="my-listings-empty"
          icon={PackageOpenIcon}
          title={empty}
          action={{
            label: 'Nový inzerát',
            onPress: () => {
              if (requireVerifiedUser('sell', NEW_LISTING)) router.push(NEW_LISTING);
            },
          }}
        />
      );
    }
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <Skeleton testID="my-listings-loading">
        <View style={{ gap: spacing[3] }}>
          {SKELETON_ROWS.map((row) => (
            <SkeletonBlock key={row} height={88} rounded="lg" />
          ))}
        </View>
      </Skeleton>
    );
  };

  return (
    <>
      <FlatList
        data={listings}
        keyExtractor={({ id }) => id}
        contentContainerStyle={{
          paddingHorizontal: layout.gutter,
          paddingBottom: spacing[6],
          gap: spacing[3],
        }}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching && !query.isFetchingNextPage}
            onRefresh={() => void query.refetch()}
          />
        }
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError)
            void query.fetchNextPage();
        }}
        ListEmptyComponent={nothing()}
        ListFooterComponent={
          query.isFetchNextPageError ? (
            <TextButton label="Zkusit znovu" onPress={() => void query.fetchNextPage()} />
          ) : undefined
        }
        renderItem={({ item }) => {
          if (item.status === 'draft') return <DraftRow draft={item} />;
          const items = actionsOf(item);
          return (
            <ListingRow
              listing={item}
              detail={factsOf(item)}
              spoken={statusText(item)}
              onPress={() => {
                open(item);
              }}
              onMenu={
                items.length === 0
                  ? undefined
                  : () => {
                      openActions(item, items);
                    }
              }
            >
              <Badge {...statusLook(item)} label={statusText(item)} />
            </ListingRow>
          );
        }}
      />
      {menu}
    </>
  );
}

/** U4 Moje inzeráty (design.md § 6.6). */
export function MyListings() {
  const [status, setStatus] = useState<ListingStatus>('active');
  const segment = SEGMENTS.find((item) => item.status === status);
  return (
    <TitledScreen title="Moje inzeráty" testID="my-listings">
      <Segments value={status} onChange={setStatus} />
      <Listings key={status} status={status} empty={segment?.empty ?? ''} />
    </TitledScreen>
  );
}
