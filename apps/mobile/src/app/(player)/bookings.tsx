import { router } from 'expo-router';
import { View } from 'react-native';

import { Button, Empty, List, ListRow, Pill, Screen, Section, taka } from '@/components/ui';
import { myBookings, type BookingRow } from '@/data/bookings';
import { dateLabel, dayTime, timeLeft } from '@/data/solo';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { space } from '@/theme/tokens';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Row({ row, now }: { row: BookingRow; now: number }) {
  const turf = useLineUp((s) => s.turfs[row.turfId]);
  const when = row.kind === 'played' ? dateLabel(row.at) : cap(dayTime(row.at, now));
  const [pill, tone, detail] = (
    {
      pay: ['To pay', 'warn', `${taka(row.amount ?? 0)} due in ${timeLeft((row.payUntil ?? now) - now)}`],
      booked: ['Booked', 'go', 'The turf is yours'],
      filling: ['Filling', 'accent', `${row.have} of ${row.of} paid`],
      waiting: ['Waiting for players', 'neutral', `${row.have} of ${row.of} in`],
      played: ['Played', 'neutral', 'See how it went'],
    } as const
  )[row.kind];
  return (
    <ListRow
      title={turf?.name ?? 'Turf'}
      subtitle={`${when}. ${detail}`}
      right={<Pill label={pill} tone={tone} />}
      label={`${turf?.name ?? 'Turf'}, ${when}. ${pill}. ${detail}`}
      onPress={() => router.push({ pathname: row.to.pathname, params: { id: row.to.id } })}
    />
  );
}

export default function Bookings() {
  const now = useNow(30_000);
  const bookings = useLineUp((s) => s.bookings);
  const slots = useLineUp((s) => s.slots);
  const shares = useLineUp((s) => s.shares);
  const lobbies = useLineUp((s) => s.lobbies);
  const { toPay, upcoming, played } = myBookings({ bookings, slots, shares, lobbies }, ME_ID, now);
  const groups = [
    { title: 'To pay', rows: toPay },
    { title: 'Coming up', rows: upcoming },
    { title: 'Played', rows: played },
  ].filter((g) => g.rows.length);

  return (
    <Screen title="Bookings" subtitle="What you owe, what’s next and what you played.">
      {groups.length ? (
        <View style={{ gap: space.xl }}>
          {groups.map((g) => (
            <Section key={g.title} title={g.title}>
              <List>
                {g.rows.map((r) => (
                  <Row key={r.id} row={r} now={now} />
                ))}
              </List>
            </Section>
          ))}
        </View>
      ) : (
        <Empty
          icon="calendar-blank-outline"
          title="No bookings yet"
          body="Join a game that’s short of players, or book a turf. Everything you’re in shows up here."
          action={<Button icon="lightning-bolt" label="Find me a game" onPress={() => router.push('/find')} />}
        />
      )}
    </Screen>
  );
}
