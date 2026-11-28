import { backendEnabled } from '@/backend/client';
import { registerTeamFor } from '@/backend/sync';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { OfficialRules, PrizeHero } from '@/components/cups';
import { PaySheet } from '@/components/pay';
import { MatchRow } from '@/components/pitch';
import { Button, Card, Divider, Icon, KitSwatch, List, ListRow, Screen, Section, Segmented, taka, Txt } from '@/components/ui';
import type { Match, Tournament } from '@/data/types';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, font, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

type Row = { teamId: string; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number; live: boolean };

/** Standings computed from results so far, with live games counted as they stand. */
function liveTable(t: Tournament, matches: Record<string, Match>): Row[] {
  const rows: Record<string, Row> = Object.fromEntries(
    t.teamIds.map((id) => [id, { teamId: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, live: false }]),
  );
  for (const id of t.matchIds) {
    const m = matches[id];
    if (!m || m.status === 'upcoming') continue;
    const h = rows[m.homeId];
    const a = rows[m.awayId];
    if (!h || !a) continue;
    for (const [r, f, ag] of [
      [h, m.homeScore, m.awayScore],
      [a, m.awayScore, m.homeScore],
    ] as const) {
      r.p++;
      r.gf += f;
      r.ga += ag;
      if (f > ag) {
        r.w++;
        r.pts += 3;
      } else if (f === ag) {
        r.d++;
        r.pts += 1;
      } else r.l++;
      if (m.status === 'live') r.live = true;
    }
  }
  return Object.values(rows).sort((x, y) => y.pts - x.pts || y.gf - y.ga - (x.gf - x.ga) || y.gf - x.gf);
}

function Table({ rows }: { rows: Row[] }) {
  const teams = useLineUp((s) => s.teams);
  const myTeam = useLineUp((s) => s.players[ME_ID]?.teamIds[0]);
  const cols = ['P', 'W', 'D', 'L', 'GD', 'Pts'];
  return (
    <Card>
      <View style={styles.tr}>
        <Txt v="caption" style={{ width: 24 }}>#</Txt>
        <Txt v="caption" style={{ flex: 1 }}>Team</Txt>
        {cols.map((c) => (
          <Txt key={c} v="caption" style={styles.num}>{c}</Txt>
        ))}
      </View>
      <Divider />
      {rows.map((r, i) => {
        const gd = r.gf - r.ga;
        const mine = r.teamId === myTeam;
        return (
          <View key={r.teamId}>
            <View
              style={[styles.tr, { minHeight: 52 }, mine && { backgroundColor: color.accentSoft }]}
              accessible
              accessibilityLabel={`${i + 1}. ${teams[r.teamId].name}${r.live ? ', playing now' : ''}. Played ${r.p}, won ${r.w}, drawn ${r.d}, lost ${r.l}, goal difference ${gd}, ${r.pts} points.`}>
              <Txt v="label" style={{ width: 24 }}>{i + 1}</Txt>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <KitSwatch kit={teams[r.teamId].kit} />
                <Txt v="body" numberOfLines={1} style={{ flexShrink: 1, fontFamily: mine ? font.bodySemi : font.body }}>
                  {teams[r.teamId].short}
                </Txt>
                {r.live ? <View style={styles.liveDot} /> : null}
              </View>
              {[r.p, r.w, r.d, r.l, gd > 0 ? `+${gd}` : gd, r.pts].map((v, j) => (
                <Txt key={j} v="body" style={[styles.num, j === 5 && { fontFamily: font.bodySemi }]}>
                  {v}
                </Txt>
              ))}
            </View>
            {/* Top four go through: a green line marks the cut */}
            {i === 3 ? <View style={{ height: 2, backgroundColor: color.accent }} /> : <Divider />}
          </View>
        );
      })}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.md }}>
        <View style={{ width: 16, height: 2, backgroundColor: color.accent }} />
        <Txt v="caption">Top four go to the semi-finals</Txt>
        <View style={[styles.liveDot, { marginLeft: space.md }]} />
        <Txt v="caption">Playing now</Txt>
      </View>
    </Card>
  );
}

function Slot({ name, kit, pending }: { name?: string; kit?: string; pending?: boolean }) {
  return (
    <View style={styles.slot}>
      {kit ? <KitSwatch kit={kit} /> : null}
      <Txt v="body" tint={name && !pending ? color.ink : color.inkFaint} numberOfLines={1} style={{ flexShrink: 1 }}>
        {name ?? 'To be decided'}
      </Txt>
    </View>
  );
}

function Bracket({ rows }: { rows: Row[] }) {
  const teams = useLineUp((s) => s.teams);
  const seed = (i: number) => (rows[i] && rows[i].p ? teams[rows[i].teamId] : undefined);
  const semis = [
    [seed(0), seed(3)],
    [seed(1), seed(2)],
  ];
  return (
    <View style={{ gap: space.md }}>
      <Txt v="dim">Projected from the live table. Locks in when the group stage ends.</Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, gap: space.xl }}>
          {semis.map((pair, i) => (
            <View key={i} style={{ gap: 4 }}>
              <Txt v="caption">Semi-final {i + 1}</Txt>
              <View style={styles.tie}>
                <Slot name={pair[0]?.name} kit={pair[0]?.kit} />
                <Divider />
                <Slot name={pair[1]?.name} kit={pair[1]?.kit} />
              </View>
            </View>
          ))}
        </View>
        {/* Chalk connector */}
        <View style={styles.connector} aria-hidden />
        <View style={{ width: 120, gap: 4 }}>
          <Txt v="caption">Final</Txt>
          <View style={[styles.tie, { borderColor: color.accent }]}>
            <Slot name="Winner SF 1" pending />
            <Divider />
            <Slot name="Winner SF 2" pending />
          </View>
        </View>
      </View>
    </View>
  );
}

/** Top scorers from every fixture's timeline, including the ones refereed live in LineUp. */
function GoldenBoot({ t }: { t: Tournament }) {
  const matches = useLineUp((s) => s.matches);
  const players = useLineUp((s) => s.players);
  const teams = useLineUp((s) => s.teams);
  const goals = new Map<string, { n: number; teamId: string }>();
  for (const id of t.matchIds) {
    for (const e of matches[id]?.events ?? []) {
      if (e.type !== 'goal' || !e.playerId) continue;
      const cur = goals.get(e.playerId) ?? { n: 0, teamId: e.teamId };
      goals.set(e.playerId, { n: cur.n + 1, teamId: cur.teamId });
    }
  }
  const top = [...goals.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);
  if (!top.length) return null;
  return (
    <Section title="Golden Boot race">
      <List>
        {top.map(([pid, g], i) => (
          <ListRow
            key={pid}
            left={<Txt v="headline" style={{ width: 20, fontFamily: font.display }}>{i + 1}</Txt>}
            title={players[pid]?.name ?? 'Player'}
            subtitle={teams[g.teamId]?.name}
            right={
              <Txt v="headline" style={{ fontFamily: font.display, fontSize: 22 }} tint={i === 0 ? color.accent : color.ink}>
                {g.n}
              </Txt>
            }
            onPress={() => router.push({ pathname: '/player/[id]', params: { id: pid } })}
          />
        ))}
      </List>
      <Txt v="caption">Goals come from the referee’s timeline in every fixture.</Txt>
    </Section>
  );
}

export default function TournamentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useLineUp((s) => s.tournaments[id]);
  const matches = useLineUp((s) => s.matches);
  const registered = useLineUp((s) => s.registeredTournaments.includes(id));
  const register = useLineUp((s) => s.registerTeam);
  const toast = useLineUp((s) => s.showToast);
  const myTeam = useLineUp((s) => s.teams[s.players[ME_ID].teamIds[0]]);
  const [view, setView] = useState<'table' | 'fixtures' | 'knockout'>('table');
  const [paying, setPaying] = useState(false);
  const rows = useMemo(() => (t ? liveTable(t, matches) : []), [t, matches]);

  if (!t) return null;

  const prizeList = (
    <Section title="Prize money">
      <List>
        {t.prizes.map((p, i) => (
          <ListRow
            key={p.place}
            left={<Icon name={i === 0 ? 'trophy' : i === 1 ? 'medal' : 'star-four-points'} tint={i === 0 ? color.accent : color.inkDim} />}
            title={p.place}
            right={
              <Txt v="headline" style={{ fontFamily: font.display, fontSize: 22 }} tint={i === 0 ? color.accent : color.ink}>
                {taka(p.amount)}
              </Txt>
            }
            chevron={false}
          />
        ))}
      </List>
    </Section>
  );

  if (t.status === 'registering') {
    const already = registered || t.teamIds.includes(myTeam.id);
    const full = t.teamIds.length >= t.maxTeams;
    return (
      <Screen
        back
        footer={
          <>
            <View style={{ flex: 1 }}>
              <Txt v="title">{taka(t.entryFee)}</Txt>
              <Txt v="caption">entry for {myTeam.short}</Txt>
            </View>
            <Button
              label={already ? 'Registered' : full ? 'Full' : `Register ${myTeam.short}`}
              icon={already ? 'check' : 'trophy-outline'}
              disabled={already || full}
              onPress={() => setPaying(true)}
            />
          </>
        }>
        <PrizeHero t={t} />
        <Txt v="dim">
          Group stage, then knockouts. Fixtures go out two days before kick-off and every score updates live in LineUp. Each player’s goals and assists count towards their card.
        </Txt>
        {prizeList}
        <Section title="Official rules">
          <OfficialRules t={t} />
        </Section>
        <PaySheet
          open={paying}
          onClose={() => setPaying(false)}
          amount={t.entryFee}
          title={`${t.name}, entry for ${myTeam.name}`}
          kind="entry"
          orderId={`entry-${t.id}-${myTeam.id}`}
          order={async () => {
            // Your place is held while you pay; the entry fee confirms it.
            await registerTeamFor(t.id, myTeam.id);
            return { purpose: 'entry', ref: `${t.id}:${myTeam.id}` };
          }}
          onPaid={() => {
            if (!backendEnabled) register(t.id);
            toast(`${myTeam.short} is in the ${t.name}`);
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen back>
      <PrizeHero t={t} />
      <Segmented
        value={view}
        onChange={setView}
        options={[
          { value: 'table', label: 'Table' },
          { value: 'fixtures', label: 'Fixtures' },
          { value: 'knockout', label: 'Knockout' },
        ]}
      />
      {view === 'table' ? <Table rows={rows} /> : null}
      {view === 'fixtures'
        ? (['live', 'upcoming', 'finished'] as const).map((st) => {
            const ms = t.matchIds.map((mid) => matches[mid]).filter((m) => m?.status === st);
            if (!ms.length) return null;
            return (
              <View key={st} style={{ gap: space.sm }}>
                <Txt v="label">{st === 'live' ? 'Playing now' : st === 'upcoming' ? 'Later tonight' : 'Results'}</Txt>
                <List inset={0}>
                  {ms.map((m) => (
                    <MatchRow key={m.id} match={m} />
                  ))}
                </List>
              </View>
            );
          })
        : null}
      {view === 'knockout' ? <Bracket rows={rows} /> : null}
      <GoldenBoot t={t} />
      {prizeList}
      <Section title="Official rules">
        <OfficialRules t={t} />
      </Section>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, paddingHorizontal: 4 },
  num: { width: 32, textAlign: 'right', fontVariant: ['tabular-nums'] },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.live },
  tie: { borderWidth: 1, borderColor: color.line, borderRadius: 12, backgroundColor: color.surface },
  slot: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, minHeight: 44 },
  connector: { width: 20, height: 140, borderTopWidth: 1.5, borderBottomWidth: 1.5, borderRightWidth: 1.5, borderColor: color.lineStrong, marginRight: 8 },
}));
