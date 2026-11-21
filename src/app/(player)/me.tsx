import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useBook } from '@/booking/useBook';
import { ShareFrame, shareView } from '@/components/card';
import { ProfileView } from '@/components/profile';
import { LegalLinks } from '@/components/legal';
import { AppearancePicker, WalletPicker } from '@/components/settings';
import { Button, Chip, Icon, IconButton, List, ListRow, Screen, Sheet, tap, Txt } from '@/components/ui';
import { VerifySheet } from '@/components/verify';
import { features } from '@/config/features';
import type { Position } from '@/data/types';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, KITS, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

const AREAS = ['Dhanmondi', 'Gulshan', 'Banani', 'Mirpur', 'Uttara', 'Mohammadpur', 'Bashundhara'];
const POSITIONS: { value: Position; label: string }[] = [
  { value: 'GK', label: 'Keeper' },
  { value: 'DEF', label: 'Defender' },
  { value: 'MID', label: 'Midfield' },
  { value: 'FWD', label: 'Forward' },
];

export default function Me() {
  const me = useLineUp((s) => s.players[ME_ID]);
  const games = useLineUp((s) => s.games);
  const session = useLineUp((s) => s.session);
  const signOut = useLineUp((s) => s.signOut);
  const deleteAccount = useLineUp((s) => s.deleteAccount);
  const updateProfile = useLineUp((s) => s.updateProfile);
  const toast = useLineUp((s) => s.showToast);
  const { width } = useWindowDimensions();
  const [settings, setSettings] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const facebook = useBook((s) => s.verified);
  const [connecting, setConnecting] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const frame = useRef<ComponentRef<typeof View>>(null);
  const number = me.number ?? 10;

  /** A photo for the card: square, so it frames the same on every card shape. */
  const pickPhoto = async (from: 'camera' | 'library') => {
    setPhotoSheet(false);
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: 'images', allowsEditing: true, aspect: [1, 1], quality: 0.7 };
    try {
      if (from === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return toast('Allow the camera for LineUp in Settings, or choose a photo instead');
      }
      const r = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (r.canceled || !r.assets[0]) return;
      updateProfile({ photo: r.assets[0].uri });
      tap('success');
      toast('Photo on your card');
    } catch {
      toast('Couldn’t get that photo. Try another');
    }
  };

  const share = async () => {
    setBusy(true);
    try {
      const r = await shareView(frame, `lineup-${me.name.split(' ')[0].toLowerCase()}-card`);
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
            <Button kind="secondary" icon="camera-outline" label={me.photo ? 'Photo' : 'Add photo'} style={{ flex: 1 }} onPress={() => setPhotoSheet(true)} />
          </View>
        }
      />

      <Sheet open={photoSheet} title="Your card photo" onClose={() => setPhotoSheet(false)}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Txt v="dim">A clear face shot works best. Everyone who sees your card sees it.</Txt>
          {Platform.OS !== 'web' ? <Button icon="camera-outline" label="Take a photo" onPress={() => pickPhoto('camera')} /> : null}
          <Button kind={Platform.OS === 'web' ? 'primary' : 'secondary'} icon="image-outline" label="Choose a photo" onPress={() => pickPhoto('library')} />
          {me.photo ? (
            <Button
              kind="ghost"
              label="Remove photo"
              onPress={() => {
                setPhotoSheet(false);
                updateProfile({ photo: undefined });
              }}
            />
          ) : null}
        </View>
      </Sheet>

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

          <View style={{ gap: space.sm }}>
            <Txt v="headline">Position</Txt>
            <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Position">
              {POSITIONS.map((p) => (
                <Chip key={p.value} label={p.label} active={me.position === p.value} onPress={() => updateProfile({ position: p.value })} />
              ))}
            </View>
          </View>

          <View style={{ gap: space.sm }}>
            <Txt v="headline">Your area</Txt>
            <Txt v="label">Where distances are measured from when location is off.</Txt>
            <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Your area">
              {AREAS.map((a) => (
                <Chip key={a} label={a} active={me.area === a} onPress={() => updateProfile({ area: a })} />
              ))}
            </View>
          </View>

          <AppearancePicker />
          <WalletPicker />

          <List>
            <ListRow title="Phone" right={<Txt v="label">{session?.phone}</Txt>} chevron={false} />
            {session?.email ? <ListRow title="Email" right={<Txt v="label">{session.email}</Txt>} chevron={false} /> : null}
            <ListRow
              title="Facebook"
              subtitle={features.facebookFriends ? 'Find friends who play, and invite them' : 'Needed to invite friends'}
              left={<Icon name="facebook" />}
              right={<Txt v="label">{facebook ? 'Connected' : 'Connect'}</Txt>}
              chevron={!facebook || features.facebookFriends}
              onPress={!facebook || features.facebookFriends ? () => setConnecting(true) : undefined}
            />
            <ListRow title="Messages" left={<Icon name="message-text-outline" />} onPress={() => { setSettings(false); router.push('/messages'); }} />
          </List>
          <LegalLinks />

          <Button kind="secondary" icon="logout" label="Sign out" onPress={signOut} />
          {confirmDelete ? (
            <View style={styles.danger}>
              <Txt v="headline">Delete your account?</Txt>
              <Txt v="label">Your card, stats, games and memberships are removed and you’re signed out. Any refund already owed to you still reaches the account you paid from.</Txt>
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
      <VerifySheet open={connecting} onClose={() => setConnecting(false)} />
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  actions: { flexDirection: 'row', gap: space.md, alignSelf: 'stretch' },
  kits: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  kit: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  kitOn: { borderColor: color.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  danger: { gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: color.liveSoft },
}));
