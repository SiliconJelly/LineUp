import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { SlotCard } from '@/components/slotCard';
import { SwipeDeck } from '@/components/swipeDeck';
import { Button, Empty, IconButton, Screen, Txt } from '@/components/ui';
import { UndoToast } from '@/components/undoToast';
import { nightKey, shiftNight } from '@/data/game';
import { holdsSeat, MAX_OPEN_ASKS, rankDeck, slotWords, type DeckCard, type DeckFilter, type DeckWindow } from '@/data/solo';
import type { Format, Position } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { space } from '@/theme/tokens';

const RADII = [2, 5, 10, 20];

type Last = { key: string; text: string; slotId: string; kind: 'ask' | 'skip'; requestId?: string };

/** One game at a time: right to ask to join, left to skip it tonight. */
export default function Deck() {
  const p = useLocalSearchParams<{ window?: string; night?: string; radius?: string; position?: string; format?: string }>();
  const slots = useLineUp((s) => s.slots);
  const shares = useLineUp((s) => s.shares);
  const requests = useLineUp((s) => s.seatRequests);
  const turfs = useLineUp((s) => s.turfs);
  const players = useLineUp((s) => s.players);
  const connections = useLineUp((s) => s.connections);
  const blocked = useLineUp((s) => s.blocked);
  const skipped = useLineUp((s) => s.skipped);
  const requestSeat = useLineUp((s) => s.requestSeat);
  const withdraw = useLineUp((s) => s.withdrawSeatRequest);
  const skip = useLineUp((s) => s.skipSlot);
  const toast = useLineUp((s) => s.showToast);
  const freeNow = useLineUp((s) => s.freeNow);
  const saveAutoJoin = useLineUp((s) => s.saveAutoJoin);
  const here = useHere();
  const now = useNow(30_000);
  const tonight = nightKey(now);
  const [radiusKm, setRadius] = useState(() => Number(p.radius) || 10);
  const [last, setLast] = useState<Last | null>(null);

  const filter: DeckFilter = {
    window: (['now', 'tonight', 'tomorrow', 'pick'].includes(p.window ?? '') ? p.window : 'tonight') as DeckWindow,
    night: p.night || undefined,
    radiusKm,
    position: (p.position as Position | 'any') || 'any',
    format: (p.format as Format | 'any') || 'any',
  };
  const rosters = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const sh of Object.values(shares)) if (holdsSeat(sh) && sh.playerId) (out[sh.slotId] ??= []).push(sh.playerId);
    return out;
  }, [shares]);
  const cards = rankDeck({
    slots,
    shares,
    requests,
    turfs,
    players,
    rosters,
    connections,
    blocked,
    skipped: skipped.night === tonight ? skipped.ids : [],
    here: here.coords,
    me: ME_ID,
    filter,
    tonight,
    now,
  });
  const asks = Object.values(requests).filter((r) => r.playerId === ME_ID && r.kind === 'ask' && r.status === 'pending').length;
  const approved = Object.values(shares).filter((s) => s.playerId === ME_ID && s.status === 'pending' && s.requestId).length;

  const onSwipe = (c: DeckCard, dir: 'left' | 'right') => {
    const where = slotWords(c.slot, c.turf.name);
    if (dir === 'left') {
      skip(c.slot.id);
      setLast({ key: `${c.slot.id}-skip-${Date.now()}`, text: `Skipped ${where} for tonight`, slotId: c.slot.id, kind: 'skip' });
      return;
    }
    const r = requestSeat(c.slot.id, freeNow ? 'Free tonight' : undefined);
    if (!r.ok) {
      toast(r.error);
      return;
    }
    setLast({ key: r.requestId, text: `Asked to join ${where}`, slotId: c.slot.id, kind: 'ask', requestId: r.requestId });
  };

  const undo = () => {
    if (!last) return;
    if (last.kind === 'skip') skip(last.slotId, true);
    else if (last.requestId) withdraw(last.requestId);
    setLast(null);
  };

  const wider = RADII.find((r) => r > radiusKm);
  const night = filter.window === 'pick' ? (filter.night ?? tonight) : filter.window === 'tomorrow' ? shiftNight(tonight, 1) : tonight;
  const watch = () => {
    const r = saveAutoJoin({ night, format: filter.format === 'any' ? undefined : filter.format, radiusKm, party: [], at: here.coords });
    if (!r.ok) return toast(r.error);
    toast(r.requestId ? 'A game just opened: we asked to join for you' : `We’ll ask to join the first game that opens within ${radiusKm} km`);
    router.push('/requests');
  };

  return (
    <Screen
      back
      title="Games for you"
      subtitle={asks ? `${asks} of ${MAX_OPEN_ASKS} asks waiting. The first yes wins` : 'Swipe right to ask, left to skip'}
      right={<IconButton icon="inbox-outline" label={approved ? `My requests, ${approved} to pay` : 'My requests'} filled onPress={() => router.push('/requests')} />}>
      {cards.length ? (
        <SwipeDeck
          items={cards}
          keyOf={(c) => c.slot.id}
          render={(c) => <SlotCard slot={c.slot} m={c.m} reasons={c.reasons} />}
          onSwipe={onSwipe}
          yes="Ask to join"
          no="Skip"
          yesHint="Asks the booker for a seat. You pay only once they say yes"
          noHint="Hides this game for tonight"
        />
      ) : (
        <Empty
          icon="soccer"
          art="ball"
          title={`No games with seats within ${radiusKm} km`}
          body={wider ? `Look a little further, or split a slot yourself and we’ll help you fill it.` : 'Split a slot yourself and we’ll help you fill it, or find an open game.'}
          action={
            <View style={{ gap: space.sm, alignSelf: 'stretch' }}>
              {wider ? <Button kind="secondary" label={`Look within ${wider} km`} onPress={() => setRadius(wider)} /> : null}
              <Button kind="secondary" icon="bell-outline" label="Ask for me when one opens" onPress={watch} />
              <Button kind="secondary" label="Split a slot at a turf" onPress={() => router.push({ pathname: '/(player)/play', params: { tab: 'pitches' } })} />
              <Button kind="ghost" label="Find an open game" onPress={() => router.push('/find')} />
            </View>
          }
        />
      )}
      {cards.length ? <Txt v="caption">Asking is free. Once the booker says yes you have 30 minutes to pay your share.</Txt> : null}
      <UndoToast item={last} onUndo={undo} onDone={() => setLast(null)} />
    </Screen>
  );
}
