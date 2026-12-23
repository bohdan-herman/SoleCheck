import { REVIEW_NOTE_MAX } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Button } from '../../ui/Button';
import { FilterChip } from '../../ui/Chip';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { useDecision } from './useReviews';

/** The seller reads the reason, so no word of a fake here (design.md § 11.3). */
const REASONS = [
  'Nečitelný štítek',
  'Neodpovídá modelu',
  'Pravost nelze potvrdit',
  'Nekvalitní fotky',
] as const;

/** «Důvod zamítnutí» of AD2: ready-made reasons that can be put into one's own words. */
export function RejectSheet({ aiCheckId }: { aiCheckId: string }) {
  const online = useOnline();
  const { busy, decide } = useDecision(aiCheckId);
  const [note, setNote] = useState('');
  const text = note.trim();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        testID="reject-sheet"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[4] }}
      >
        <Text variant="title2" accessibilityRole="header">
          Důvod zamítnutí
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>
          {REASONS.map((reason) => {
            const sentence = `${reason}.`;
            const selected = note.includes(sentence);
            return (
              <FilterChip
                key={reason}
                testID={`reason-${reason}`}
                label={reason}
                selected={selected}
                onPress={() => {
                  setNote(
                    selected
                      ? note.replace(sentence, '').replace(/ {2,}/g, ' ').trim()
                      : [text, sentence].filter((part) => part !== '').join(' '),
                  );
                }}
              />
            );
          })}
        </View>
        <Input
          testID="reject-note"
          label="Uvidí ho prodejce"
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={REVIEW_NOTE_MAX}
          helper={`${note.length}/${REVIEW_NOTE_MAX}`}
        />
        {online ? null : (
          <Text variant="footnote" tone="secondary" align="center">
            {OFFLINE_HINT}
          </Text>
        )}
        <Button
          testID="reject-confirm"
          label="Zamítnout inzerát"
          variant="danger"
          loading={busy}
          disabled={!online || text === ''}
          onPress={() => void decide({ decision: 'reject', note: text })}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
