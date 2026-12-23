import type { MyListingSummary } from '@solecheck/contracts';
import { draftHint, nextStep } from './draft';
import { ListingRow } from './ListingRow';
import { useListingActions, useOpenWizard } from './useListingActions';

/** A draft and what it lacks. */
export function DraftRow({ draft }: { draft: MyListingSummary }) {
  const openWizard = useOpenWizard();
  const { confirmRemoval } = useListingActions(openWizard);
  return (
    <ListingRow
      listing={draft}
      detail={draftHint(draft, draft.photosCount)}
      onPress={() => {
        openWizard(nextStep(draft, draft.photosCount), draft.id);
      }}
      onMenu={() => {
        confirmRemoval(draft);
      }}
    />
  );
}
