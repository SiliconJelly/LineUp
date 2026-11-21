import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { StyleSheet, View } from 'react-native';

import { REFERRAL_BONUS, REFERRAL_GOAL, referralUrl, WELCOME_CREDIT } from '@/booking/rules';
import { checkReferralBonus, creditBalance, referralProgress, useBook } from '@/booking/useBook';
import { FacebookCard, LinkField, ShareRow } from '@/components/booking';
import { InviteGate } from '@/components/verify';
import { frosted } from '@/components/glass';
import { Avatar, Button, Card, Icon, Screen, Section, taka, Txt, type IconName } from '@/components/ui';
import type { Credit } from '@/data/types';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, look, radius, space } from '@/theme/tokens';

const creditIcon: Record<Credit['kind'], IconName> = {
  welcome: 'star-four-points',
  referral: 'account-multiple-plus',
  kickoff: 'whistle',
  spent: 'soccer-field',
  returned: 'undo-variant',
  revoked: 'minus',
  reschedule: 'calendar-sync-outline',
  expired: 'timer-sand',
};

/**
 * Invite friends: your link, where you are towards the 10-friend bonus, your
 * LineUp friends and every taka of credit. Like a game's invite screen: share
 * the link first; once friends are on LineUp with Facebook, add them in one tap.
 */
export default function Invite() {
  const username = useBook((s) => s.username) ?? useLineUp.getState().players[ME_ID]?.handle ?? 'you';
  const prog = useBook(useShallow(referralProgress));
  const credit = useBook(creditBalance);
  const credits = useBook((s) => s.credits);
  const friends = useBook((s) => s.friends);
  const players = useLineUp((s) => s.players);
  const url = referralUrl(username);
  const left = Math.max(0, REFERRAL_GOAL - prog.joined);

  return (
    <Screen back title="Invite friends" subtitle="Play more, pay less.">
      <View style={[styles.hero, frosted()]}>
        <View style={styles.amount}>
          <Txt v="caption" tint={color.onAccent} style={{ fontFamily: font.bodySemi }}>
            Your credit
          </Txt>
          <Txt tint={color.onAccent} style={styles.big}>
            {taka(credit)}
          </Txt>
          <Txt v="caption" tint={color.onAccent}>
            off your next share
          </Txt>
        </View>
        <View style={{ flex: 1, gap: space.sm }}>
          <Txt v="headline">{prog.done ? 'Bonus unlocked' : `${left} more ${left === 1 ? 'friend' : 'friends'} to go`}</Txt>
          <View style={styles.dots} accessible accessibilityLabel={`${Math.min(prog.joined, REFERRAL_GOAL)} of ${REFERRAL_GOAL} friends joined`}>
            {Array.from({ length: REFERRAL_GOAL }, (_, i) => (
              <View key={i} style={[styles.dot, i < prog.joined && { backgroundColor: color.accent, borderColor: color.accent }]} />
            ))}
          </View>
          <Txt v="label">
            Every new player gets a {taka(WELCOME_CREDIT)} sign-up bonus for their first game. When {REFERRAL_GOAL} join from your link, you get {taka(REFERRAL_BONUS)} more.
          </Txt>
          {!prog.done && prog.joined >= REFERRAL_GOAL ? <Button compact label="Claim it" onPress={checkReferralBonus} /> : null}
        </View>
      </View>

      <InviteGate>
        <Card style={{ gap: space.md }}>
          <Txt v="headline">Send your link</Txt>
          <LinkField url={url} />
          <ShareRow url={url} text={`Book football with me on LineUp. ${taka(WELCOME_CREDIT)} off your first game:`} />
        </Card>
        <FacebookCard />
      </InviteGate>

      <Section title={`Friends on LineUp, ${friends.length}`}>
        {friends.length ? (
          <View style={styles.friends}>
            {friends.map((id) => {
              const p = players[id];
              if (!p) return null;
              return (
                <View key={id} style={styles.friend} accessible accessibilityLabel={`${p.name}, @${p.handle.replace(/^@/, '')}`}>
                  <Avatar name={p.name} sizePx={48} kit={p.kit} />
                  <Txt v="caption" tint={color.ink} numberOfLines={1} style={{ fontFamily: font.bodySemi }}>
                    @{p.handle.replace(/^@/, '')}
                  </Txt>
                </View>
              );
            })}
          </View>
        ) : (
          <Txt v="dim">Friends who join from your link, play in your games or connect on Facebook show up here.</Txt>
        )}
        <Button kind="secondary" icon="soccer-field" label="Book a game with them" onPress={() => router.push('/book')} />
      </Section>

      <Section title="Credit">
        <View style={{ gap: space.xs }}>
          {[...credits].sort((a, b) => b.at - a.at).map((c) => (
            <View key={c.id} style={styles.line}>
              <View style={[styles.lineIcon, c.amount > 0 && { backgroundColor: color.accentSoft }]}>
                <Icon name={creditIcon[c.kind]} size={16} tint={c.amount > 0 ? color.accent : color.inkDim} />
              </View>
              <Txt v="label" tint={color.ink} style={{ flex: 1 }} numberOfLines={2}>
                {c.title}
              </Txt>
              <Txt v="label" tint={c.amount > 0 ? color.go : color.ink} style={{ fontFamily: font.bodySemi, fontVariant: ['tabular-nums'] }}>
                {c.amount > 0 ? '+' : '−'}
                {taka(Math.abs(c.amount))}
              </Txt>
            </View>
          ))}
        </View>
        <Txt v="caption">Credit comes off your share when you pay. The turf still gets the full share; LineUp covers the difference.</Txt>
      </Section>
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    hero: { flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.lg, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    amount: { width: 112, minHeight: 112, borderRadius: radius.card, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center', padding: space.sm },
    big: { fontFamily: font.display, fontSize: 36, lineHeight: 40 },
    dots: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: color.lineStrong },
    friends: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
    friend: { width: 72, alignItems: 'center', gap: 4 },
    line: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
    lineIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  }),
);
