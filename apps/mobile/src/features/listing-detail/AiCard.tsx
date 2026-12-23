import type { AiCardDefect, AiCardPublic, PhotoAngle } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatDay } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ANGLE_LABELS } from '../../labels/catalog';
import { conditionLevel } from '../../labels/condition';
import { Badge } from '../../ui/Badge';
import { IconButton } from '../../ui/IconButton';
import {
  CircleAlertIcon,
  CircleCheckIcon,
  InfoIcon,
  ShieldCheckIcon,
  UserRoundCheckIcon,
} from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { authenticityPercent, severityLabel } from './ai-text';

const METER = 6;
const SUMMARY_LINES = 3;
const CHECKED_BY_TEAM = 'Zkontrolováno týmem SoleCheck';

function ManualBadge() {
  return <Badge tone="accent" icon={UserRoundCheckIcon} label="Ověřeno ručně" />;
}

/** «Ověřeno AI» or, after a person looked at it, «Ověřeno ručně» (architecture.md § 9.1). */
export function VerdictBadge({ card }: { card: AiCardPublic }) {
  if (card.reviewedByHuman) return <ManualBadge />;
  if (card.verdict === 'ok') return <Badge tone="accent" icon={ShieldCheckIcon} label="Ověřeno AI" />;
  return null;
}

type TileProps = { value: string; unit: string; caption: string; share: number; spoken: string };

export function Tile({ value, unit, caption, share, spoken }: TileProps) {
  const { ai } = useColors();
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      style={{
        flex: 1,
        minWidth: 130,
        backgroundColor: ai.cardRaised,
        borderRadius: radius.lg,
        padding: spacing[3],
        gap: spacing[2],
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing[1] }}>
        <Text variant="scoreLarge" color={ai.cardText}>
          {value}
        </Text>
        <Text variant="title3" color={ai.cardTextSecondary}>
          {unit}
        </Text>
      </View>
      <Text variant="footnote" color={ai.cardTextSecondary}>
        {caption}
      </Text>
      <View
        style={{
          height: METER,
          borderRadius: radius.full,
          backgroundColor: ai.meterTrack,
          overflow: 'hidden',
        }}
      >
        <View style={{ width: `${share * 100}%`, height: METER, backgroundColor: ai.meterFill }} />
      </View>
    </View>
  );
}

function DefectRow({ defect, onPress }: { defect: AiCardDefect; onPress: () => void }) {
  const { ai } = useColors();
  const detail = `${ANGLE_LABELS[defect.angle]} · ${severityLabel(defect.severity)}`;
  return (
    <Pressable
      testID={`defect-${defect.angle}`}
      accessibilityRole="button"
      accessibilityLabel={`${defect.labelCs}, ${ANGLE_LABELS[defect.angle]}, ${severityLabel(defect.severity)}`}
      accessibilityHint="Otevře fotku"
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[2],
        minHeight: layout.minTarget.android,
      }}
    >
      <CircleAlertIcon
        size={layout.iconSize.sm}
        strokeWidth={layout.iconStroke}
        color={defect.severity === 'major' ? ai.scoreLow : ai.scoreMid}
      />
      <View style={{ flex: 1 }}>
        <Text variant="callout" color={ai.cardText}>
          {defect.labelCs}
        </Text>
        <Text variant="footnote" color={ai.cardTextSecondary}>
          {detail}
        </Text>
      </View>
    </Pressable>
  );
}

export function Defects({
  defects,
  onOpen,
}: {
  defects: AiCardDefect[];
  onOpen: (angle: PhotoAngle) => void;
}): ReactNode {
  const { ai } = useColors();
  if (defects.length === 0) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
        <CircleCheckIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={ai.scoreHigh} />
        <Text variant="callout" color={ai.cardText}>
          Bez viditelných vad
        </Text>
      </View>
    );
  }
  return (
    <View>
      <Text variant="subhead" color={ai.cardTextSecondary} accessibilityRole="header">
        Zjištěné vady
      </Text>
      {defects.map((defect, index) => (
        <DefectRow
          key={`${defect.code}-${defect.angle}-${index}`}
          defect={defect}
          onPress={() => {
            onOpen(defect.angle);
          }}
        />
      ))}
    </View>
  );
}

/** What every AI card has: the dark surface, the title with a badge, the footer and «Jak funguje AI kontrola». */
export function CardFrame({
  badge,
  footer,
  testID,
  children,
}: {
  badge: ReactNode;
  footer: string;
  testID: string;
  children?: ReactNode;
}) {
  const { ai } = useColors();
  const router = useRouter();
  return (
    <View
      testID={testID}
      style={{
        backgroundColor: ai.cardBg,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: ai.cardBorder,
        padding: spacing[4],
        gap: spacing[4],
      }}
    >
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing[2] }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          <ShieldCheckIcon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={ai.cardText} />
          <Text variant="title3" color={ai.cardText} accessibilityRole="header">
            AI kontrola SoleCheck
          </Text>
        </View>
        {badge}
      </View>
      {children}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
        <View style={{ flex: 1 }}>
          <Text variant="footnote" color={ai.cardTextSecondary}>
            {footer}
          </Text>
        </View>
        <IconButton
          testID="ai-info"
          icon={InfoIcon}
          label="Jak funguje AI kontrola"
          color={ai.cardText}
          onPress={() => {
            router.push('/ai-info');
          }}
        />
      </View>
    </View>
  );
}

/**
 * A published pair without a result of the AI: its automatic check failed and
 * a person approved it, so there are no numbers to show.
 */
export function ManualCheckCard() {
  return <CardFrame testID="manual-check-card" badge={<ManualBadge />} footer={CHECKED_BY_TEAM} />;
}

type Props = {
  card: AiCardPublic;
  /** Opens C6 at the photo of a defect. */
  onOpenAngle: (angle: PhotoAngle) => void;
  /** Between the defects and the footer, e.g. the seller's photos with remarks (P5). */
  children?: ReactNode;
};

/** The public AI card (design.md § 8.6): dark in both themes, an estimate and never a promise. */
export function AiCard({ card, onOpenAngle, children }: Props) {
  const { ai } = useColors();
  const percent = authenticityPercent(card.authenticityPct);
  const { word } = conditionLevel(card.conditionScore);
  return (
    <CardFrame
      testID="ai-card"
      badge={<VerdictBadge card={card} />}
      footer={
        card.reviewedByHuman
          ? CHECKED_BY_TEAM
          : `Kontrola ${formatDay(new Date(card.checkedAt), new Date())} · ${card.modelVersion}`
      }
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] }}>
        <Tile
          value={String(percent)}
          unit="%"
          caption="AI odhad pravosti"
          share={percent / 100}
          spoken={`AI odhad pravosti ${percent} procent`}
        />
        <Tile
          value={String(card.conditionScore)}
          unit="/ 10"
          caption={`stav · ${word}`}
          share={card.conditionScore / 10}
          spoken={`Stav ${card.conditionScore} z 10, ${word.toLowerCase()}`}
        />
      </View>
      {card.summaryCs ? (
        <Text variant="callout" color={ai.cardText} numberOfLines={SUMMARY_LINES}>
          {card.summaryCs}
        </Text>
      ) : null}
      <Defects defects={card.defects} onOpen={onOpenAngle} />
      {children}
    </CardFrame>
  );
}
