import { useRouter } from 'expo-router';
import { VerifyEmailForm } from '../../src/features/auth/VerifyEmailForm';
import { FormScreen } from '../../src/ui/FormScreen';

/** A3 Ověření e-mailu, right after registration. */
export default function VerifyRoute() {
  const router = useRouter();
  return (
    <FormScreen
      onClose={() => {
        router.dismissAll();
      }}
    >
      <VerifyEmailForm mode="screen" />
    </FormScreen>
  );
}
