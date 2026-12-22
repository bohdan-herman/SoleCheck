import { layout, spacing } from '@solecheck/design/tokens';
import { formatDay } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { errorNotice } from '../../api/error-notice';
import { useCatalogStore } from '../../state/catalog';
import { useSavedFilters, type SavedFilter } from '../../state/saved-filters';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { BookmarkIcon, TrashIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { filterName } from './filter';

type RowProps = { saved: SavedFilter; onApply: () => void; onDelete: () => void };

function SavedFilterRow({ saved, onApply, onDelete }: RowProps) {
  const colors = useColors();
  const name = filterName(saved.filter);
  const savedOn = `Uloženo ${formatDay(new Date(saved.savedAt), new Date())}`;
  const row = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[2],
        minHeight: layout.buttonHeight.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <Pressable
        testID={`saved-${saved.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${savedOn}`}
        onPress={onApply}
        style={{ flex: 1, paddingVertical: spacing[3] }}
      >
        <Text variant="bodyStrong">{name}</Text>
        <Text variant="footnote" tone="secondary">
          {savedOn}
        </Text>
      </Pressable>
      <IconButton
        testID={`delete-${saved.id}`}
        icon={TrashIcon}
        label={`Smazat filtr ${name}`}
        color={colors.text.secondary}
        onPress={onDelete}
      />
    </View>
  );
  if (Platform.OS !== 'ios') return row;
  // The swipe only repeats the button, which every reader and keyboard can reach.
  return (
    <ReanimatedSwipeable
      overshootRight={false}
      renderRightActions={() => (
        <Pressable
          onPress={onDelete}
          accessible={false}
          style={{
            justifyContent: 'center',
            paddingHorizontal: spacing[5],
            backgroundColor: colors.action.danger,
          }}
        >
          <Text variant="buttonSmall" color={colors.action.onDanger}>
            Smazat
          </Text>
        </Pressable>
      )}
    >
      {row}
    </ReanimatedSwipeable>
  );
}

/** C4 Uložené filtry: apply one (it replaces the filter and drops the search) or delete it. */
export function SavedFiltersSheet() {
  const router = useRouter();
  const toast = useToast();
  const { filters, load, remove } = useSavedFilters();
  const applySavedFilter = useCatalogStore((state) => state.applySavedFilter);
  const [error, setError] = useState<unknown>(null);

  const reload = () => {
    setError(null);
    load().catch(setError);
  };
  useEffect(() => {
    load().catch(setError);
  }, [load]);

  const confirmDelete = (id: string) => {
    Alert.alert('Smazat uložený filtr?', 'Tuto akci nelze vrátit.', [
      { text: 'Zrušit', style: 'cancel' },
      {
        text: 'Smazat',
        style: 'destructive',
        onPress: () => {
          remove(id).catch((failure: unknown) => {
            toast(errorNotice(failure).text);
          });
        },
      },
    ]);
  };

  return (
    <ScrollView
      testID="saved-filters"
      contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[2] }}
    >
      <Text variant="title2" accessibilityRole="header">
        Uložené filtry
      </Text>
      {error !== null ? <ErrorState error={error} onRetry={reload} /> : null}
      {filters?.length === 0 ? (
        <EmptyState
          icon={BookmarkIcon}
          title="Žádné uložené filtry"
          text="Nastavte filtr a uložte si ho tlačítkem Uložit."
        />
      ) : null}
      {filters?.map((saved) => (
        <SavedFilterRow
          key={saved.id}
          saved={saved}
          onApply={() => {
            applySavedFilter(saved.filter);
            // Also closes C2 when the limit alert led here from it.
            router.dismissAll();
          }}
          onDelete={() => {
            confirmDelete(saved.id);
          }}
        />
      ))}
    </ScrollView>
  );
}
