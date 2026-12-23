import { Recipient, type Me } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { formatCzk, normalizePhone } from '@solecheck/domain';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { fetchPublicConfig } from '../../api/checkout';
import { updateProfile } from '../../auth/api';
import { useSession } from '../../auth/session';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { useCartItems } from '../../state/cart';
import { useCheckout } from '../../state/checkout';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { CheckboxRow } from '../../ui/ChoiceRow';
import { ErrorState } from '../../ui/EmptyState';
import { MapPinIcon } from '../../ui/icons';
import { Input } from '../../ui/Input';
import { PhoneInput, phoneForField } from '../../ui/PhoneInput';
import { RadioCard } from '../../ui/RadioCard';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useToast } from '../../ui/Toast';
import { AUTH_TEXTS, validateForm, type FieldErrors } from '../auth/messages';
import { CARRIERS } from './carriers';
import { CheckoutFrame } from './CheckoutFrame';

const CARD_HEIGHT = 68;
/** Fees and carriers change with a release of the server, not during a purchase. */
const CONFIG_STALE_MS = 60 * 60_000;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: spacing[3] }}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Carriers() {
  const method = useCheckout((state) => state.method);
  const { data, error, refetch } = useQuery({
    queryKey: ['public-config'],
    queryFn: fetchPublicConfig,
    staleTime: CONFIG_STALE_MS,
  });
  if (error && !data)
    return <ErrorState error={error} onRetry={() => void refetch()} testID="carriers-error" />;
  if (!data) {
    return (
      <Skeleton testID="carriers-loading">
        <View style={{ gap: spacing[2] }}>
          <SkeletonBlock height={CARD_HEIGHT} rounded="lg" />
          <SkeletonBlock height={CARD_HEIGHT} rounded="lg" />
          <SkeletonBlock height={CARD_HEIGHT} rounded="lg" />
        </View>
      </Skeleton>
    );
  }
  return (
    <View accessibilityRole="radiogroup" style={{ gap: spacing[2] }}>
      {data.shippingMethods.map((carrier) => (
        <RadioCard
          key={carrier}
          testID={`carrier-${carrier}`}
          label={CARRIERS[carrier].name}
          detail={CARRIERS[carrier].points}
          meta={`${formatCzk(data.shippingFeeCzk)} za prodejce`}
          selected={method === carrier}
          onPress={() => {
            useCheckout.getState().setMethod(carrier);
          }}
        />
      ))}
    </View>
  );
}

function Point() {
  const router = useRouter();
  const point = useCheckout((state) => state.point);
  const sellers = new Set(useCartItems()?.map(({ seller }) => seller.id)).size;
  const choose = () => {
    router.push('/checkout/pickup-point');
  };
  return (
    <Section title="Výdejní místo">
      {point === null ? (
        <Button
          testID="choose-point"
          variant="secondary"
          icon={MapPinIcon}
          label="Vybrat výdejní místo"
          onPress={choose}
        />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
          <View style={{ flex: 1 }}>
            <Text testID="point-label">{point.pointLabel}</Text>
          </View>
          <TextButton
            testID="change-point"
            label="Změnit"
            spokenLabel="Změnit výdejní místo"
            onPress={choose}
          />
        </View>
      )}
      {sellers > 1 ? (
        <Text variant="footnote" tone="secondary">
          Všichni prodejci pošlou zásilku na toto místo.
        </Text>
      ) : null}
    </Section>
  );
}

function DeliveryForm({ user }: { user: Me }) {
  const router = useRouter();
  const session = useSession();
  const toast = useToast();
  const online = useOnline();
  const { method, point, set } = useCheckout();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(phoneForField(user.phone));
  const [email, setEmail] = useState(user.email);
  const [isSaved, setSaved] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [needsPoint, setNeedsPoint] = useState(false);
  const normalized = normalizePhone(phone);
  const isNewPhone = normalized !== null && normalized !== user.phone;

  /** Nice to have: the purchase does not wait for it, and does not fail with it. */
  const savePhone = (value: string) => {
    session
      .withToken((token) => updateProfile(token, { phone: value }))
      .then((updated) => {
        session.setUser(updated);
      })
      .catch(() => {
        toast('Telefon se nepodařilo uložit do profilu.');
      });
  };
  const proceed = () => {
    const form = validateForm(
      Recipient,
      { name, phone: normalized ?? '', email },
      { phone: AUTH_TEXTS.phoneInvalid },
    );
    setErrors(form.ok ? {} : form.errors);
    if (!form.ok) return;
    set({ recipient: form.data });
    if (isSaved && isNewPhone) savePhone(form.data.phone);
    router.push('/checkout/payment');
  };
  const hint = !online ? OFFLINE_HINT : point === null ? 'Vyberte výdejní místo' : null;
  return (
    <CheckoutFrame
      testID="delivery-screen"
      title="Doručení"
      step={1}
      onBack={() => {
        router.back();
      }}
      footer={
        <BottomBar
          primary={
            <Button
              testID="delivery-continue"
              label="Pokračovat k platbě"
              disabled={hint !== null}
              onPressDisabled={() => {
                setNeedsPoint(true);
              }}
              onPress={proceed}
            />
          }
        >
          {hint === null ? null : (
            <Text
              testID="delivery-hint"
              variant="footnote"
              tone={needsPoint && online ? 'danger' : 'secondary'}
              align="center"
            >
              {hint}
            </Text>
          )}
        </BottomBar>
      }
    >
      <Section title="Způsob doručení">
        <Carriers />
      </Section>
      {method === null ? null : <Point />}
      <Section title="Kontakt pro dopravce">
        <Input
          testID="recipient-name"
          label="Jméno a příjmení"
          value={name}
          onChangeText={setName}
          error={errors.name}
          autoComplete="name"
          textContentType="name"
          autoCapitalize="words"
        />
        <PhoneInput testID="recipient-phone" value={phone} onChangeText={setPhone} error={errors.phone} />
        <Input
          testID="recipient-email"
          label="E-mail"
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          autoCapitalize="none"
        />
        {isNewPhone ? (
          <CheckboxRow
            testID="save-phone"
            label="Uložit telefon do profilu"
            selected={isSaved}
            onPress={() => {
              setSaved((current) => !current);
            }}
          />
        ) : null}
      </Section>
    </CheckoutFrame>
  );
}

/** K2 Doručení (design.md § 6.5): one carrier, one pick-up point and one contact for the whole purchase. */
export function DeliveryScreen() {
  const router = useRouter();
  const session = useSession();
  const { user } = session;
  // Keyed by the account: the form starts from the loaded profile.
  if (user) return <DeliveryForm key={user.id} user={user} />;
  return (
    <CheckoutFrame
      testID="delivery-loading"
      title="Doručení"
      step={1}
      onBack={() => {
        router.back();
      }}
    >
      <Skeleton>
        <SkeletonBlock height={CARD_HEIGHT} rounded="lg" />
      </Skeleton>
      <TextButton label="Zkusit znovu" onPress={() => void session.refresh()} />
    </CheckoutFrame>
  );
}
