import type { AdminUser } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { UsersFilter } from '../../api/admin';
import { Badge } from '../../ui/Badge';
import { FilterChip } from '../../ui/Chip';
import { EmptyState } from '../../ui/EmptyState';
import { Feed } from '../../ui/Feed';
import { SearchXIcon } from '../../ui/icons';
import { PressableCard } from '../../ui/PressableCard';
import { SearchField } from '../../ui/SearchField';
import { Text } from '../../ui/Text';
import { TitledScreen } from '../../ui/TitledScreen';
import { useDebounced } from '../../ui/useDebounced';
import { isAsking, useUsers } from './useUsers';

const DEBOUNCE_MS = 300;

function UserRow({ user, onPress }: { user: AdminUser; onPress: () => void }) {
  const { id, name, email, role, deletedAt } = user;
  const badges = [...(role === 'admin' ? ['Admin'] : []), ...(deletedAt === null ? [] : ['Smazaný'])];
  return (
    <PressableCard testID={`user-${id}`} label={[name, email, ...badges].join(', ')} onPress={onPress}>
      <View style={{ flex: 1, gap: spacing[1] }}>
        <Text variant="bodyStrong">{name}</Text>
        <Text variant="footnote" tone="secondary">
          {email}
        </Text>
      </View>
      {badges.map((label) => (
        <Badge key={label} label={label} />
      ))}
    </PressableCard>
  );
}

function Users({ filter }: { filter: UsersFilter }) {
  const router = useRouter();
  const { query, users } = useUsers(filter);
  return (
    <Feed
      query={query}
      items={users}
      empty={<EmptyState testID="users-empty" icon={SearchXIcon} title="Nic jsme nenašli" />}
      renderItem={(user) => (
        <UserRow
          user={user}
          onPress={() => {
            router.push({ pathname: '/admin/users/[userId]', params: { userId: user.id } });
          }}
        />
      )}
    />
  );
}

/** AD5 Uživatelé (design.md § 6.7). */
export function UsersScreen() {
  const [search, setSearch] = useState('');
  const [onlyAdmins, setOnlyAdmins] = useState(false);
  const filter = { q: useDebounced(search.trim(), DEBOUNCE_MS), onlyAdmins };
  return (
    <TitledScreen title="Uživatelé" testID="admin-users-screen">
      <View
        style={{
          alignItems: 'flex-start',
          gap: spacing[3],
          paddingHorizontal: layout.gutter,
          paddingTop: spacing[3],
        }}
      >
        <View style={{ alignSelf: 'stretch' }}>
          <SearchField
            testID="user-search"
            value={search}
            onChangeText={setSearch}
            onClear={() => {
              setSearch('');
            }}
            placeholder="Hledat e-mail nebo jméno"
          />
        </View>
        <FilterChip
          testID="only-admins"
          label="Jen administrátoři"
          selected={onlyAdmins}
          onPress={() => {
            setOnlyAdmins(!onlyAdmins);
          }}
        />
      </View>
      {isAsking(filter) ? <Users key={JSON.stringify(filter)} filter={filter} /> : null}
    </TitledScreen>
  );
}
