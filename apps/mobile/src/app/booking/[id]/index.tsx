import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';

import { asPayMethod } from '@/components/money';
import { PaySheet } from '@/components/pay';
import { positionName } from '@/components/profile';
import { RefereeRow } from '@/components/referee';
import { Avatar, Button, Card, Icon, List, ListRow, LiveTag, Pill, Screen, Section, Sheet, hourLabel, taka, tap, Txt } from '@/components/ui';
import { checkinWindow, CHECKIN_RADIUS_M, clockTime, distanceLabel, distanceM, score, SIDE_NAME } from '@/data/game';
import type { Turf } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { realtime } from '@/realtime';
import { backendEnabled } from '@/backend/client';
import { serverIdSoon } from '@/backend/sync';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

type Problem = { kind: 'denied' } | { kind: 'far'; metres: number } | { kind: 'error' };

/** One location fix, checked against the turf. */
async function atTurf(turf: Turf): Promise<true | Problem> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') return { kind: 'denied' };
  try {
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const metres = distanceM({ lat: pos.coords.latitude, lng: pos.coords.longitude }, turf.coords);
    // Rooftops and concrete blur GPS, so allow for the reported accuracy.
    const slack = Math.min(pos.coords.accuracy ?? 0, 150);
    return metres <= CHECKIN_RADIUS_M + slack ? true : { kind: 'far', metres };
  } catch {
    return { kind: 'error' };
  }
}

export default function BookingScreen() {
  const { id, pay } = useLocalSearchParams<{ id: string; pay?: string }>();
  const booking = useLineUp((s) => s.bookings[id]);
  const turf = useLineUp((s) => (booking ? s.turfs[booking.turfId] : undefined));
  const session = useLineUp((s) => s.session);
  const players = useLineUp((s) => s.players);
  const games = useLineUp((s) => s.games);
  const checkIn = useLineUp((s) => s.checkIn);
  const addWalkIn = useLineUp((s) => s.addWalkIn);
  const markPaid = useLineUp((s) => s.markBookingPaid);
  const assignReferee = useLineUp((s) => s.assignReferee);
  const now = useNow(30_000);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [walkIns, setWalkIns] = useState(false);
  // Straight from booking a whole slot: the pay sheet opens by itself.
  const [paying, setPaying] = useState(pay === '1');

  if (!booking || !turf) {
    return (
      <Screen back title="Booking not found">
        <Txt v="dim">This booking may have been cancelled.</Txt>
      </Screen>
    );
  }

  // Turf staff are at the venue, so they can run the game without checking in.
  const isOwner = session?.role === 'owner' && session.turfId === booking.turfId;
  // The turf's assigned referee runs the game without checking in, like the owner.
  const isRef = session?.role === 'referee' && booking.refereeId === session.userId;
  const win = checkinWindow(booking, now);
  const meHere = booking.checkedInIds.includes(ME_ID);
  const canManage = isOwner || isRef || meHere;
  const here = booking.rosterIds.filter((pid) => booking.checkedInIds.includes(pid));
  const played = booking.gameIds.map((g) => games[g]).filter(Boolean);
  const live = played.find((g) => g.status !== 'finished');
  const ready = canManage && here.length >= 2;
  const mustPay = !booking.paid && !booking.shared && booking.bookedById === ME_ID;

  const confirmHere = () => {
    checkIn(booking.id, ME_ID);
    realtime.publish({ kind: 'booking.checkin', bookingId: booking.id, playerId: ME_ID });
    setProblem(null);
    tap('success');
  };

  const tryCheckIn = async () => {
    setChecking(true);
    const result = await atTurf(turf);
    setChecking(false);
    if (result === true) confirmHere();
    else setProblem(result);
  };

  const others = Object.values(players).filter((p) => !booking.rosterIds.includes(p.id));

  return (
    <Screen
      back
      title={isOwner ? booking.label : turf.name}
      subtitle={`${hourLabel(booking.hour)} to ${hourLabel((booking.hour + 1) % 24)} tonight${isOwner ? '' : `, ${turf.area}`}`}
      footer={
        live ? (
          <Button icon="whistle" label="Back to the game" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/game/[id]', params: { id: live.id } })} />
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Txt v="headline">{here.length} here</Txt>
              <Txt v="caption">{ready ? 'Ready when you are' : canManage ? 'Need at least 2 players' : 'Check in to referee'}</Txt>
            </View>
            <Button
              icon="whistle-outline"
              label={played.length ? 'Next game' : 'Pick sides'}
              disabled={!ready}
              onPress={() => router.push({ pathname: '/booking/[id]/setup', params: { id: booking.id } })}
            />
          </>
        )
      }>
      {/* Step one: be at the turf */}
      {isRef ? (
        <Card style={{ gap: space.sm }}>
          <View style={styles.status}>
            <View style={[styles.statusIcon, { backgroundColor: color.accentSoft }]}>
              <Icon name="whistle" tint={color.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="headline">You’re refereeing this one</Txt>
              <Txt v="label">Mark players as they arrive, pick sides, then run the game. Everything you log goes onto their cards.</Txt>
            </View>
          </View>
        </Card>
      ) : isOwner ? (
        <Card style={{ gap: space.md }}>
          <View style={styles.status}>
            <View style={[styles.statusIcon, { backgroundColor: booking.paid ? color.accentSoft : color.warnSoft }]}>
              <Icon name={booking.paid ? 'check' : 'cash-clock'} tint={booking.paid ? color.accent : color.warn} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="headline">{booking.paid ? (booking.shared ? 'Paid in full via LineUp' : 'Slot paid') : booking.shared ? 'Held via LineUp, filling' : `${taka(booking.price)} not paid yet`}</Txt>
              <Txt v="label">{booking.paid || booking.shared ? 'Mark players as they arrive, then pick sides and referee.' : 'The player who booked pays in the LineUp app.'}</Txt>
            </View>
          </View>
        </Card>
      ) : (
        <Card style={{ gap: space.md }}>
          {mustPay ? (
            <View style={styles.status}>
              <View style={[styles.statusIcon, { backgroundColor: color.warnSoft }]}>
                <Icon name="clock-alert-outline" tint={color.warn} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="headline">Not paid yet</Txt>
                <Txt v="label">Pay {taka(booking.price)} in the app to keep this slot.</Txt>
              </View>
              <Button compact kind="secondary" label={`Pay ${taka(booking.price)}`} onPress={() => setPaying(true)} />
            </View>
          ) : null}
          {meHere ? (
            <View style={styles.status}>
              <View style={[styles.statusIcon, { backgroundColor: color.accentSoft }]}>
                <Icon name="check" tint={color.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="headline">You’re checked in</Txt>
                <Txt v="label">Mark anyone without a phone, then pick sides.</Txt>
              </View>
            </View>
          ) : win.state === 'early' ? (
            <View style={styles.status}>
              <View style={styles.statusIcon}>
                <Icon name="clock-outline" tint={color.inkDim} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="headline">Check-in opens at {clockTime(win.opensAt)}</Txt>
                <Txt v="label">15 minutes before kick-off, once you’re at the turf.</Txt>
              </View>
            </View>
          ) : win.state === 'over' ? (
            <View style={styles.status}>
              <View style={styles.statusIcon}>
                <Icon name="calendar-remove-outline" tint={color.inkDim} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="headline">This slot has ended</Txt>
                <Txt v="label">Games from it are below.</Txt>
              </View>
            </View>
          ) : (
            <>
              <Txt v="dim">LineUp checks your location once to confirm you’re at {turf.name}.</Txt>
              <Button icon="map-marker-check-outline" label={checking ? 'Checking location…' : 'I’m here, check me in'} disabled={checking} onPress={tryCheckIn} />
            </>
          )}

          {problem ? (
            <View style={styles.problem} accessibilityRole="alert">
              <Icon name="map-marker-alert-outline" size={20} tint={color.live} />
              <View style={{ flex: 1, gap: space.sm }}>
                <Txt>
                  {problem.kind === 'far'
                    ? `You’re ${distanceLabel(problem.metres)} from ${turf.name}. Try again when you’re at the turf.`
                    : problem.kind === 'denied'
                      ? 'Location is off for LineUp. Turn it on, or ask whoever is refereeing to mark you as here.'
                      : 'Your location couldn’t be found. Step out from under cover and try again.'}
                </Txt>
                {problem.kind === 'denied' && Platform.OS !== 'web' ? (
                  <Button compact kind="secondary" label="Open settings" onPress={() => Linking.openSettings()} style={{ alignSelf: 'flex-start' }} />
                ) : null}
              </View>
            </View>
          ) : null}

          {__DEV__ && !meHere ? <Button compact kind="ghost" icon="flask-outline" label="Demo: skip time and place checks" onPress={confirmHere} /> : null}
        </Card>
      )}

      <RefereeRow
        turfId={booking.turfId}
        refereeId={booking.refereeId}
        canAssign={isOwner}
        slot={{ bookingId: booking.id, date: booking.date, hour: booking.hour }}
        onAssign={(id) => assignReferee(booking.id, id)}
      />

      <Section
        title={`Who’s here, ${here.length} of ${booking.rosterIds.length}`}
        action={canManage ? { label: 'Add someone', onPress: () => setWalkIns(true) } : undefined}>
        <List inset={space.lg + 40 + space.md}>
          {booking.rosterIds.map((pid) => {
            const p = players[pid];
            if (!p) return null;
            const isHere = booking.checkedInIds.includes(pid);
            return (
              <ListRow
                key={pid}
                left={<Avatar name={p.name} sizePx={40} />}
                title={<Txt v="headline" tint={isHere ? color.ink : color.inkDim}>{p.name}{pid === ME_ID && !isOwner ? ' (you)' : ''}</Txt>}
                subtitle={positionName[p.position]}
                chevron={false}
                right={
                  isHere ? (
                    <Pill label="Here" tone="accent" icon="check" />
                  ) : canManage ? (
                    <Button compact kind="secondary" label="Mark here" onPress={() => checkIn(booking.id, pid)} />
                  ) : (
                    <Pill label="On the way" />
                  )
                }
              />
            );
          })}
        </List>
      </Section>

      {played.length ? (
        <Section title="Games in this slot">
          <List>
            {played.map((g, i) => {
              const s = score(g);
              return (
                <ListRow
                  key={g.id}
                  title={`Game ${i + 1}: ${SIDE_NAME.A} ${s.A}–${s.B} ${SIDE_NAME.B}`}
                  right={g.status === 'finished' ? <Pill label="Full time" /> : <LiveTag />}
                  onPress={() => router.push({ pathname: '/game/[id]', params: { id: g.id } })}
                />
              );
            })}
          </List>
        </Section>
      ) : null}

      {mustPay ? (
        <PaySheet
          open={paying}
          onClose={() => setPaying(false)}
          amount={booking.price}
          title={`${turf.name}, ${hourLabel(booking.hour)}`}
          kind="booking"
          orderId={`booking-${booking.id}`}
          order={async () => ({ purpose: 'booking', ref: await serverIdSoon(booking.id) })}
          onPaid={({ method }) => {
            // Live: the server marks it paid when the gateway confirms.
            if (!backendEnabled) markPaid(booking.id, asPayMethod(method));
          }}
        />
      ) : null}

      <Sheet open={walkIns} title="Who turned up?" onClose={() => setWalkIns(false)}>
        {others.length === 0 ? <Txt v="dim" style={{ padding: space.lg }}>Everyone is already on the list.</Txt> : null}
        {others.map((p) => (
          <ListRow
            key={p.id}
            left={<Avatar name={p.name} sizePx={40} />}
            title={p.name}
            subtitle={`${positionName[p.position]}, ${p.area}`}
            label={`Add ${p.name}`}
            chevron={false}
            right={<Icon name="plus-circle" tint={color.accent} />}
            onPress={() => addWalkIn(booking.id, p.id)}
          />
        ))}
      </Sheet>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  statusIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  problem: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.liveSoft },
}));
