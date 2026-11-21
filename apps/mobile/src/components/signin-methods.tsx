import { useState } from 'react';
import { View } from 'react-native';

import { linkEmail } from '@/auth';
import { problem } from '@/backend/client';
import { useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';

import { Button, Field, Icon, List, ListRow, Pill, tap, Txt } from './ui';

const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());

/**
 * The ways into this account: the phone number and the email. One person
 * stays one account (and one card, wallet and history) however they sign in,
 * so an email can be added to a phone account here. Opens in place, because
 * it sits inside screens and sheets alike.
 */
export function SignInMethods() {
  const session = useLineUp((s) => s.session);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Live, the address is added once its confirmation link is opened.
  const [pending, setPending] = useState<string | null>(null);

  const add = () => {
    if (!validEmail(email)) return setError('Enter a valid email address, like you@example.com.');
    if (password.length < 8) return setError('Use at least 8 characters for your password.');
    setError(null);
    setBusy(true);
    linkEmail(email, password)
      .then((r) => {
        setBusy(false);
        setOpen(false);
        setPassword('');
        tap('success');
        if (r === 'confirm') {
          setPending(email.trim().toLowerCase());
          useLineUp.getState().showToast('Open the link we emailed you to finish adding it');
        } else useLineUp.getState().showToast('Email added. You can sign in with it now');
      })
      .catch((e) => {
        setBusy(false);
        setError(problem(e));
      });
  };

  const phone = session?.phone;
  const address = session?.email;

  return (
    <View style={{ gap: space.md }}>
      <List>
        <ListRow
          title="Phone"
          left={<Icon name="cellphone" />}
          right={phone ? <Txt v="label">{phone}</Txt> : <Pill label="Not added" tone="neutral" />}
          chevron={false}
        />
        <ListRow
          title="Email"
          left={<Icon name="email-outline" />}
          subtitle={address ? undefined : pending ? `Waiting for you to confirm ${pending}` : 'Add one to sign in with email and a password'}
          right={address ? <Txt v="label" numberOfLines={1}>{address}</Txt> : pending ? <Pill label="Check your inbox" tone="warn" /> : undefined}
          onPress={address ? undefined : () => setOpen((o) => !o)}
          chevron={false}
          label={address ? `Email, ${address}` : 'Add an email to sign in with'}
        />
      </List>
      {open ? (
        <View style={{ gap: space.md }}>
          <Field
            label="Email"
            value={email}
            onChangeText={(t) => {
              setEmail(t);
              setError(null);
            }}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            inputMode="email"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={(t) => {
              setPassword(t);
              setError(null);
            }}
            placeholder="At least 8 characters"
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            helper="Same account, just another way in."
          />
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button kind="secondary" label="Cancel" style={{ flex: 1 }} onPress={() => setOpen(false)} />
            <Button kind="secondary" icon={busy ? undefined : 'email-plus-outline'} label={busy ? 'Adding…' : 'Add email'} disabled={busy} style={{ flex: 1 }} onPress={add} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
