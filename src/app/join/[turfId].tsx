import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { methodIcon } from '@/components/money';
import { Button, Chip, Field, goBack, Icon, IconButton, Pill, taka, tap, Txt } from '@/components/ui';
import { DAY, shortDate } from '@/data/business';
import type { PayMethod } from '@/data/types';
import { useTurfy } from '@/store/useTurfy';
import { color, radius, space } from '@/theme/tokens';

const validPhone = (raw: string) => /^(?:\+?880|0)?1[3-9]\d{8}$/.test(raw.replace(/[\s-]/g, ''));

/**
 * The turf's public sign-up page. Owners share the link; players pick a plan,
 * add their details and pay. On the web build this is a plain page anyone can open.
 */
export default function Join() {
  const { turfId, desk } = useLocalSearchParams<{ turfId: string; desk?: string }>();
  const atDesk = desk === '1';
  const turf = useTurfy((s) => s.turfs[turfId]);
  const allPlans = useTurfy((s) => s.plans);
  const plans = useMemo(() => Object.values(allPlans).filter((p) => p.turfId === turfId), [allPlans, turfId]);
  const session = useTurfy((s) => s.session);
  const register = useTurfy((s) => s.registerMember);
  const toast = useTurfy((s) => s.showToast);
  const insets = useSafeAreaInsets();

  const [planId, setPlanId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<PayMethod>(atDesk ? 'Cash' : 'bKash');
  const [errors, setErrors] = useState<{ plan?: string; name?: string; phone?: string }>({});
  const [state, setState] = useState<'form' | 'paying' | 'done'>('form');
  const [paidAt, setPaidAt] = useState(0);

  if (!turf) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + space.xl }]}>
        <Txt v="title">This sign-up link isn’t valid</Txt>
        <Txt v="dim">Ask the turf for a new link.</Txt>
      </View>
    );
  }

  const plan = plans.find((p) => p.id === (planId ?? plans[0]?.id));
  const methods: PayMethod[] = atDesk ? ['Cash', 'bKash', 'Nagad', 'Card'] : ['bKash', 'Nagad', 'Card'];

  const pay = () => {
    const e: typeof errors = {};
    if (!plan) e.plan = 'Pick a plan.';
    if (!name.trim()) e.name = 'Add the name the turf should know you by.';
    if (!validPhone(phone)) e.phone = 'Enter a Bangladesh mobile number, like 01712 345678.';
    setErrors(e);
    if (Object.keys(e).length || !plan) return;
    setState('paying');
    // Stand-in for the payment gateway (bKash/Nagad checkout, or a card processor).
    setTimeout(() => {
      register({ turfId: turf.id, planId: plan.id, name: name.trim(), phone: phone.trim(), method });
      setPaidAt(Date.now());
      setState('done');
      tap('success');
      if (session?.role === 'owner' && session.turfId === turf.id && !atDesk) toast(`New member: ${name.trim()} paid ${taka(plan.price)} by ${method}`);
    }, 1200);
  };

  if (state === 'done' && plan) {
    return (
      <ScrollView style={{ backgroundColor: color.bg }} contentContainerStyle={[styles.page, { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }]}>
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <View style={styles.tick}>
            <Icon name="check" size={28} tint={color.onAccent} />
          </View>
          <Txt v="title" style={{ textAlign: 'center' }} accessibilityRole="header">
            {atDesk ? 'Member added' : 'You’re a member'}
          </Txt>
          <Txt v="dim" style={{ textAlign: 'center' }}>
            {taka(plan.price)} paid by {method}. A receipt goes to {phone.trim()}.
          </Txt>
        </View>
        {/* The membership pass: show it at the desk */}
        <View style={styles.pass} accessible accessibilityLabel={`Membership pass. ${name}. ${plan.name} at ${turf.name}. Valid until ${shortDate(paidAt + 30 * DAY)}.`}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Txt v="label" tint={color.onBoardDim}>
              {turf.name}
            </Txt>
            <Icon name="soccer-field" tint={color.flood} />
          </View>
          <Txt v="title" tint={color.onBoard}>
            {name.trim()}
          </Txt>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <View>
              <Txt v="caption" tint={color.onBoardDim}>
                Plan
              </Txt>
              <Txt v="headline" tint={color.onBoard}>
                {plan.name}
              </Txt>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Txt v="caption" tint={color.onBoardDim}>
                Valid until
              </Txt>
              <Txt v="headline" tint={color.flood}>
                {shortDate(paidAt + 30 * DAY)}
              </Txt>
            </View>
          </View>
        </View>
        <Button label={atDesk ? 'Back to members' : 'Done'} onPress={atDesk ? goBack : () => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.page, { paddingTop: insets.top + space.sm, paddingBottom: 140 + insets.bottom }]}>
        <View style={styles.top}>
          {router.canGoBack() ? <IconButton icon="arrow-left" label="Back" onPress={goBack} /> : <View />}
          {__DEV__ ? <Pill label="Test mode, no money moves" tone="warn" icon="flask-outline" /> : null}
        </View>

        <View style={{ gap: space.xs }}>
          <Txt v="label">{atDesk ? 'Add a member at the desk' : 'Become a member'}</Txt>
          <Txt v="largeTitle" accessibilityRole="header">
            {turf.name}
          </Txt>
          <Txt v="dim">
            {turf.address}, {turf.area}
          </Txt>
        </View>

        <View style={{ gap: space.md }}>
          <Txt v="headline">Choose a plan</Txt>
          <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
            {plans.map((p) => {
              const on = plan?.id === p.id;
              return (
                <Pressable
                  key={p.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${p.name}, ${taka(p.price)}. ${p.blurb}`}
                  onPress={() => {
                    tap();
                    setPlanId(p.id);
                  }}
                  style={[styles.plan, on && { borderColor: color.accent, backgroundColor: color.accentSoft }]}>
                  <Icon name={on ? 'radiobox-marked' : 'radiobox-blank'} tint={on ? color.accent : color.lineStrong} />
                  <View style={{ flex: 1 }}>
                    <Txt v="headline">{p.name}</Txt>
                    <Txt v="label">{p.blurb}</Txt>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Txt v="headline">{taka(p.price)}</Txt>
                    <Txt v="caption">{p.kind === 'monthly' ? 'a month' : `${p.games} games`}</Txt>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: space.md }}>
          <Txt v="headline">Your details</Txt>
          <Field
            label="Full name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Tanvir Hasan"
            autoComplete="name"
            textContentType="name"
            autoCapitalize="words"
            error={errors.name}
          />
          <Field
            label="Mobile number"
            value={phone}
            onChangeText={setPhone}
            placeholder="01712 345678"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            helper="Your receipt and renewal reminders go here."
            error={errors.phone}
          />
        </View>

        <View style={{ gap: space.md }}>
          <Txt v="headline">Pay with</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {methods.map((m) => (
              <Chip key={m} label={m} icon={methodIcon[m]} active={method === m} onPress={() => setMethod(m)} />
            ))}
          </View>
          <Txt v="caption">
            {method === 'Cash'
              ? 'Take the cash at the desk, then confirm.'
              : method === 'Card'
                ? 'You’ll enter your card on the secure payment page.'
                : `You’ll approve the payment in the ${method} app.`}
          </Txt>
        </View>
      </ScrollView>

      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <View style={styles.barInner}>
          <View style={{ flex: 1 }}>
            <Txt v="caption">Total</Txt>
            <Txt v="title">{plan ? taka(plan.price) : '—'}</Txt>
          </View>
          <Button
            icon={state === 'paying' ? 'timer-sand' : method === 'Cash' ? 'cash-check' : 'lock-outline'}
            label={state === 'paying' ? 'Confirming…' : method === 'Cash' ? 'Confirm cash' : `Pay ${plan ? taka(plan.price) : ''}`}
            disabled={state === 'paying'}
            onPress={pay}
            style={{ flex: 1.4 }}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.lg, gap: space.xl, width: '100%', maxWidth: 520, alignSelf: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -space.sm, minHeight: 44 },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.md },
  barInner: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: space.lg, width: '100%', maxWidth: 520, alignSelf: 'center' },
  tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  pass: { backgroundColor: color.board, borderRadius: radius.card + 4, padding: space.xl, gap: space.lg },
});
