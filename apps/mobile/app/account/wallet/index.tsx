import { GuestGate } from '../../../src/features/auth/GuestGate';
import { WalletScreen } from '../../../src/features/wallet/WalletScreen';

/** U7 Peněženka; a notification leads here also somebody who has signed out meanwhile. */
export default function WalletRoute() {
  return (
    <GuestGate title="Peněženka" reason="sell" testID="wallet-guest">
      <WalletScreen />
    </GuestGate>
  );
}
