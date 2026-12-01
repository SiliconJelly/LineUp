import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Metric, MoneyCard } from '@/components/earnings';
import { Empty, firstName, greeting, hourLabel, Icon, List, ListRow, Pill, Screen, Section, taka, tap, Txt } from '@/components/ui';
import { nightKey, score, shiftNight, sideName } from '@/data/game';
import { dayLabel } from '@/data/statements';
import type { Booking, Game, Match } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { useReferee } from '@/hooks/useReferee';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

type Tone = 'neutral' | 'accent' | 'go' | 'live' | 'warn';

/** Where a game is, in the referee's words. */
function stage(g?: Game): { label: string; tone: Tone } {
  if (!g) return { label: 'Not started', tone: 'neutral' };
  if (g.status !== 'finished') return { label: 'Live', tone: 'live' };
  if (g.result === 'pending') return { label: 'Submit the result', tone: 'warn' };
  if (g.result === 'submitted') return { label: 'Waiting for captains', tone: 'warn' };
  return { label: 'Confirmed', tone: 'go' };
}

/** One assignment: when, where, who, and the one thing to do next. */
function Assignment({ time, title, subtitle, game, onPress }: { time: string; title: string; subtitle: string; game?: Game; onPress: () => void }) {
  const st = stage(game);
  const s = game ? score(game) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${time}, ${title}. ${subtitle}. ${st.label}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.98 }] }]}>
      <View style={styles.time}>
        <Txt style={{ fontFamily: font.display, fontSize: 30, lineHeight: 34, color: color.onBoard }}>{time}</Txt>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="headline" numberOfLines={1}>
          {title}
        </Txt>
        <Txt v="label" numberOfLines={2}>
          {subtitle}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs }}>
          <Pill label={st.label} tone={st.tone} />
          {game && s ? (
            <Txt v="label" tint={color.ink} style={{ fontFamily: font.display, fontSize: 18 }}>
              {sideName(game, 'A')} {s.A}–{s.B} {sideName(game, 'B')}
            </Txt>
          ) : null}
        </View>
      </View>
      <Icon name="chevron-right" tint={color.inkFaint} />
    </Pressable>
  );
}

export default function MyMatches() {
  const now = useNow(30_000);
  const r = useReferee(now);
  const turfs = useLineUp((s) => s.turfs);
  const teams = useLineUp((s) => s.teams);
  const games = useLineUp((s) => s.games);
  const name = useLineUp((s) => s.session?.name ?? '');
  const bookings = useLineUp((s) => s.bookings);

  const latest = (b: Booking) => [...b.gameIds].reverse().map((id) => games[id]).find(Boolean);
  const openBooking = (b: Booking) => {
    const g = latest(b);
    if (g && (g.status !== 'finished' || g.result === 'pending')) router.push({ pathname: '/game/[id]', params: { id: g.id } });
    else router.push({ pathname: '/booking/[id]', params: { id: b.id } });
  };
  const openFixture = (m: Match) => {
    if (m.gameId) router.push({ pathname: '/game/[id]', params: { id: m.gameId } });
    else router.push({ pathname: '/fixture/[id]', params: { id: m.id } });
  };
  const count = r.assigned.length + r.fixtures.filter((m) => m.status !== 'finished').length;
  // The last seven nights, a bar each: what each night's matches paid.
  const tonight = nightKey(now);
  const fee = r.me?.fee ?? 0;
  const nights = Array.from({ length: 7 }, (_, i) => shiftNight(tonight, i - 6));
  const bars = nights.map((d) => {
    const past = Object.values(bookings).filter((b) => b.refereeId === r.id && b.date === d && (d < tonight || b.gameIds.length)).length;
    return { key: d, label: d === tonight ? 'Today' : dayLabel(d).slice(0, 3), value: past * fee, now: d === tonight };
  });

  return (
    <Screen>
      <View style={{ marginTop: space.sm }}>
        <Txt v="label">{greeting(new Date(now))}</Txt>
        <Txt v="largeTitle" accessibilityRole="header">
          {firstName(name)}
        </Txt>
      </View>

      <MoneyCard
        label="Earned this month"
        amount={r.earned}
        art="whistle"
        bars={bars}
        footer={
          <Txt v="label" tint="#FFFFFF">
            {r.matchesThisMonth} {r.matchesThisMonth === 1 ? 'match' : 'matches'} at {taka(fee)} each. Turfs pay you after every match you submit.
          </Txt>
        }
      />

      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Metric icon="whistle" value={count} label="Tonight" tint="#3F6B00" />
        <Metric icon="flag-checkered" value={r.career} label="Refereed" tint="#0F766E" />
        <Metric icon="star" value={r.me?.ratings ? r.me.rating.toFixed(1) : 'New'} label="Rating" tint="#C2410C" />
      </View>

      <Section title="Tonight">
        {count ? (
          <View style={{ gap: space.md }}>
            {r.fixtures
              .filter((m) => m.status !== 'finished')
              .map((m) => (
                <Assignment
                  key={m.id}
                  time={m.kickoff}
                  title={`${teams[m.homeId]?.short} v ${teams[m.awayId]?.short}`}
                  subtitle={`Cup fixture, ${m.round ?? 'group stage'}, at ${turfs[m.turfId]?.name}`}
                  game={m.gameId ? games[m.gameId] : undefined}
                  onPress={() => openFixture(m)}
                />
              ))}
            {r.assigned.map((b) => (
              <Assignment
                key={b.id}
                time={hourLabel(b.hour)}
                title={b.label}
                subtitle={`${turfs[b.turfId]?.name}. ${b.checkedInIds.length} of ${b.rosterIds.length} here`}
                game={latest(b)}
                onPress={() => openBooking(b)}
              />
            ))}
          </View>
        ) : (
          <Empty icon="whistle-outline" title="Nothing assigned tonight" body="The turfs you work at assign you matches. They show up here as soon as they do." />
        )}
      </Section>

      {r.finished.length ? (
        <Section title="Refereed">
          <List inset={space.lg}>
            {r.finished.slice(0, 8).map((g) => {
              const s = score(g);
              const st = stage(g);
              return (
                <ListRow
                  key={g.id}
                  title={`${sideName(g, 'A')} ${s.A}–${s.B} ${sideName(g, 'B')}`}
                  subtitle={turfs[g.turfId]?.name}
                  right={<Pill label={st.label} tone={st.tone} />}
                  onPress={() => router.push({ pathname: '/game/[id]', params: { id: g.id } })}
                />
              );
            })}
          </List>
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      padding: space.md,
      borderRadius: radius.card,
      backgroundColor: color.surface,
      borderWidth: 1,
      borderColor: color.line,
    },
    time: { width: 76, minHeight: 64, borderRadius: radius.md, backgroundColor: color.board, alignItems: 'center', justifyContent: 'center' },
  }),
);
