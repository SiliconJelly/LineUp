import { router } from 'expo-router';

import { Avatar, Button, Empty, firstName, List, ListRow, Pill, Screen, Txt } from '@/components/ui';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, font, space } from '@/theme/tokens';

export default function Messages() {
  const chats = useLineUp((s) => s.chats);
  const blocked = useLineUp((s) => s.blocked);
  const players = useLineUp((s) => s.players);
  const teams = useLineUp((s) => s.teams);
  const connections = useLineUp((s) => s.connections);
  const openChatWith = useLineUp((s) => s.openChatWith);
  const pending = Object.entries(connections).filter(([, v]) => v === 'pending');
  const fresh = Object.entries(connections)
    .filter(([, v]) => v === 'connected')
    .map(([id]) => id)
    .filter((id) => !Object.values(chats).some((c) => c.withId === id));
  const list = Object.values(chats)
    .filter((c) => !(c.kind === 'dm' && blocked.includes(c.withId)))
    .sort((a, b) => (b.messages.at(-1)?.at ?? 0) - (a.messages.at(-1)?.at ?? 0));

  return (
    <Screen back title="Messages">
      {pending.length ? <Txt v="label">Waiting on {pending.map(([id]) => firstName(players[id]?.name)).join(', ')}</Txt> : null}
      {!list.length && !fresh.length ? (
        <Empty
          icon="message-text-outline"
          title="No messages yet"
          body="Connect with players near you, or ask a team with space if you can join."
          action={<Button kind="secondary" label="Find players" onPress={() => router.back()} />}
        />
      ) : (
        <List inset={space.lg + 44 + space.md}>
          {fresh.map((id) => (
            <ListRow
              key={id}
              left={<Avatar name={players[id].name} sizePx={44} />}
              title={players[id].name}
              subtitle={
                <Txt v="label" tint={color.accent}>
                  New connection. Say hello
                </Txt>
              }
              label={`Start a chat with ${players[id].name}`}
              onPress={() => router.push({ pathname: '/chat/[id]', params: { id: openChatWith(id) } })}
            />
          ))}
          {list.map((c) => {
            const name = c.kind === 'dm' ? players[c.withId]?.name : teams[c.withId]?.name;
            const last = c.messages.at(-1);
            return (
              <ListRow
                key={c.id}
                left={<Avatar name={name ?? '?'} sizePx={44} kit={c.kind === 'team' ? teams[c.withId]?.kit : undefined} />}
                title={name ?? ''}
                subtitle={
                  <Txt v={c.unread ? 'body' : 'label'} numberOfLines={1} style={c.unread ? { fontFamily: font.bodyMedium } : undefined}>
                    {last ? (last.fromId === ME_ID ? 'You: ' : '') + last.text : 'Say hello'}
                  </Txt>
                }
                right={c.unread ? <Pill label={String(c.unread)} tone="live" /> : undefined}
                chevron={false}
                label={`${name}. ${c.unread ? `${c.unread} unread. ` : ''}${last ? `Last message: ${last.text}` : ''}`}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: c.id } })}
              />
            );
          })}
        </List>
      )}
    </Screen>
  );
}
