import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ShareFrame, shareView } from '@/components/card';
import { ProfileView } from '@/components/profile';
import { LegalLinks } from '@/components/legal';
import { AppearancePicker } from '@/components/settings';
import { Button, Icon, IconButton, List, ListRow, Screen, Sheet, tap, Txt } from '@/components/ui';
import { ME_ID, useTurfy } from '@/store/useTurfy';
import { color, KITS, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

export default function Me() {
  const me = useTurfy((s) => s.players[ME_ID]);
  const games = useTurfy((s) => s.games);
  const session = useTurfy((s) => s.session);
  const signOut = useTurfy((s) => s.signOut);
  const deleteAccount = useTurfy((s) => s.deleteAccount);
  const updateProfile = useTurfy((s) => s.updateProfile);
  const toast = useTurfy((s) => s.showToast);
  const { width } = useWindowDimensions();
  const [settings, setSettings] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const frame = useRef<ComponentRef<typeof View>>(null);
  const number = me.number ?? 10;

  const share = async () => {
    setBusy(true);
    try {
      const r = await shareView(frame, `turfy-${me.name.split(' ')[0].toLowerCase()}-card`);
      if (r === 'saved') toast('Card saved. Post it anywhere');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Couldn’t share the card');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen right={<IconButton icon="cog-outline" label="Settings" onPress={() => setSettings(true)} />}>
      <ProfileView
        player={me}
        actions={
          <View style={styles.actions}>
            <Button icon="share-variant" label="Share card" style={{ flex: 1.3 }} onPress={() => setSharing(true)} />
            <Button kind="secondary" icon="palette-outline" label="Edit look" style={{ flex: 1 }} onPress={() => setSettings(true)} />
          </View>
        }
      />

      <Sheet open={sharing} title="Share your card" onClose={() => setSharing(false)}>
        <View style={{ padding: space.lg, gap: space.lg, alignItems: 'center' }}>
          <ShareFrame ref={frame} player={me} games={games} width={Math.min(width - space.lg * 2, 340)} />
          <Txt v="label" style={{ textAlign: 'center' }}>
            Post it to Instagram, Facebook, WhatsApp or anywhere else. It updates every time you play.
          </Txt>
          <Button icon="share-variant" label={busy ? 'Getting it ready…' : 'Share'} disabled={busy} style={{ alignSelf: 'stretch' }} onPress={share} />
        </View>
      </Sheet>

      <Sheet open={settings} title="Settings" onClose={() => setSettings(false)}>
        <View style={{ padding: space.lg, gap: space.xl }}>
          <View style={{ gap: space.sm }}>
            <Txt v="headline">Kit colour</Txt>
            <Txt v="label">Lights your card, home screen and wallet.</Txt>
            <View style={styles.kits} accessibilityRole="radiogroup">
              {KITS.map((k) => {
                const on = (me.kit ?? KITS[0].hex) === k.hex;
                return (
                  <Pressable
                    key={k.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={k.name}
                    onPress={() => {
                      tap();
                      updateProfile({ kit: k.hex });
                    }}
                    style={[styles.kit, { backgroundColor: k.hex }, on && styles.kitOn]}>
                    {on ? <Icon name="check" size={20} tint={color.onAccent} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt v="headline">Shirt number</Txt>
              <Txt v="label">On your card and your pass.</Txt>
            </View>
            <IconButton icon="minus" label="Lower number" filled onPress={() => updateProfile({ number: Math.max(1, number - 1) })} />
            <Txt v="numeral" style={{ minWidth: 40, textAlign: 'center' }} accessibilityLiveRegion="polite">
              {number}
            </Txt>
            <IconButton icon="plus" label="Higher number" filled onPress={() => updateProfile({ number: Math.min(99, number + 1) })} />
          </View>

          <AppearancePicker />

          <List>
            <ListRow title="Phone" right={<Txt v="label">{session?.phone}</Txt>} chevron={false} />
            <ListRow title="Plays as" right={<Txt v="label">{me.position}, {me.area}</Txt>} chevron={false} />
            <ListRow title="Messages" left={<Icon name="message-text-outline" />} onPress={() => { setSettings(false); router.push('/messages'); }} />
          </List>
          <LegalLinks />

          <Button kind="secondary" icon="logout" label="Sign out" onPress={signOut} />
          {confirmDelete ? (
            <View style={styles.danger}>
              <Txt v="headline">Delete your account?</Txt>
              <Txt v="label">Your card, stats, wallet history and memberships on this phone are removed and you’re signed out. Money left in your wallet is refunded to the bKash or Nagad number you topped up from.</Txt>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button kind="secondary" label="Keep it" style={{ flex: 1 }} onPress={() => setConfirmDelete(false)} />
                <Button kind="danger" label="Delete" style={{ flex: 1 }} onPress={deleteAccount} />
              </View>
            </View>
          ) : (
            <Button kind="ghost" label="Delete account" onPress={() => setConfirmDelete(true)} />
          )}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  actions: { flexDirection: 'row', gap: space.md, alignSelf: 'stretch' },
  kits: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  kit: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  kitOn: { borderColor: color.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  danger: { gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: color.liveSoft },
}));
