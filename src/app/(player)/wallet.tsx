import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import {
  JoinTile,
  MembershipCard,
  RoundActions,
  useKit,
} from "@/components/actions";
import { Floodlight } from "@/components/glow";
import { methodIcons, PaySheet } from "@/components/pay";
import {
  Empty,
  Icon,
  IconButton,
  List,
  ListRow,
  Screen,
  Section,
  taka,
  Txt,
  type IconName,
} from "@/components/ui";
import type { WalletTxn } from "@/data/types";
import { useNow } from "@/hooks/useNow";
import { ME_ID, useTurfy, walletBalance } from "@/store/useTurfy";
import { color, font, space } from "@/theme/tokens";

const kindIcon: Record<WalletTxn["kind"], IconName> = {
  topup: "arrow-bottom-left",
  booking: "soccer-field",
  membership: "card-account-details-outline",
  entry: "trophy-outline",
  qr: "qrcode-scan",
  prize: "trophy-award",
  split: "account-multiple-outline",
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
  const kit = useKit();
  const now = useNow(60_000);
  const balance = useTurfy(walletBalance);
  const txns = useTurfy((s) => s.walletTxns);
  const members = useTurfy((s) => s.members);
  const turfs = useTurfy((s) => s.turfs);
  const plans = useTurfy((s) => s.plans);
  const [topUp, setTopUp] = useState(false);

  const mine = Object.values(members)
    .filter((m) => m.playerId === ME_ID)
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
  const [whole, paisa] = balance
    .toLocaleString("en-IN", { minimumFractionDigits: 2 })
    .split(".");

  return (
    <Screen>
      <View style={styles.head}>
        <Txt v="largeTitle" accessibilityRole="header" style={{ flex: 1 }}>
          Wallet
        </Txt>
        <IconButton
          icon="qrcode"
          label="My Turfy pass"
          filled
          onPress={() => router.push("/pass")}
        />
      </View>

      <View style={styles.hero}>
        <Floodlight
          tint={kit}
          strength={0.5}
          cx={0.5}
          cy={0.5}
          rx={0.75}
          ry={0.5}
        />
        <Txt v="label" tint={color.inkDim}>
          Turfy balance
        </Txt>
        <View
          style={{ flexDirection: "row", alignItems: "flex-end" }}
          accessible
          accessibilityLabel={`Balance ${taka(balance)}`}
        >
          <Txt style={styles.currency}>৳</Txt>
          <Txt style={styles.balance}>{whole}</Txt>
          <Txt style={styles.paisa}>.{paisa}</Txt>
        </View>
        <View style={styles.eps}>
          <Icon name="shield-lock-outline" size={14} tint={color.inkDim} />
          <Txt v="caption" tint={color.inkDim}>
            Payments by EPS
          </Txt>
        </View>
      </View>

      <RoundActions
        items={[
          {
            icon: "plus",
            label: "Top up",
            primary: true,
            onPress: () => setTopUp(true),
            hint: "Adds money with bKash, Nagad, card or bank",
          },
          {
            icon: "qrcode-scan",
            label: "Scan to pay",
            onPress: () => router.push("/scan"),
            hint: "Pay a turf by scanning its Bangla QR",
          },
          {
            icon: "card-account-details-outline",
            label: "Memberships",
            onPress: () => router.push("/memberships"),
          },
          {
            icon: "qrcode",
            label: "My pass",
            onPress: () => router.push("/pass"),
          },
        ]}
      />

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
                    subtitle={`${t.method}, ${time(t.at)}${t.ref ? `. Ref ${t.ref}` : ""}`}
                    right={
                      <Txt
                        v="headline"
                        tint={t.amount > 0 ? color.go : color.ink}
                        style={{ fontFamily: font.display, fontSize: 20 }}
                      >
                        {t.amount > 0 ? "+" : "−"}
                        {taka(Math.abs(t.amount))}
                      </Txt>
                    }
                    chevron={false}
                    label={`${t.title}. ${t.amount > 0 ? "In" : "Out"} ${taka(Math.abs(t.amount))} by ${t.method}, ${g.day} at ${time(t.at)}`}
                  />
                ))}
              </List>
            </View>
          ))
        ) : (
          <Empty
            icon="wallet-outline"
            title="Nothing here yet"
            body="Top up with bKash, Nagad, card or bank, then pay for games, memberships and cups in one tap."
          />
        )}
      </Section>

      <PaySheet
        open={topUp}
        onClose={() => setTopUp(false)}
        amount={1000}
        amountOptions={[500, 1000, 2000, 5000]}
        title="Turfy wallet top up"
        kind="topup"
        onPaid={() => {}}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", marginTop: space.sm },
  hero: {
    alignItems: "center",
    gap: 2,
    paddingVertical: space.xl,
    marginHorizontal: -space.lg,
  },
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
    lineHeight: 78,
    color: color.ink,
    fontVariant: ["tabular-nums"],
  },
  paisa: {
    fontFamily: font.display,
    fontSize: 30,
    lineHeight: 62,
    color: color.inkDim,
  },
  eps: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: space.sm,
  },
  txnIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
});
