import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PlayerCard } from '@/components/card';
import { Floodlight } from '@/components/glow';
import { Button, Chip, Field, Icon, ListRow, List, Screen, tap, Txt, type IconName } from '@/components/ui';
import type { Position, Role } from '@/data/types';
import { ME_ID, useTurfy } from '@/store/useTurfy';
import { color, KITS, radius, space } from '@/theme/tokens';

const AREAS = ['Dhanmondi', 'Gulshan', 'Banani', 'Mirpur', 'Uttara', 'Mohammadpur', 'Bashundhara'];
const POSITIONS: { value: Position; label: string }[] = [
  { value: 'GK', label: 'Keeper' },
  { value: 'DEF', label: 'Defender' },
  { value: 'MID', label: 'Midfielder' },
  { value: 'FWD', label: 'Forward' },
];
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

function RoleCard({ icon, title, body, selected, onPress }: { icon: IconName; title: string; body: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${title}. ${body}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.role, selected && { borderColor: color.accent, backgroundColor: color.accentSoft }]}>
      <View style={[styles.roleIcon, selected && { backgroundColor: color.accent }]}>
        <Icon name={icon} size={22} tint={selected ? color.onAccent : color.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt v="headline">{title}</Txt>
        <Txt v="label">{body}</Txt>
      </View>
      <Icon name={selected ? 'radiobox-marked' : 'radiobox-blank'} tint={selected ? color.accent : color.lineStrong} />
    </Pressable>
  );
}

/** Two steps, both skippable in spirit: who you are, then a few details to personalise Turfy. */
export default function Onboarding() {
  const finish = useTurfy((s) => s.finishOnboarding);
  const signOut = useTurfy((s) => s.signOut);
  const turfs = useTurfy((s) => s.turfs);
  const [step, setStep] = useState(0);
  const [role, setRole] = useState<Role>('player');
  const [name, setName] = useState('');
  const [area, setArea] = useState('Dhanmondi');
  const [position, setPosition] = useState<Position>('MID');
  const [days, setDays] = useState<string[]>(['Thu', 'Fri']);
  const [turfId, setTurfId] = useState<string | null>(null);
  const [kit, setKit] = useState<string>(KITS[0].hex);
  const base = useTurfy((s) => s.players[ME_ID]);
  const games = useTurfy((s) => s.games);
  const [error, setError] = useState<string | null>(null);

  const done = () => {
    if (!name.trim()) {
      setError('Add your name so teammates know who you are.');
      return;
    }
    if (role === 'owner') {
      if (!turfId) {
        setError('Pick the turf you run.');
        return;
      }
      finish({ role, name: name.trim(), turfId });
    } else {
      finish({ role, name: name.trim(), profile: { area, position, availability: days, kit, number: base.number ?? 10 } });
    }
    tap('success');
  };

  const steps = (
    <View style={styles.dots} accessibilityLabel={`Step ${step + 1} of 2`}>
      {[0, 1].map((i) => (
        <View key={i} style={[styles.dot, i <= step && { backgroundColor: color.accent, width: 24 }]} />
      ))}
    </View>
  );

  if (step === 0) {
    return (
      <Screen
        back={false}
        footer={<Button label="Continue" style={{ flex: 1 }} onPress={() => setStep(1)} />}>
        {steps}
        <View style={{ gap: space.sm }}>
          <Txt v="largeTitle" accessibilityRole="header">
            How will you use Turfy?
          </Txt>
          <Txt v="dim">To switch later, sign out and pick the other.</Txt>
        </View>
        <View style={{ gap: space.md }} accessibilityRole="radiogroup">
          <RoleCard
            icon="soccer"
            title="I play"
            body="Book turfs, join games, find teammates and track your stats"
            selected={role === 'player'}
            onPress={() => setRole('player')}
          />
          <RoleCard
            icon="store-outline"
            title="I run a turf"
            body="Manage bookings, members and payments, and referee games"
            selected={role === 'owner'}
            onPress={() => setRole('owner')}
          />
        </View>
        <Button kind="ghost" label="Use a different number" onPress={signOut} />
      </Screen>
    );
  }

  return (
    <Screen
      footer={<Button label={role === 'owner' ? 'Open my dashboard' : 'Start playing'} style={{ flex: 1 }} onPress={done} />}>
      <View style={{ marginHorizontal: -space.sm, marginBottom: -space.md }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => setStep(0)} style={styles.back} hitSlop={8}>
          <Icon name="arrow-left" />
        </Pressable>
      </View>
      {steps}
      <View style={{ gap: space.sm }}>
        <Txt v="largeTitle" accessibilityRole="header">
          {role === 'owner' ? 'Set up your turf' : 'Make it yours'}
        </Txt>
        <Txt v="dim">
          {role === 'owner'
            ? 'Members, payments and tonight’s schedule will be ready on your dashboard.'
            : 'We use this to suggest games, players and turfs that suit you.'}
        </Txt>
      </View>

      <Field
        label="Your name"
        value={name}
        onChangeText={(t) => {
          setName(t);
          setError(null);
        }}
        placeholder={role === 'owner' ? 'e.g. Kamal Hossain' : 'e.g. Rafi Ahmed'}
        autoComplete="name"
        textContentType="name"
        autoCapitalize="words"
        error={error && !name.trim() ? error : undefined}
      />

      {role === 'player' ? (
        <>
          <View style={styles.preview}>
            <Floodlight tint={kit} strength={0.5} cx={0.3} cy={0.5} rx={0.6} ry={0.5} />
            <PlayerCard player={{ ...base, name: name.trim() || 'Your name', position, area, kit }} games={games} width={150} compact />
            <View style={{ flex: 1, gap: space.sm }}>
              <Txt v="headline">Your kit colour</Txt>
              <Txt v="label">Lights your card, home screen and wallet. Change it any time.</Txt>
              <View style={styles.kits} accessibilityRole="radiogroup">
                {KITS.map((k) => (
                  <Pressable
                    key={k.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: kit === k.hex }}
                    accessibilityLabel={k.name}
                    onPress={() => {
                      tap();
                      setKit(k.hex);
                    }}
                    hitSlop={4}
                    style={[styles.kit, { backgroundColor: k.hex }, kit === k.hex && { borderColor: color.ink }]}
                  />
                ))}
              </View>
            </View>
          </View>
          <View style={{ gap: space.sm }}>
            <Txt v="label" tint={color.ink}>
              Where do you usually play?
            </Txt>
            <View style={styles.wrapRow}>
              {AREAS.map((a) => (
                <Chip key={a} label={a} active={area === a} onPress={() => setArea(a)} />
              ))}
            </View>
          </View>
          <View style={{ gap: space.sm }}>
            <Txt v="label" tint={color.ink}>
              Position
            </Txt>
            <View style={styles.wrapRow}>
              {POSITIONS.map((p) => (
                <Chip key={p.value} label={p.label} active={position === p.value} onPress={() => setPosition(p.value)} />
              ))}
            </View>
          </View>
          <View style={{ gap: space.sm }}>
            <Txt v="label" tint={color.ink}>
              Nights you’re usually free
            </Txt>
            <View style={styles.wrapRow}>
              {DAYS.map((d) => (
                <Chip
                  key={d}
                  label={d}
                  active={days.includes(d)}
                  onPress={() => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))}
                />
              ))}
            </View>
          </View>
        </>
      ) : (
        <View style={{ gap: space.sm }}>
          <Txt v="label" tint={color.ink}>
            Which turf do you run?
          </Txt>
          <List>
            {Object.values(turfs).map((t) => (
              <ListRow
                key={t.id}
                title={t.name}
                subtitle={t.area}
                chevron={false}
                label={`${t.name}, ${t.area}${turfId === t.id ? ', selected' : ''}`}
                onPress={() => {
                  setTurfId(t.id);
                  setError(null);
                }}
                right={<Icon name={turfId === t.id ? 'radiobox-marked' : 'radiobox-blank'} tint={turfId === t.id ? color.accent : color.lineStrong} />}
              />
            ))}
          </List>
          {error && name.trim() ? (
            <Txt v="caption" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.lineStrong },
  role: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  roleIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  preview: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingVertical: space.md, marginHorizontal: -space.lg, paddingHorizontal: space.lg },
  kits: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  kit: { width: 36, height: 36, borderRadius: 18, borderWidth: 2.5, borderColor: 'transparent' },
});
