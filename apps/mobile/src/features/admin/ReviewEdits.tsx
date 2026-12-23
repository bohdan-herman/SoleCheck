import type { AiCardDefect, AiCheck, AiReviewDecision, PhotoAngle } from '@solecheck/contracts';
import { MAX_DEFECTS } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { DEFECT_CODES, DEFECT_LABELS_CS, PHOTO_ANGLES } from '@solecheck/domain';
import { View } from 'react-native';
import { ANGLE_LABELS } from '../../labels/catalog';
import { useActionMenu } from '../../ui/ActionMenu';
import { ListRow } from '../../ui/ListRow';
import { NumberStepper } from '../../ui/NumberStepper';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { severityLabel } from '../listing-detail/ai-text';

/** What the admin corrects before approving; it starts as the answer of the AI. */
export type Corrections = {
  authenticityPct: number | null;
  conditionScore: number | null;
  defects: readonly AiCardDefect[];
};

export function correctionsOf({ authenticityPct, conditionScore, defects }: AiCheck): Corrections {
  return { authenticityPct, conditionScore, defects };
}

/** Only what differs from the check goes with the approval. */
export function approvalOf(check: AiCheck, edited: Corrections): AiReviewDecision {
  const { authenticityPct, conditionScore, defects } = edited;
  return {
    decision: 'approve',
    ...(authenticityPct === null || authenticityPct === check.authenticityPct ? {} : { authenticityPct }),
    ...(conditionScore === null || conditionScore === check.conditionScore ? {} : { conditionScore }),
    ...(defects === check.defects ? {} : { defects: [...defects] }),
  };
}

const SEVERITIES = ['minor', 'moderate', 'major'] as const;
const START_PCT = 90;
const START_SCORE = 5;
const PCT_LEAP = 10;

type Props = { value: Corrections; onChange: (value: Corrections) => void };

/** «Úprava hodnocení» (design.md AD2). */
export function ReviewEdits({ value, onChange }: Props) {
  const { menu, openMenu } = useActionMenu();
  const { defects } = value;
  const setDefects = (next: readonly AiCardDefect[]) => {
    onChange({ ...value, defects: next });
  };

  const chooseSeverity = (title: string, onChoose: (severity: AiCardDefect['severity']) => void) => {
    openMenu({
      title,
      items: SEVERITIES.map((severity) => ({
        label: severityLabel(severity),
        onPress: () => {
          onChoose(severity);
        },
      })),
    });
  };
  const chooseAngle = (title: string, onChoose: (angle: PhotoAngle) => void) => {
    openMenu({
      title,
      items: PHOTO_ANGLES.map((angle) => ({
        label: ANGLE_LABELS[angle],
        onPress: () => {
          onChoose(angle);
        },
      })),
    });
  };
  const addDefect = () => {
    openMenu({
      title: 'Přidat vadu',
      items: DEFECT_CODES.map((code) => {
        const labelCs = DEFECT_LABELS_CS[code];
        return {
          label: labelCs,
          onPress: () => {
            chooseAngle(labelCs, (angle) => {
              chooseSeverity(labelCs, (severity) => {
                setDefects([...defects, { code, labelCs, angle, severity }]);
              });
            });
          },
        };
      }),
    });
  };
  const editDefect = (index: number, defect: AiCardDefect) => {
    const replace = (patch: Partial<AiCardDefect>) => {
      setDefects(defects.map((item, at) => (at === index ? { ...item, ...patch } : item)));
    };
    openMenu({
      title: defect.labelCs,
      items: [
        {
          label: 'Změnit závažnost',
          onPress: () => {
            chooseSeverity(defect.labelCs, (severity) => {
              replace({ severity });
            });
          },
        },
        {
          label: 'Změnit fotku',
          onPress: () => {
            chooseAngle(defect.labelCs, (angle) => {
              replace({ angle });
            });
          },
        },
        {
          label: 'Odebrat vadu',
          danger: true,
          onPress: () => {
            setDefects(defects.filter((_, at) => at !== index));
          },
        },
      ],
    });
  };

  return (
    <View testID="review-edits" style={{ gap: spacing[3] }}>
      <NumberStepper
        testID="edit-pct"
        label="Pravost"
        value={value.authenticityPct}
        min={0}
        max={100}
        start={START_PCT}
        leap={PCT_LEAP}
        suffix=" %"
        onChange={(authenticityPct) => {
          onChange({ ...value, authenticityPct });
        }}
      />
      <NumberStepper
        testID="edit-score"
        label="Stav"
        value={value.conditionScore}
        min={1}
        max={10}
        start={START_SCORE}
        suffix=" / 10"
        onChange={(conditionScore) => {
          onChange({ ...value, conditionScore });
        }}
      />
      {value.authenticityPct === null || value.conditionScore === null ? (
        <Text variant="footnote" tone="secondary">
          Bez obou čísel bude u inzerátu jen „Ověřeno ručně“ bez AI karty.
        </Text>
      ) : null}
      {defects.map((defect, index) => (
        <ListRow
          key={`${defect.code}-${defect.angle}-${index}`}
          testID={`edit-defect-${index}`}
          label={defect.labelCs}
          value={`${ANGLE_LABELS[defect.angle]} · ${severityLabel(defect.severity)}`}
          onPress={() => {
            editDefect(index, defect);
          }}
        />
      ))}
      {defects.length < MAX_DEFECTS ? (
        <TextButton testID="add-defect" label="Přidat vadu" onPress={addDefect} />
      ) : null}
      {menu}
    </View>
  );
}
