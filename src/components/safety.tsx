import { useState } from 'react';
import { View } from 'react-native';

import { useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';

import { Button, Chip, goBack, Sheet, tap, Txt } from './ui';

const REASONS = ['Abusive or hateful', 'Spam or a scam', 'Fake profile', 'Cheating or a fake result', 'Something else'];

/**
 * Report or block a player, from their profile or a chat with them. Blocking
 * is quiet: they aren't told, and they can no longer message, invite or join you.
 */
export function SafetySheet({ open, onClose, playerId, name, kind = 'profile', refId }: { open: boolean; onClose: () => void; playerId: string; name: string; kind?: 'profile' | 'message'; refId?: string }) {
  const block = useLineUp((s) => s.blockPlayer);
  const report = useLineUp((s) => s.reportContent);
  const toast = useLineUp((s) => s.showToast);
  const blocked = useLineUp((s) => s.blocked.includes(playerId));
  const [reason, setReason] = useState<string | null>(null);
  const first = name.split(' ')[0];

  const close = () => {
    setReason(null);
    onClose();
  };

  return (
    <Sheet open={open} title={`${first}`} onClose={close}>
      <View style={{ padding: space.lg, gap: space.lg }}>
        <View style={{ gap: space.sm }}>
          <Txt v="headline">Report {first}</Txt>
          <Txt v="dim">What’s wrong? LineUp reviews every report within 24 hours. {first} isn’t told who reported them.</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {REASONS.map((r) => (
              <Chip key={r} label={r} active={reason === r} onPress={() => setReason(r)} />
            ))}
          </View>
          <Button
            kind="secondary"
            icon="flag-outline"
            label="Send report"
            disabled={!reason}
            onPress={() => {
              if (!reason) return;
              report({ kind, refId: refId ?? playerId, reason });
              tap('success');
              toast('Report sent. Thanks for keeping games fair');
              close();
            }}
          />
        </View>
        <View style={{ gap: space.sm, borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.lg }}>
          <Txt v="headline">{blocked ? `${first} is blocked` : `Block ${first}`}</Txt>
          <Txt v="dim">They can’t message you, invite you or join your games, and they won’t show up in suggestions. They aren’t told.</Txt>
          {blocked ? null : (
            <Button
              kind="danger"
              icon="account-cancel-outline"
              label={`Block ${first}`}
              onPress={() => {
                block(playerId);
                tap('success');
                toast(`${first} is blocked`);
                close();
                goBack();
              }}
            />
          )}
        </View>
      </View>
    </Sheet>
  );
}
