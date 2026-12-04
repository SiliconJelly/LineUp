import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { JoinTile, MembershipCard } from "@/components/actions";
import { Art } from "@/components/art";
import { Float } from "@/components/backdrop";
import { methodIcons } from "@/components/pay";
import { Tile } from "@/components/tile";
import { TopUpSheet } from "@/components/topup";
import {
  Button,
  Empty,
  Field,
  Icon,
  IconButton,
  List,
  ListRow,
  Screen,
  pts,
  Section,
  Sheet,
  taka,
  Txt,
  type IconName,
} from "@/components/ui";
import type { WalletTxn } from "@/data/types";
import { useNow } from "@/hooks/useNow";
import { ME_ID, pointsExpiringSoon, useLineUp, walletBalance } from "@/store/useLineUp";
import { color, font, space } from "@/theme/tokens";
import { themed } from '@/theme/scheme';

const kindIcon: Record<WalletTxn["kind"], IconName> = {
  topup: "arrow-bottom-left",
  booking: "soccer-field",
  membership: "card-account-details-outline",
  entry: "trophy-outline",
  qr: "qrcode-scan",
  prize: "trophy-award",
  split: "account-multiple-outline",
  shop: "shopping-outline",
  refund: "cash-refund",
  share: "account-group-outline",
  sub_split: "account-plus-outline",
  bonus: "gift-outline",
  reward: "star-outline",
  expired: "timer-sand-complete",
};

function dayGroup(at: number, now: number) {
  const d = new Date(at).setHours(0, 0, 0, 0);
  const today = new Date(now).setHours(0, 0, 0, 0);
  if (d === today) return "Today";
  if (d === today - 86_400_000) return "Yesterday";
  return new Date(at).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

const time = (at: number) =>
  new Date(at)
    .toLocaleTimeString("en-GB", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .replace(" ", "")
    .toLowerCase();

export default function Wallet() {
  const now = useNow(60_000);
  const balance = useLineUp(walletBalance);
  const txns = useLineUp((s) => s.walletTxns);
  const members = useLineUp((s) => s.members);
  const turfs = useLineUp((s) => s.turfs);
  const plans = useLineUp((s) => s.plans);
  const [topUp, setTopUp] = useState(false);
  const expiring = useLineUp((s) => pointsExpiringSoon(s, now));
  const referredBy = useLineUp((s) => s.referredBy);
  const setReferrer = useLineUp((s) => s.setReferrer);
  const toast = useLineUp((s) => s.showToast);
  const [inviting, setInviting] = useState(false);
  const [friend, setFriend] = useState("");

  const mine = Object.values(members)
    .filter((m) => m.playerId === ME_ID && turfs[m.turfId] && plans[m.planId])
    .sort((a, b) => b.paidUntil - a.paidUntil);
  const groups = [...txns]
    .sort((a, b) => b.at - a.at)
    .reduce<{ day: string; items: WalletTxn[] }[]>((acc, t) => {
      const day = dayGroup(t.at, now);
      const last = acc.at(-1);
      if (last?.day === day) last.items.push(t);
      else acc.push({ day, items: [t] });
      return acc;
    }, []);

  return (
    <Screen>
      <View style={styles.head}>
        <Txt v="largeTitle" accessibilityRole="header" style={{ flex: 1 }}>
          Points
        </Txt>
        <IconButton
          icon="qrcode"
          label="My LineUp pass"
          filled
          onPress={() => router.push("/pass")}
        />
      </View>

      <View style={styles.hero} accessible accessibilityLabel={`${pts(balance)}, worth ${taka(balance)}${expiring ? `. ${pts(expiring)} expire this month` : ""}`}>
        <Float depth={1.1} rotate={-10} style={styles.coin}>
          <Art kind="coin" size={92} />
        </Float>
        <Txt v="label" tint={color.inkDim}>
          You have
        </Txt>
        <Txt style={styles.balance}>{balance.toLocaleString("en-IN")}</Txt>
        <Txt v="label">points, worth {taka(balance)}</Txt>
        {expiring > 0 ? (
          <Txt v="label" tint={color.inkDim}>
            {pts(expiring)} expire this month
          </Txt>
        ) : null}
      </View>

      <View style={{ gap: space.md }}>
        <Tile tone="sun" art="qr" size="md" title="Buy points" caption="Show a Bangla QR and pay from bKash, Nagad, Rocket or any bank app" onPress={() => setTopUp(true)} />
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Tile tone="coral" art="qr" size="sm" title="Scan and pay" caption="At the turf desk" onPress={() => router.push("/scan")} style={{ flex: 1 }} />
          <Tile tone="ocean" art="card" size="sm" title="Memberships" caption="Your turf passes" onPress={() => router.push("/memberships")} style={{ flex: 1 }} />
        </View>
      </View>

      <Section
        title="Your memberships"
        action={
          mine.length
            ? { label: "See all", onPress: () => router.push("/memberships") }
            : undefined
        }
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: space.md, paddingRight: space.lg }}
          style={{ marginHorizontal: -space.lg, paddingLeft: space.lg }}
        >
          {mine.map((m) => (
            <MembershipCard
              key={m.id}
              member={m}
              turf={turfs[m.turfId]}
              plan={plans[m.planId]}
              now={now}
              onPress={() =>
                router.push({ pathname: "/pass", params: { member: m.id } })
              }
            />
          ))}
          <JoinTile
            width={mine.length ? 160 : 280}
            onPress={() => router.push("/memberships")}
          />
        </ScrollView>
      </Section>

      <Section title="Activity">
        {groups.length ? (
          groups.map((g) => (
            <View key={g.day} style={{ gap: space.sm }}>
              <Txt v="label">{g.day}</Txt>
              <List inset={space.lg + 40 + space.md}>
                {g.items.map((t) => (
                  <ListRow
                    key={t.id}
                    left={
                      <View
                        style={[
                          styles.txnIcon,
                          t.amount > 0 && { backgroundColor: color.goSoft },
                        ]}
                      >
                        <Icon
                          name={
                            t.kind === "topup"
                              ? methodIcons[t.method]
                              : kindIcon[t.kind]
                          }
                          size={20}
                          tint={t.amount > 0 ? color.go : color.ink}
                        />
                      </View>
                    }
                    title={t.title}
                    subtitle={`${t.method === "Wallet" ? "Points" : t.method}, ${time(t.at)}${t.ref ? `. Ref ${t.ref}` : ""}`}
                    right={
                      <Txt
                        v="headline"
                        tint={t.amount > 0 ? color.go : color.ink}
                        style={{ fontFamily: font.display, fontSize: 20 }}
                      >
                        {t.amount > 0 ? "+" : "−"}
                        {Math.abs(t.amount).toLocaleString("en-IN")}
                      </Txt>
                    }
                    chevron={false}
                    label={`${t.title}. ${t.amount > 0 ? "Added" : "Spent"} ${pts(Math.abs(t.amount))}${t.method === "Wallet" ? "" : ` by ${t.method}`}, ${g.day} at ${time(t.at)}`}
                  />
                ))}
              </List>
            </View>
          ))
        ) : (
          <Empty
            icon="wallet-outline"
            title="Nothing here yet"
            body="Buy points with any bank or wallet app by Bangla QR, then pay for games, rentals and drinks in one tap."
          />
        )}
      </Section>

      {referredBy ? null : <Button kind="ghost" label="Invited by a friend?" onPress={() => setInviting(true)} />}

      <TopUpSheet open={topUp} onClose={() => setTopUp(false)} />

      <Sheet open={inviting} title="Who invited you?" onClose={() => setInviting(false)}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Txt v="dim">
            Enter their handle before your first game. When you turn up for it, they get points.
          </Txt>
          <Field label="Their handle" value={friend} onChangeText={setFriend} placeholder="@handle" autoCapitalize="none" autoCorrect={false} maxLength={25} />
          <Button
            label="Save"
            disabled={friend.trim().replace(/^@/, "").length < 3}
            onPress={() => {
              const r = setReferrer(friend);
              if (!r.ok) return toast(r.error);
              setInviting(false);
              toast("Saved. They get points when you play your first game");
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", marginTop: space.sm },
  hero: {
    alignItems: "center",
    gap: 2,
    paddingVertical: space.lg,
  },
  coin: { marginBottom: space.sm },
  currency: {
    fontFamily: font.display,
    fontSize: 34,
    lineHeight: 64,
    color: color.inkDim,
    marginRight: 4,
  },
  balance: {
    fontFamily: font.display,
    fontSize: 72,
    lineHeight: 74,
    color: color.ink,
    fontVariant: ["tabular-nums"],
  },
  paisa: {
    fontFamily: font.display,
    fontSize: 30,
    lineHeight: 62,
    color: color.inkDim,
  },
  txnIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
}));
