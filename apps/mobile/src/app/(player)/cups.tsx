import { router } from 'expo-router';
import { View } from 'react-native';

import { prizePool, PrizeHero } from '@/components/cups';
import { MatchRow } from '@/components/pitch';
import { Card, Icon, List, LiveTag, Pill, Screen, Section, taka, Txt } from '@/components/ui';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, font, space } from '@/theme/tokens';

export default function Cups() {
  const tournaments = useLineUp((s) => s.tournaments);
  const turfs = useLineUp((s) => s.turfs);
  const matches = useLineUp((s) => s.matches);
  const registered = useLineUp((s) => s.registeredTournaments);
  const myTeam = useLineUp((s) => s.players[ME_ID]?.teamIds[0]);
  const all = Object.values(tournaments);
  const open = all.filter((t) => t.status === 'registering').sort((a, b) => prizePool(b) - prizePool(a));
  const live = all.filter((t) => t.status === 'live');
  const featured = open[0];
  const liveMatches = Object.values(matches).filter((m) => m.status === 'live' && m.tournamentId);
  const yours = all.filter((t) => registered.includes(t.id) || t.teamIds.includes(myTeam));

  return (
    <Screen title="Cups" subtitle="Real prize money, won on the turf.">
      {featured ? <PrizeHero t={featured} onPress={() => router.push({ pathname: '/tournament/[id]', params: { id: featured.id } })} /> : null}

      {open.length > 1 ? (
        <Section title="Open for registration">
          {open.slice(1).map((t) => (
            <Card key={t.id} onPress={() => router.push({ pathname: '/tournament/[id]', params: { id: t.id } })} label={`${t.name}. Prize money ${taka(prizePool(t))}. Entry ${taka(t.entryFee)}.`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="trophy-outline" tint={color.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="headline">{t.name}</Txt>
                <Txt v="label">
                  {t.format}, {turfs[t.turfId]?.area}. {t.maxTeams - t.teamIds.length} places left
                </Txt>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Txt v="headline" tint={color.accent} style={{ fontFamily: font.display, fontSize: 22 }}>
                  {taka(prizePool(t))}
                </Txt>
                <Txt v="caption">prize money</Txt>
              </View>
            </Card>
          ))}
        </Section>
      ) : null}

      {live.length ? (
        <Section title="Playing now">
          {live.map((t) => (
            <Card key={t.id} onPress={() => router.push({ pathname: '/tournament/[id]', params: { id: t.id } })} label={`${t.name}, playing now. Opens the table and fixtures.`} style={{ gap: space.md }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <LiveTag />
                <Txt v="caption">{t.dates}</Txt>
              </View>
              <View>
                <Txt v="headline">{t.name}</Txt>
                <Txt v="label">
                  {t.format} at {turfs[t.turfId]?.name}. {taka(prizePool(t))} prize money
                </Txt>
              </View>
            </Card>
          ))}
          {liveMatches.length ? (
            <List inset={0}>
              {liveMatches.map((m) => (
                <MatchRow key={m.id} match={m} />
              ))}
            </List>
          ) : null}
        </Section>
      ) : null}

      {yours.length ? (
        <Section title="Your team’s cups">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {yours.map((t) => (
              <Pill key={t.id} label={t.name} tone="accent" icon="check" />
            ))}
          </View>
        </Section>
      ) : null}

      <Txt v="caption">Organisers pay prizes to the winning captain’s LineUp wallet. Apple and Google are not sponsors of any tournament.</Txt>
    </Screen>
  );
}
