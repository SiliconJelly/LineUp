import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { PaySheet } from '@/components/pay';
import { Button, Card, Chip, Field, goBack, Icon, List, ListRow, Pill, Screen, taka, tap, Txt } from '@/components/ui';
import { metres } from '@/data/nearby';
import { useHere } from '@/hooks/useHere';
import { MACHINE_LINK } from '@/iot/protocol';
import { parseBanglaQR, turfQr, type ScannedQr } from '@/payments/banglaqr';
import { useLineUp } from '@/store/useLineUp';
import { color, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

/** Scan the Bangla QR on a turf's desk and pay from your balance or through SSLCommerz. */
export default function Scan() {
  const [permission, requestPermission] = useCameraPermissions();
  const here = useHere();
  const turfs = useLineUp((s) => s.turfs);
  const toast = useLineUp((s) => s.showToast);
  const [scanned, setScanned] = useState<ScannedQr | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState(false);

  const read = (data: string) => {
    if (scanned) return;
    // A LineUp machine's sticker: open the machine.
    const vm = data.match(MACHINE_LINK)?.[1];
    if (vm) {
      tap('success');
      router.replace({ pathname: '/vend/[machineId]', params: { machineId: vm } });
      return;
    }
    const q = parseBanglaQR(data);
    if (!q) {
      setProblem('That isn’t a Bangla QR payment code or a LineUp machine. Try the one on the turf desk.');
      return;
    }
    if (!q.taka) {
      setProblem('This code asks for a currency other than taka.');
      return;
    }
    tap('success');
    setProblem(null);
    setScanned(q);
    setAmount(q.amount ? String(q.amount) : '');
  };

  const nearest = Object.values(turfs)
    .sort((a, b) => metres(here.coords, a.coords) - metres(here.coords, b.coords))
    .slice(0, 3);
  const value = Number(amount);
  const valid = Number.isFinite(value) && value >= 10;

  if (scanned) {
    return (
      <Screen
        back
        title="Pay"
        footer={
          <Button
            icon="lock-outline"
            label={valid ? `Pay ${taka(value)}` : 'Enter an amount'}
            disabled={!valid}
            style={{ flex: 1 }}
            onPress={() => setPaying(true)}
          />
        }>
        <Card style={styles.merchant}>
          <View style={styles.storeIcon}>
            <Icon name="storefront-outline" tint={color.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="headline">{scanned.merchantName}</Txt>
            <Txt v="label">{scanned.city || 'Bangladesh'}</Txt>
          </View>
          <Pill label="Bangla QR" icon="qrcode" tone="go" />
        </Card>
        {scanned.amount ? (
          <View style={{ alignItems: 'center', gap: space.xs }}>
            <Txt v="label">Amount set by the turf</Txt>
            <Txt v="score">{taka(scanned.amount)}</Txt>
            {scanned.reference ? <Txt v="caption">Reference {scanned.reference}</Txt> : null}
          </View>
        ) : (
          <View style={{ gap: space.sm }}>
            <Field label="Amount" helper="What the desk asked for, in taka." keyboardType="number-pad" inputMode="numeric" value={amount} onChangeText={(t) => setAmount(t.replace(/[^\d]/g, ''))} placeholder="e.g. 320" />
            <View style={styles.wrap}>
              {[200, 320, 500, 1000].map((a) => (
                <Chip key={a} label={taka(a)} active={value === a} onPress={() => setAmount(String(a))} />
              ))}
            </View>
          </View>
        )}
        <Button kind="ghost" label="Scan a different code" onPress={() => setScanned(null)} />
        <PaySheet
          open={paying}
          onClose={() => {
            setPaying(false);
            if (paid) goBack();
          }}
          amount={valid ? value : 0}
          title={`${scanned.merchantName}, paid by Bangla QR`}
          kind="qr"
          orderId={scanned.reference}
          // Turf desk codes carry LINEUP-<turf id> as the merchant account.
          order={{ purpose: 'desk', ref: scanned.account?.replace(/^LINEUP-/, '').toLowerCase() }}
          onPaid={() => {
            setPaid(true);
            toast(`Paid ${taka(value)} to ${scanned.merchantName}`);
          }}
        />
      </Screen>
    );
  }

  const cameraReady = permission?.granted;
  return (
    <Screen back title="Scan to pay" subtitle="Point your camera at the Bangla QR on the turf desk.">
      <View style={styles.viewfinder}>
        {cameraReady ? (
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(r) => read(r.data)} />
        ) : (
          <View style={styles.ask}>
            <Icon name="camera-outline" size={36} tint={color.inkDim} />
            <Txt v="dim" style={{ textAlign: 'center', maxWidth: 260 }}>
              {permission && !permission.canAskAgain
                ? 'Camera access is off for LineUp. Turn it on in Settings to scan.'
                : 'LineUp needs your camera to read the code. Nothing is recorded.'}
            </Txt>
            {permission?.canAskAgain !== false ? <Button compact label="Allow camera" onPress={requestPermission} /> : null}
          </View>
        )}
        {/* Corner brackets */}
        {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
          <View key={c} pointerEvents="none" style={[styles.corner, styles[c]]} />
        ))}
      </View>
      {problem ? (
        <Txt v="label" tint={color.live} accessibilityRole="alert">
          {problem}
        </Txt>
      ) : null}

      <View style={{ gap: space.sm }}>
        <Txt v="headline">{Platform.OS === 'web' ? 'No camera here? Try a turf’s desk code' : 'Not at the turf? Try a desk code'}</Txt>
        <Txt v="label">These are the codes printed at turfs near you, for testing.</Txt>
        <List>
          {nearest.map((t) => (
            <ListRow key={t.id} left={<Icon name="qrcode" tint={color.accent} />} title={t.name} subtitle={t.area} label={`Use ${t.name}'s desk code`} onPress={() => read(turfQr(t))} />
          ))}
        </List>
      </View>
      <Button kind="ghost" label="Show my pass instead" onPress={() => router.replace('/pass')} />
    </Screen>
  );
}

const B = 28;
const styles = themed(() => StyleSheet.create({
  viewfinder: { aspectRatio: 1, borderRadius: radius.card, overflow: 'hidden', backgroundColor: color.board, borderWidth: 1, borderColor: color.line },
  ask: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg },
  corner: { position: 'absolute', width: B, height: B, borderColor: color.accent },
  tl: { top: 16, left: 16, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 10 },
  tr: { top: 16, right: 16, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 10 },
  bl: { bottom: 16, left: 16, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 10 },
  br: { bottom: 16, right: 16, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 10 },
  merchant: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  storeIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
