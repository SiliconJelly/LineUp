import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Avatar, Button, Empty, Icon, List, ListRow, Pill, Screen, Segmented, Txt } from '@/components/ui';
import { daysLabel, memberStatus, statusCopy, type MemberStatus } from '@/data/business';
import { useNow } from '@/hooks/useNow';
import { useOwner } from '@/hooks/useOwner';
import { color, font, radius, size, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

type Filter = 'all' | MemberStatus;
const rank: Record<MemberStatus, number> = { overdue: 0, due: 1, active: 2 };

export default function Members() {
  const { members, planById, turfId } = useOwner();
  const now = useNow(60_000);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const count = (f: MemberStatus) => members.filter((m) => memberStatus(m, now) === f).length;
  const list = members
    .filter((m) => filter === 'all' || memberStatus(m, now) === filter)
    .filter((m) => !q.trim() || m.name.toLowerCase().includes(q.trim().toLowerCase()) || m.phone.replace(/\D/g, '').includes(q.replace(/\D/g, '') || '#'))
    .sort((a, b) => rank[memberStatus(a, now)] - rank[memberStatus(b, now)] || a.paidUntil - b.paidUntil);

  return (
    <Screen
      title="Members"
      subtitle={`${members.length} people, sorted by who needs a nudge`}
      footer={
        <Button icon="account-plus-outline" label="Add a member" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/join/[turfId]', params: { turfId, desk: '1' } })} />
      }>
      <View style={styles.search}>
        <Icon name="magnify" size={20} tint={color.inkFaint} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search by name or phone"
          placeholderTextColor={color.inkFaint}
          accessibilityLabel="Search members"
          style={styles.searchInput}
        />
      </View>
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'due', label: `Due ${count('due')}` },
          { value: 'overdue', label: `Overdue ${count('overdue')}` },
        ]}
      />
      {list.length === 0 ? (
        <Empty icon="account-search-outline" title="Nobody here" body={q ? 'No member matches that search.' : 'Everyone in this group is paid up.'} />
      ) : (
        <List inset={space.lg + 40 + space.md}>
          {list.map((m) => {
            const st = memberStatus(m, now);
            const plan = planById[m.planId];
            return (
              <ListRow
                key={m.id}
                left={<Avatar name={m.name} sizePx={40} />}
                title={m.name}
                subtitle={st === 'active' ? `${plan?.name}, ${m.gamesThisMonth} games this month` : `${plan?.name}, ${st === 'overdue' ? 'ran out' : 'runs out'} ${daysLabel(m.paidUntil, now)}`}
                right={<Pill label={statusCopy[st].label} tone={statusCopy[st].tone} />}
                label={`${m.name}. ${statusCopy[st].label}. ${plan?.name}.`}
                onPress={() => router.push({ pathname: '/member/[id]', params: { id: m.id } })}
              />
            );
          })}
        </List>
      )}
      <Txt v="caption">Members who pay on the sign-up page are added and marked paid automatically.</Txt>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
  },
  searchInput: { flex: 1, minHeight: 46, fontFamily: font.body, fontSize: size.body, color: color.ink },
}));
