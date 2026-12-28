import type { AdminUser, UserRole } from '@solecheck/contracts';
import { formatDate, formatPhone } from '@solecheck/domain';
import * as Haptics from 'expo-haptics';
import { Alert } from 'react-native';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Badge } from '../../ui/Badge';
import { DetailFrame } from '../../ui/DetailFrame';
import { Fact } from '../../ui/Fact';
import { Section } from '../../ui/Section';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { useRoleChange, useUser } from './useUsers';

const ROLES: readonly { value: UserRole; label: string }[] = [
  { value: 'customer', label: 'Zákazník' },
  { value: 'admin', label: 'Administrátor' },
];

const QUESTIONS = {
  admin: {
    title: 'Udělit roli administrátora?',
    text: (name: string) => `${name} získá přístup k administraci.`,
    confirm: { text: 'Udělit' },
  },
  customer: {
    title: 'Odebrat roli administrátora?',
    text: (name: string) => `${name} ztratí přístup k administraci.`,
    confirm: { text: 'Odebrat', style: 'destructive' },
  },
} as const;

function Profile({ user }: { user: AdminUser }) {
  const { name, email, phone, createdAt, deletedAt, listingsCount = 0, ordersCount = 0 } = user;
  return (
    <Section title={name}>
      {deletedAt === null ? null : <Badge label="Smazaný" testID="user-deleted" />}
      <Fact label="E-mail" value={email} />
      {phone === null ? null : <Fact label="Telefon" value={formatPhone(phone)} />}
      <Text variant="footnote" tone="secondary">
        {`registrace ${formatDate(new Date(createdAt))}`}
      </Text>
      <Text variant="footnote" tone="secondary">
        {`inzerátů ${listingsCount} · objednávek ${ordersCount}`}
      </Text>
    </Section>
  );
}

function Role({ user: { id, name, role } }: { user: AdminUser }) {
  const online = useOnline();
  const toast = useToast();
  const { user: me } = useSession();
  const { busy, setRole } = useRoleChange(id);
  const isOwn = me?.id === id;
  const send = async (next: UserRole) => {
    const result = await setRole(next);
    if (result?.outcome === 'done') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (result) toast(result.text);
  };
  const hint = isOwn ? 'Vlastní roli nemůžete změnit' : online ? null : OFFLINE_HINT;
  return (
    <Section title="Role">
      <SegmentedControl
        testID="user-role"
        label="Role"
        options={ROLES}
        value={role}
        disabled={isOwn || busy || !online}
        onChange={(next) => {
          const { title, text, confirm } = QUESTIONS[next];
          Alert.alert(title, text(name), [
            { text: 'Zrušit', style: 'cancel' },
            { ...confirm, onPress: () => void send(next) },
          ]);
        }}
      />
      {hint === null ? null : (
        <Text variant="footnote" tone="secondary">
          {hint}
        </Text>
      )}
    </Section>
  );
}

/** AD6 Uživatel a role (design.md § 6.7). */
export function UserScreen({ userId }: { userId: string }) {
  return (
    <DetailFrame
      title="Uživatel"
      testID="admin-user"
      name="user"
      query={useUser(userId)}
      actions={() => null}
    >
      {(user) => (
        <>
          <Profile user={user} />
          {user.deletedAt === null ? <Role user={user} /> : null}
        </>
      )}
    </DetailFrame>
  );
}
