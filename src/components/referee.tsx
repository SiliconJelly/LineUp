import { useState } from 'react';
import { View } from 'react-native';

import { useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';

import { Avatar, Icon, List, ListRow, Pill, Sheet, taka, tap, Txt } from './ui';

type Slot = { bookingId: string; date: string; hour: number };

/**
 * Who's refereeing. The turf owner taps it to assign one of the turf's
 * referees; everyone else just sees the name. A referee who already has a
 * match at the same hour shows as busy and can't be picked.
 */
export function RefereeRow({ turfId, refereeId, canAssign, onAssign, slot }: { turfId: string; refereeId?: string; canAssign: boolean; onAssign: (id: string | null) => void; slot?: Slot }) {
  const referees = useLineUp((s) => s.referees);
  const bookings = useLineUp((s) => s.bookings);
  const turfs = useLineUp((s) => s.turfs);
  const toast = useLineUp((s) => s.showToast);
  const [open, setOpen] = useState(false);
  const ref = refereeId ? referees[refereeId] : undefined;
  const staff = Object.values(referees).filter((r) => r.turfIds.includes(turfId));
  const clash = (rid: string) =>
    slot ? Object.values(bookings).find((b) => b.id !== slot.bookingId && b.refereeId === rid && b.date === slot.date && b.hour === slot.hour) : undefined;

  return (
    <>
      <List>
        <ListRow
          left={<Icon name="whistle" tint={ref ? color.ink : color.inkFaint} />}
          title={ref ? ref.name : 'No referee yet'}
          subtitle={ref ? `Referee, ${taka(ref.fee)} a match${ref.ratings ? `, rated ${ref.rating.toFixed(1)}` : ''}` : canAssign ? 'Assign one so stats count for every player' : 'The players referee this one themselves'}
          onPress={canAssign ? () => setOpen(true) : undefined}
          chevron={canAssign}
          label={canAssign ? `Referee: ${ref?.name ?? 'none'}. Change` : undefined}
        />
      </List>
      <Sheet open={open} title="Assign a referee" onClose={() => setOpen(false)}>
        <View style={{ padding: space.lg, gap: space.md }}>
          {staff.length ? (
            <List inset={space.lg + 40 + space.md}>
              {staff.map((r) => {
                const busy = clash(r.id);
                if (busy) {
                  return (
                    <ListRow
                      key={r.id}
                      left={<Avatar name={r.name} sizePx={40} />}
                      title={<Txt v="headline" tint={color.inkDim}>{r.name}</Txt>}
                      subtitle={`Refereeing at ${turfs[busy.turfId]?.name ?? 'another turf'} this hour`}
                      right={<Pill label="Busy" tone="warn" />}
                      chevron={false}
                    />
                  );
                }
                return (
                  <ListRow
                    key={r.id}
                    left={<Avatar name={r.name} sizePx={40} />}
                    title={r.name}
                    subtitle={`${taka(r.fee)} a match${r.ratings ? `, rated ${r.rating.toFixed(1)} by ${r.ratings} players` : ''}`}
                    right={r.id === refereeId ? <Icon name="check" tint={color.go} /> : undefined}
                    chevron={false}
                    label={`${r.name}${r.id === refereeId ? ', assigned' : ''}`}
                    onPress={() => {
                      onAssign(r.id);
                      tap('success');
                      toast(`${r.name.split(' ')[0]} is refereeing`);
                      setOpen(false);
                    }}
                  />
                );
              })}
            </List>
          ) : (
            <Txt v="dim">No referees on your staff yet. Add them in Turf.</Txt>
          )}
          {refereeId ? (
            <ListRow
              left={<Icon name="close" tint={color.inkDim} />}
              title="No referee"
              chevron={false}
              onPress={() => {
                onAssign(null);
                setOpen(false);
              }}
            />
          ) : null}
        </View>
      </Sheet>
    </>
  );
}
