// components/sync/brand-clash-sheet.tsx
//
// Asked once, on the first sync on a phone (lib/sync/brand.ts), when this phone
// and the web studio both have a brand and they differ: which to keep for the
// reels on both. Each side shows its avatar, @handle, line, colours and call to
// action. The
// other one stays saved on the phone. Closing it asks again next time.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { SheetGrabber } from '@/components/cs/layout';
import { SheetModal } from '@/components/cs/sheet-modal';
import { Avatar } from '@/components/hand/reel-overlay';
import { DEFAULT_SECONDARY, type CreatorProfile } from '@/lib/hand/creator';
import { resolveBrandClash, useBrandClash } from '@/lib/sync/brand';
import { t as tr } from '@/lib/i18n';

export function BrandClashSheet() {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const clash = useBrandClash();
    const [closed, setClosed] = useState(false);
    const [busy, setBusy] = useState<'phone' | 'web' | null>(null);

    useEffect(() => { if (clash) setClosed(false); }, [clash]);

    const keep = (which: 'phone' | 'web') => {
        setBusy(which);
        void resolveBrandClash(which).catch((e) => console.warn('[sync] brand choice', e)).finally(() => setBusy(null));
    };

    const side = (label: string, p: CreatorProfile) => (
        <View style={s.side}>
            <Text style={[t.labelS, { color: c.textTertiary }]}>{label}</Text>
            <Avatar uri={p.avatar} handle={p.handle} size={48} />
            <Text style={t.labelL} numberOfLines={1}>@{p.handle}</Text>
            {p.platforms ? <Text style={[t.bodyS, { color: c.textSecondary }]} numberOfLines={1}>{p.platforms}</Text> : null}
            <View style={s.swatches}>
                {[p.primary ?? c.accent, p.secondary ?? DEFAULT_SECONDARY].map((col, i) => <View key={i} style={[s.swatch, { backgroundColor: col }]} />)}
            </View>
            {p.cta ? <Text style={[t.bodyS, { color: c.textSecondary, textAlign: 'center' }]} numberOfLines={2}>{p.cta}</Text> : null}
        </View>
    );

    return (
        <SheetModal visible={!!clash && !closed} onClose={() => setClosed(true)}>
            <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
                <SheetGrabber />
                {clash ? (
                    <View style={{ gap: 20, paddingTop: 6 }}>
                        <View style={{ gap: 6 }}>
                            <Text style={t.titleL}>{tr.hand.creator.clashTitle}</Text>
                            <Text style={[t.bodyS, { color: c.textSecondary }]}>{tr.hand.creator.clashBody}</Text>
                        </View>
                        <View style={s.sides}>
                            {side(tr.hand.creator.clashPhone, clash.phone)}
                            {side(tr.hand.creator.clashWeb, clash.web)}
                        </View>
                        <View style={{ gap: 10 }}>
                            <Button label={tr.hand.creator.keepPhone} loading={busy === 'phone'} disabled={!!busy} onPress={() => keep('phone')} />
                            <Button label={tr.hand.creator.keepWeb} variant="secondary" loading={busy === 'web'} disabled={!!busy} onPress={() => keep('web')} />
                        </View>
                    </View>
                ) : null}
            </View>
        </SheetModal>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: {
        maxHeight: '92%', backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 20,
    },
    sides: { flexDirection: 'row', gap: 12 },
    side: {
        flex: 1, alignItems: 'center', gap: 8, padding: 16,
        backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderSubtle,
    },
    swatches: { flexDirection: 'row', gap: 6, marginTop: 2 },
    swatch: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: c.borderSubtle },
});
