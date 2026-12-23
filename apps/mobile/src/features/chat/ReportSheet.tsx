import { REPORT_NOTE_MAX, type ReportReason } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { reportMessage } from '../../api/chat';
import { errorNotice } from '../../api/error-notice';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { RadioRow } from '../../ui/ChoiceRow';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { useChatCache, useMessages } from './useChat';

const REASONS: readonly { value: ReportReason; label: string }[] = [
  { value: 'spam', label: 'Spam' },
  { value: 'abuse', label: 'Urážky nebo obtěžování' },
  { value: 'scam', label: 'Pokus o podvod' },
  { value: 'other', label: 'Jiné' },
];

/** What is being reported, so that nobody reports another message by mistake. */
function Quote({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View
      testID="report-quote"
      style={{ backgroundColor: colors.chat.theirsBg, borderRadius: radius.md, padding: spacing[3] }}
    >
      <Text variant="callout" color={colors.chat.theirsFg} numberOfLines={3}>
        {text}
      </Text>
    </View>
  );
}

type Props = { conversationId: string; messageId: string };

/** M3 Nahlásit zprávu (design.md § 6.4). */
export function ReportSheet({ conversationId, messageId }: Props) {
  const router = useRouter();
  const online = useOnline();
  const toast = useToast();
  const chat = useChatCache();
  const { withToken } = useSession();
  const { messages } = useMessages(conversationId, false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const message = messages.find(({ id }) => id === messageId);

  const send = async () => {
    if (reason === null) return;
    setBusy(true);
    setError(null);
    try {
      await withToken((token) =>
        reportMessage(token, messageId, { reason, ...(note.trim() === '' ? {} : { note }) }),
      );
      chat.markReported(conversationId, messageId);
      toast('Zpráva nahlášena');
      router.back();
    } catch (failure) {
      setError(errorNotice(failure).text);
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        testID="report-sheet"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[4] }}
      >
        <Text variant="title2" accessibilityRole="header">
          Nahlásit zprávu
        </Text>
        {message ? <Quote text={message.body ?? 'Fotka'} /> : null}
        <View accessibilityRole="radiogroup" accessibilityLabel="Proč?">
          <Text variant="subhead">Proč?</Text>
          {REASONS.map(({ value, label }) => (
            <RadioRow
              key={value}
              testID={`report-${value}`}
              label={label}
              selected={value === reason}
              onPress={() => {
                setReason(value);
              }}
            />
          ))}
        </View>
        <Input
          testID="report-note"
          label="Poznámka (nepovinné)"
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={REPORT_NOTE_MAX}
          helper={`${note.length}/${REPORT_NOTE_MAX}`}
        />
        <Text variant="footnote" tone="secondary">
          Zprávu uvidí administrátor SoleCheck. Odesílatel se o nahlášení nedozví.
        </Text>
        {error === null ? null : <Banner testID="report-error" tone="danger" text={error} />}
        {online ? null : (
          <Text variant="footnote" tone="secondary" align="center">
            {OFFLINE_HINT}
          </Text>
        )}
        <Button
          testID="report-send"
          label="Nahlásit"
          variant="danger"
          loading={busy}
          disabled={!online || reason === null}
          onPress={() => void send()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
