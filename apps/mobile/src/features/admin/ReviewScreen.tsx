import type { AdminAiReviewItem, PhotoAngle } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatCzk, formatSize, isOtherSku } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { ApiError } from '../../api/client';
import { CONDITION_LABELS } from '../../labels/catalog';
import { conditionLevel } from '../../labels/condition';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Badge } from '../../ui/Badge';
import { Banner } from '../../ui/Banner';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { ChevronDownIcon, CircleAlertIcon, EyeOffIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { TitledScreen } from '../../ui/TitledScreen';
import { AngleChecks } from '../ai-check/AngleChecks';
import { CardFrame, Defects, Tile } from '../listing-detail/AiCard';
import { exactPercent, REASON_LABELS, VERDICT_LABELS, VERDICT_TONES } from './labels';
import { approvalOf, correctionsOf, ReviewEdits } from './ReviewEdits';
import { useDecision, useReview } from './useReviews';

type AiCheck = AdminAiReviewItem['aiCheck'];

/** A section that opens on demand. */
function Fold({
  title,
  testID,
  color,
  children,
}: {
  title: string;
  testID: string;
  color?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: spacing[3] }}>
      <TextButton
        testID={testID}
        label={title}
        spokenLabel={`${title}, ${open ? 'skrýt' : 'zobrazit'}`}
        trailingIcon={ChevronDownIcon}
        onPress={() => {
          setOpen(!open);
        }}
        {...(color === undefined ? {} : { color })}
      />
      {open ? children : null}
    </View>
  );
}

/** «SKU na štítku» against «SKU v katalogu»; a difference has an icon and a word, not only a colour. */
function SkuCheck({ read, sku }: { read: string | null; sku: string }) {
  const { ai } = useColors();
  return (
    <View testID="sku-check" style={{ gap: spacing[1] }}>
      <Text variant="callout" color={ai.cardText}>
        {`SKU na štítku: ${read ?? 'nepřečteno'}`}
      </Text>
      <Text variant="callout" color={ai.cardText}>
        {`SKU v katalogu: ${sku}`}
      </Text>
      {isOtherSku(read, sku) ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Badge tone="danger" icon={CircleAlertIcon} label="SKU nesouhlasí" />
        </View>
      ) : null}
    </View>
  );
}

function AiAnswer({
  check,
  sku,
  onOpenAngle,
}: {
  check: AiCheck;
  sku: string;
  onOpenAngle: (angle: PhotoAngle) => void;
}) {
  const { ai } = useColors();
  const { authenticityPct, conditionScore, verdict, reviewReason, summaryCs, durationMs, rawOutput } = check;
  const footer = [check.modelVersion, durationMs === null ? null : `${(durationMs / 1000).toFixed(1)} s`]
    .filter((part) => part !== null)
    .join(' · ')
    .replace('.', ',');
  return (
    <CardFrame
      testID="review-card"
      badge={verdict ? <Badge tone={VERDICT_TONES[verdict]} label={VERDICT_LABELS[verdict]} /> : null}
      footer={footer}
    >
      {reviewReason ? (
        <Text variant="bodyStrong" color={ai.cardText}>
          {`Důvod kontroly: ${REASON_LABELS[reviewReason]}`}
        </Text>
      ) : null}
      {authenticityPct === null || conditionScore === null ? null : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] }}>
          <Tile
            value={exactPercent(authenticityPct)}
            unit="%"
            caption="AI odhad pravosti"
            share={authenticityPct / 100}
            spoken={`AI odhad pravosti ${exactPercent(authenticityPct)} procent`}
          />
          <Tile
            value={String(conditionScore)}
            unit="/ 10"
            caption={`stav · ${conditionLevel(conditionScore).word}`}
            share={conditionScore / 10}
            spoken={`Stav ${conditionScore} z 10`}
          />
        </View>
      )}
      <SkuCheck read={check.labelSkuRead} sku={sku} />
      {summaryCs ? (
        <Text variant="callout" color={ai.cardText}>
          {summaryCs}
        </Text>
      ) : null}
      {verdict ? <Defects defects={check.defects} onOpen={onOpenAngle} /> : null}
      {rawOutput ? (
        <Fold title="Surová odpověď AI" testID="raw-output" color={ai.cardText}>
          <Text variant="caption" color={ai.cardTextSecondary} selectable>
            {JSON.stringify(rawOutput, null, 2)}
          </Text>
        </Fold>
      ) : null}
    </CardFrame>
  );
}

function ListingFacts({ review }: { review: AdminAiReviewItem }) {
  const colors = useColors();
  const { listing, seller, sellerStats } = review;
  const { product, sizeEu, condition, priceCzk, description } = listing;
  const facts = [
    sizeEu === null ? null : formatSize('EU', sizeEu),
    condition === null ? null : CONDITION_LABELS[condition],
    priceCzk === null ? null : formatCzk(priceCzk),
  ].filter((fact) => fact !== null);
  return (
    <View
      style={{
        gap: spacing[2],
        padding: spacing[4],
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <Text variant="title3" accessibilityRole="header">
        {`${product.brand} ${product.model} „${product.colorway}“`}
      </Text>
      <Text>{facts.join(' · ')}</Text>
      {description ? <Text variant="callout">{description}</Text> : null}
      <Text variant="footnote" tone="secondary" testID="seller-stats">
        {`${seller.name} · inzerátů ${sellerStats.listings}, zamítnutých ${sellerStats.rejected}`}
      </Text>
    </View>
  );
}

function Review({ review }: { review: AdminAiReviewItem }) {
  const router = useRouter();
  const online = useOnline();
  const { aiCheck, listing } = review;
  const { busy, decide } = useDecision(aiCheck.id);
  const [corrections, setCorrections] = useState(() => correctionsOf(aiCheck));
  const waits = aiCheck.status === 'needs_review';

  const openAngle = (angle: PhotoAngle) => {
    const photo = listing.photos.findIndex((item) => item.angle === angle);
    if (photo >= 0) router.push({ pathname: '/listing/[id]/photos', params: { id: listing.id, photo } });
  };
  const confirmApproval = () => {
    Alert.alert('Schválit a zveřejnit?', 'Inzerát se hned objeví v katalogu.', [
      { text: 'Zrušit', style: 'cancel' },
      { text: 'Schválit', onPress: () => void decide(approvalOf(aiCheck, corrections)) },
    ]);
  };

  return (
    <>
      <ScrollView
        testID="review"
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: layout.gutter, gap: spacing[6] }}
      >
        <AngleChecks
          photos={listing.photos}
          checks={aiCheck.angleChecks}
          surface="screen"
          onOpenAngle={openAngle}
        />
        <AiAnswer check={aiCheck} sku={listing.product.sku} onOpenAngle={openAngle} />
        <ListingFacts review={review} />
        {waits ? (
          <Fold title="Úprava hodnocení" testID="open-edits">
            <ReviewEdits value={corrections} onChange={setCorrections} />
          </Fold>
        ) : null}
      </ScrollView>
      {waits ? (
        <BottomBar
          secondary={
            <Button
              testID="reject"
              label="Zamítnout"
              variant="danger"
              disabled={!online || busy}
              onPress={() => {
                router.push({
                  pathname: '/admin/reviews/[aiCheckId]/reject',
                  params: { aiCheckId: aiCheck.id },
                });
              }}
            />
          }
          primary={
            <Button
              testID="approve"
              label="Schválit"
              loading={busy}
              disabled={!online}
              onPress={confirmApproval}
            />
          }
        >
          {online ? null : (
            <Text variant="footnote" tone="secondary" align="center">
              {OFFLINE_HINT}
            </Text>
          )}
        </BottomBar>
      ) : (
        <BottomBar testID="review-closed">
          <Banner tone="info" text="Tato kontrola už nečeká na rozhodnutí." />
        </BottomBar>
      )}
    </>
  );
}

/** AD2 Detail kontroly (design.md § 6.7). */
export function ReviewScreen({ aiCheckId }: { aiCheckId: string }) {
  const query = useReview(aiCheckId);
  const content = () => {
    if (query.data) return <Review key={aiCheckId} review={query.data} />;
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState icon={EyeOffIcon} title="Tato kontrola už neexistuje" />;
    }
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    return (
      <View style={{ padding: layout.gutter }}>
        <Skeleton testID="review-loading">
          <View style={{ gap: spacing[4] }}>
            <SkeletonBlock height={220} rounded="lg" />
            <SkeletonBlock height={260} rounded="xl" />
          </View>
        </Skeleton>
      </View>
    );
  };
  return (
    <TitledScreen title="Detail kontroly" testID="admin-review" hasFooter>
      {content()}
    </TitledScreen>
  );
}
