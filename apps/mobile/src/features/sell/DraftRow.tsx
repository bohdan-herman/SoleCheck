import type { MyListingSummary } from '@solecheck/contracts';
import { useListing } from '../listing-detail/useListing';
import { draftHint, nextStep } from './draft';
import { ListingRow } from './ListingRow';
import { useListingActions, useOpenWizard } from './useListingActions';

/** A draft and what it lacks. The list does not count photos, so the row asks for its own detail. */
export function DraftRow({ draft }: { draft: MyListingSummary }) {
  const openWizard = useOpenWizard();
  const { confirmRemoval } = useListingActions(openWizard);
  const photoCount = useListing(draft.id).query.data?.photos.length;
  return (
    <ListingRow
      listing={draft}
      detail={photoCount === undefined ? 'Koncept' : draftHint(draft, photoCount)}
      onPress={() => {
        openWizard(photoCount === undefined ? 'details' : nextStep(draft, photoCount), draft.id);
      }}
      onMenu={() => {
        confirmRemoval(draft);
      }}
    />
  );
}
