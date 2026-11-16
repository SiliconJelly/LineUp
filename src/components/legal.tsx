import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { LEGAL, type LegalSection } from '@/data/legal';
import { useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';

import { Button, Card, Checkbox, goBack, Icon, List, ListRow, Screen, tap, Txt } from './ui';

const agreedOn = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * At sign-up the page ends with a tick box and a button, so reading it and
 * agreeing is one motion that takes you straight back to your number.
 */
function ConsentFooter({ doc }: { doc: 'terms' | 'privacy' }) {
  const agreedAt = useLineUp((s) => s.agreedAt);
  const agree = useLineUp((s) => s.agreeTerms);
  const [ticked, setTicked] = useState(!!agreedAt);
  if (agreedAt)
    return (
      <View style={{ flex: 1, gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Icon name="check-circle" size={18} tint={color.go} />
          <Txt v="label">You agreed on {agreedOn(agreedAt)}.</Txt>
        </View>
        <Button label="Continue" icon="arrow-right" onPress={goBack} />
      </View>
    );
  return (
    <View style={{ flex: 1, gap: space.sm }}>
      <Checkbox checked={ticked} onChange={setTicked} label="I’ve read and agree to the Terms of use and Privacy policy">
        <Txt v="label" tint={color.ink}>
          I’ve read and agree to the Terms of use and Privacy policy
        </Txt>
      </Checkbox>
      <Button
        label="Agree and continue"
        icon="arrow-right"
        disabled={!ticked}
        onPress={() => {
          agree(true);
          tap('success');
          goBack();
        }}
      />
      <Txt v="caption" style={{ textAlign: 'center' }}>
        {'Also read the '}
        <Txt
          v="caption"
          tint={color.accent}
          accessibilityRole="link"
          onPress={() => router.replace({ pathname: doc === 'terms' ? '/privacy' : '/terms', params: { consent: '1' } })}
          style={{ textDecorationLine: 'underline' }}>
          {doc === 'terms' ? 'Privacy policy' : 'Terms of use'}
        </Txt>
      </Txt>
    </View>
  );
}

/** A policy page: plain sections, readable line lengths, nothing else on screen. */
export function LegalPage({ title, sections, doc }: { title: string; sections: LegalSection[]; doc: 'terms' | 'privacy' }) {
  const { consent } = useLocalSearchParams<{ consent?: string }>();
  const signedIn = useLineUp((s) => !!s.session);
  const asking = consent === '1' && !signedIn;
  return (
    <Screen back title={title} subtitle={`Updated ${LEGAL.updated}`} glow={0.6} footer={asking ? <ConsentFooter doc={doc} /> : undefined}>
      <Card style={{ gap: space.xl, maxWidth: 640 }}>
        {sections.map((s) => (
          <View key={s.heading} style={{ gap: space.sm }}>
            <Txt v="headline" accessibilityRole="header">
              {s.heading}
            </Txt>
            {s.body.map((p) => (
              <Txt key={p} v="body" style={{ lineHeight: 24 }}>
                {p}
              </Txt>
            ))}
          </View>
        ))}
      </Card>
      {asking ? <View style={{ height: 120 }} /> : null}
    </Screen>
  );
}

/** Privacy and terms, for every settings screen. */
export function LegalLinks() {
  return (
    <List>
      <ListRow left={<Icon name="shield-lock-outline" tint={color.accent} />} title="Privacy policy" onPress={() => router.push('/privacy')} />
      <ListRow left={<Icon name="file-document-outline" tint={color.accent} />} title="Terms of use" onPress={() => router.push('/terms')} />
    </List>
  );
}
