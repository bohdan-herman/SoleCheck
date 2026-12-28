import type { ListingDetail, PhotoAngle } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { formatCount, formatCzk, formatSize, isPublicListing, spokenSize } from '@solecheck/domain';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchConfig } from '../../api/catalog';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import {
  CATEGORY_LABELS,
  colorLabel,
  CONDITION_LABELS,
  GENDER_LABELS,
  STATUS_LABELS,
} from '../../labels/catalog';
import { otherSizes } from '../../labels/size';
import { useOnline } from '../../net/online';
import { usePreferences } from '../../state/preferences';
import { Avatar } from '../../ui/Avatar';
import { Badge } from '../../ui/Badge';
import { Banner } from '../../ui/Banner';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { ChevronLeftIcon, ClockIcon, EyeOffIcon, WifiOffIcon } from '../../ui/icons';
import { OfflineBanner } from '../../ui/OfflineBanner';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { AiCard, ManualCheckCard } from './AiCard';
import { Description } from './Description';
import { DetailActions } from './DetailActions';
import { Gallery } from './Gallery';
import { OtherOffers } from './OtherOffers';
import { useListing } from './useListing';

const AVATAR = 40;
const SKELETON_LINES = ['40%', '80%', '50%', '60%'] as const;

function Row({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing[2],
      }}
    >
      {children}
    </View>
  );
}

/** Shown once the server says how much it is; a guess about money would be worse than nothing. */
function ShippingNote() {
  const config = useQuery({ queryKey: ['config'], queryFn: fetchConfig, staleTime: Infinity });
  if (!config.data) return null;
  return (
    <Text variant="footnote" tone="secondary">
      {`+ doprava ${formatCzk(config.data.shippingFeeCzk)}`}
    </Text>
  );
}

function Price({ listing }: { listing: ListingDetail }) {
  if (listing.priceCzk === null) return null;
  return (
    <Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing[2] }}>
        <Text variant="priceLarge" accessibilityLabel={`${formatCount(listing.priceCzk)} korun`}>
          {formatCzk(listing.priceCzk)}
        </Text>
        {listing.isReserved ? <Badge tone="warning" icon={ClockIcon} label="Rezervováno" /> : null}
        {listing.status === 'withdrawn' ? <Badge icon={EyeOffIcon} label={STATUS_LABELS.withdrawn} /> : null}
      </View>
      <ShippingNote />
    </Row>
  );
}

/** «Velikost EU 43», «US 9,5 · UK 8,5» by the brand's chart; a system the chart does not reach is left out. */
function Size({ listing }: { listing: ListingDetail }) {
  const { sizeEu, product } = listing;
  const preferred = usePreferences((state) => state.sizeSystem);
  if (sizeEu === null) return null;
  const others = otherSizes(product, sizeEu, preferred);
  return (
    <View>
      <Text variant="bodyStrong" accessibilityLabel={`Velikost ${spokenSize('EU', sizeEu)}`}>
        {`Velikost ${formatSize('EU', sizeEu)}`}
      </Text>
      {others.length > 0 ? (
        <Text
          variant="footnote"
          tone="secondary"
          accessibilityLabel={others.map(({ system, size }) => spokenSize(system, size)).join(', ')}
        >
          {others.map(({ system, size }) => formatSize(system, size)).join(' · ')}
        </Text>
      ) : null}
    </View>
  );
}

function Seller({ seller }: { seller: ListingDetail['seller'] }) {
  return (
    <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
      <Avatar name={seller.name} size={AVATAR} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{seller.name}</Text>
        <Text variant="footnote" tone="secondary">
          {`Na SoleCheck od ${seller.memberSinceYear}`}
        </Text>
      </View>
    </View>
  );
}

function Parameters({ product }: { product: ListingDetail['product'] }) {
  const rows = [
    ['Kategorie', CATEGORY_LABELS[product.category]],
    ['Pohlaví', GENDER_LABELS[product.gender]],
    ['Barva', colorLabel(product.primaryColor)],
    ...(product.releaseDate === null ? [] : [['Rok vydání', product.releaseDate.slice(0, 4)]]),
  ] as const;
  return (
    <View style={{ gap: spacing[2] }}>
      {rows.map(([name, value]) => (
        <View
          key={name}
          accessible
          accessibilityLabel={`${name}, ${value}`}
          style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing[4] }}
        >
          <Text variant="callout" tone="secondary">
            {name}
          </Text>
          <Text variant="callout">{value}</Text>
        </View>
      ))}
    </View>
  );
}

function DetailSkeleton() {
  return (
    <Skeleton testID="detail-loading">
      <SkeletonBlock aspectRatio={4 / 3} rounded="none" />
      <View style={{ padding: layout.gutter, gap: spacing[4] }}>
        {SKELETON_LINES.map((width) => (
          <SkeletonBlock key={width} width={width} height={spacing[5]} />
        ))}
        <SkeletonBlock height={220} rounded="xl" />
      </View>
    </Skeleton>
  );
}

/** Nothing is published unchecked: without a result of the AI it was a person who approved it. */
function Check({
  listing,
  onOpenAngle,
}: {
  listing: ListingDetail;
  onOpenAngle: (angle: PhotoAngle) => void;
}) {
  if (listing.aiCard) return <AiCard card={listing.aiCard} onOpenAngle={onOpenAngle} />;
  return listing.status === 'active' || listing.status === 'sold' ? <ManualCheckCard /> : null;
}

function Detail({ listing }: { listing: ListingDetail }) {
  const router = useRouter();
  const { product, photos, description } = listing;
  const openPhoto = (position: number) => {
    router.push({ pathname: '/listing/[id]/photos', params: { id: listing.id, photo: position } });
  };
  const openAngle = (angle: PhotoAngle) => {
    const position = photos.findIndex((photo) => photo.angle === angle);
    if (position >= 0) openPhoto(position);
  };
  return (
    <>
      <ScrollView testID="detail" style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: spacing[6] }}>
        <Gallery photos={photos} isPrivate={!isPublicListing(listing.status)} onOpen={openPhoto} />
        <View
          style={{
            padding: layout.gutter,
            gap: spacing[6],
            maxWidth: layout.maxContentWidth,
            width: '100%',
            alignSelf: 'center',
          }}
        >
          <View style={{ gap: spacing[2] }}>
            <Row>
              <Text variant="subhead" tone="secondary">
                {`${product.brand} · SKU ${product.sku}`}
              </Text>
              {listing.condition ? <Badge label={CONDITION_LABELS[listing.condition]} /> : null}
            </Row>
            <Text variant="title1" accessibilityRole="header">
              {`${product.model} „${product.colorway}“`}
            </Text>
            <Price listing={listing} />
            <Size listing={listing} />
          </View>
          {listing.status === 'sold' ? <Banner tone="info" text="Tento pár je prodaný." /> : null}
          <Check listing={listing} onOpenAngle={openAngle} />
          {description ? <Description text={description} /> : null}
          <Seller seller={listing.seller} />
          <Parameters product={product} />
          <OtherOffers offers={listing.otherSizes} />
        </View>
      </ScrollView>
      <DetailActions listing={listing} />
    </>
  );
}

/** C5 Detail inzerátu (design.md § 6.2). */
export function ListingDetailScreen({ id }: { id: string }) {
  const colors = useColors();
  const router = useRouter();
  const online = useOnline();
  const { query, unavailable } = useListing(id);
  useRefreshErrorToast({ ...query, isRefetchError: query.isRefetchError && !unavailable });

  const toCatalog = () => {
    router.dismissTo('/');
  };
  const content = () => {
    // Also when it was here a moment ago: sold out from under the reader or withdrawn.
    if (unavailable) {
      return (
        <EmptyState
          testID="detail-unavailable"
          icon={EyeOffIcon}
          title="Inzerát není dostupný"
          action={{ label: 'Zpět do katalogu', onPress: toCatalog }}
        />
      );
    }
    if (query.data) return <Detail listing={query.data} />;
    if (query.isError) {
      return <ErrorState testID="detail-error" error={query.error} onRetry={() => void query.refetch()} />;
    }
    if (!online) return <EmptyState icon={WifiOffIcon} title="Inzerát se načte, až budete online." />;
    return <DetailSkeleton />;
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg.canvas }}>
      <OfflineBanner />
      <View style={{ flex: 1 }}>
        <View style={{ position: 'absolute', top: spacing[2], left: spacing[3], zIndex: 1 }}>
          <IconButton
            testID="detail-back"
            icon={ChevronLeftIcon}
            label="Zpět"
            variant="floating"
            onPress={() => {
              // Opened from a link there is nothing behind it.
              if (router.canGoBack()) router.back();
              else toCatalog();
            }}
          />
        </View>
        {content()}
      </View>
    </SafeAreaView>
  );
}
