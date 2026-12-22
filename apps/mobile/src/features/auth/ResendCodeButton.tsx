import { ApiError } from '../../api/client';
import { useOnline } from '../../net/online';
import { TextButton } from '../../ui/TextButton';
import { errorNotice, type Notice } from '../../api/error-notice';
import { resendLimitText } from './messages';
import { formatCountdown, useCooldown } from './useCooldown';

const RESEND_SECONDS = 60;

type Props = {
  send: () => Promise<void>;
  /** True when a code left just before this screen opened: the first resend has to wait too. */
  justSent: boolean;
  /** «Poslat kód» where no code was sent yet (A6), «Poslat kód znovu» elsewhere. */
  label: string;
  /** Null when sending starts, the problem when it fails. */
  onNotice: (notice: Notice | null) => void;
  onSent?: () => void;
  testID: string;
};

/** Sends an e-mail code, at most once a minute (design.md A3, A5, A6). */
export function ResendCodeButton({ send, justSent, label, onNotice, onSent, testID }: Props) {
  const online = useOnline();
  const cooldown = useCooldown(justSent ? RESEND_SECONDS : 0);

  async function resend() {
    onNotice(null);
    try {
      await send();
      cooldown.restart(RESEND_SECONDS);
      onSent?.();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'rate_limited') {
        onNotice({ text: resendLimitText(error) });
        cooldown.restart(error.retryAfterSeconds ?? RESEND_SECONDS);
      } else if (!(error instanceof ApiError && error.status === 401)) {
        // After a 401 the session is gone and A1 opens with its own message.
        onNotice(errorNotice(error));
      }
    }
  }

  const waiting = cooldown.secondsLeft > 0;
  return (
    <TextButton
      label={waiting ? `Poslat znovu za ${formatCountdown(cooldown.secondsLeft)}` : label}
      onPress={() => void resend()}
      disabled={waiting || !online}
      testID={testID}
    />
  );
}
