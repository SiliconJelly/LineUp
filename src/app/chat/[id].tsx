import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SafetySheet } from '@/components/safety';
import { Avatar, goBack, IconButton, Txt } from '@/components/ui';
import { realtime } from '@/realtime';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, font, radius, size, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

const quick = ['On my way', 'Running 10 min late', 'Sent my share on bKash', 'Who’s bringing the ball?'];

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const chat = useLineUp((s) => s.chats[id]);
  const players = useLineUp((s) => s.players);
  const teams = useLineUp((s) => s.teams);
  const send = useLineUp((s) => s.sendMessage);
  const markRead = useLineUp((s) => s.markRead);
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [safety, setSafety] = useState(false);
  const blockedIds = useLineUp((s) => s.blocked);
  const blocked = !!chat && chat.kind === 'dm' && blockedIds.includes(chat.withId);
  const scroll = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    markRead(id);
  }, [id, chat?.messages.length, markRead]);

  if (!chat) return null;
  const title = chat.kind === 'dm' ? players[chat.withId]?.name : teams[chat.withId]?.name;

  const submit = (body: string) => {
    const t = body.trim();
    if (!t) return;
    send(chat.id, t);
    realtime.publish({ kind: 'chat.message', chatId: chat.id, fromId: ME_ID, text: t });
    setText('');
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + space.xs }]}>
        <IconButton icon="arrow-left" label="Back" onPress={goBack} />
        <Avatar name={title ?? '?'} sizePx={36} kit={chat.kind === 'team' ? teams[chat.withId]?.kit : undefined} />
        <View style={{ flex: 1 }}>
          <Txt v="headline" numberOfLines={1} accessibilityRole="header">{title}</Txt>
          <Txt v="caption">{chat.kind === 'team' ? `${teams[chat.withId]?.memberIds.length} members` : players[chat.withId]?.area}</Txt>
        </View>
        {chat.kind === 'dm' ? <IconButton icon="dots-horizontal" label={`Report or block ${title ?? ''}`} onPress={() => setSafety(true)} /> : null}
      </View>
      {chat.kind === 'dm' ? (
        <SafetySheet open={safety} onClose={() => setSafety(false)} playerId={chat.withId} name={title ?? 'this player'} kind="message" refId={chat.id} />
      ) : null}

      <ScrollView
        ref={scroll}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
        {chat.messages.length === 0 ? (
          <Txt v="dim" style={{ textAlign: 'center', marginTop: space.xxl }}>
            You’re connected. Suggest a time and a turf to get the first game on.
          </Txt>
        ) : null}
        {chat.messages.filter((m) => !blockedIds.includes(m.fromId)).map((m, i) => {
          const mine = m.fromId === ME_ID;
          const showName = !mine && chat.kind === 'team' && chat.messages[i - 1]?.fromId !== m.fromId;
          return (
            <View key={m.id} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
              {showName ? <Txt v="caption" style={{ marginLeft: space.sm }}>{players[m.fromId]?.name}</Txt> : null}
              <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                <Txt v="body" tint={mine ? color.onAccent : color.ink}>{m.text}</Txt>
              </View>
              <Txt v="caption" style={{ marginHorizontal: space.sm, fontSize: 11 }}>
                {new Date(m.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </Txt>
            </View>
          );
        })}
      </ScrollView>

      {blocked ? (
        <View style={[styles.composer, { paddingBottom: insets.bottom + space.md, paddingTop: space.md }]}>
          <Txt v="dim" style={{ flex: 1, textAlign: 'center' }}>
            You blocked {title}. You won’t get messages from them.
          </Txt>
        </View>
      ) : (
      <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm }} style={{ flexGrow: 0 }}>
        {quick.map((q) => (
          <Txt
            key={q}
            v="label"
            accessibilityRole="button"
            onPress={() => submit(q)}
            style={styles.quick}>
            {q}
          </Txt>
        ))}
      </ScrollView>
      <View style={[styles.composer, { paddingBottom: insets.bottom + space.sm }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Message"
          placeholderTextColor={color.inkFaint}
          accessibilityLabel="Message"
          style={styles.input}
          onSubmitEditing={() => submit(text)}
          returnKeyType="send"
        />
        <IconButton icon="send" label="Send message" tint={text.trim() ? color.accent : color.inkFaint} onPress={() => submit(text)} />
      </View>
      </>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, paddingBottom: space.sm, backgroundColor: color.surface, borderBottomWidth: 1, borderBottomColor: color.line },
  bubble: { maxWidth: '80%', paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 18 },
  mine: { backgroundColor: color.accent, borderBottomRightRadius: 6 },
  theirs: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderBottomLeftRadius: 6 },
  quick: { borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.sm, color: color.ink, overflow: 'hidden' },
  composer: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.line },
  input: { flex: 1, minHeight: 44, borderRadius: radius.pill, backgroundColor: color.surfaceAlt, paddingHorizontal: space.lg, color: color.ink, fontFamily: font.body, fontSize: size.body },
}));
