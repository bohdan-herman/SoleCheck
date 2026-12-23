import { GuestGate } from '../../src/features/auth/GuestGate';
import { MyListings } from '../../src/features/sell/MyListings';

/** U4 Moje inzeráty; also where a notification leads somebody who has signed out meanwhile. */
export default function MyListingsRoute() {
  return (
    <GuestGate title="Moje inzeráty" reason="sell" testID="my-listings-guest">
      <MyListings />
    </GuestGate>
  );
}
