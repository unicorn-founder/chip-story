// components/cs/segmented.tsx
//
// The segmented control from the v2 Figma (Stats | Timeline on Live and Event
// detail, System | Light | Dark on Profile): a filled track with the selected
// segment raised on a thumb. A segment can carry a count after its label.

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/hooks/use-theme';

export function Segmented<K extends string>({ options, value, onChange, style }: {
    options: { key: K; label: string; count?: number }[];
    value: K;
    onChange: (key: K) => void;
    style?: StyleProp<ViewStyle>;
}) {
    const { c, t } = useTheme();
    return (
        <View style={[styles.track, { backgroundColor: c.segmentTrack }, style]} accessibilityRole="tablist">
            {options.map((o) => {
                const on = o.key === value;
                return (
                    <Pressable
                        key={o.key}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: on }}
                        onPress={() => {
                            if (on) return;
                            void Haptics.selectionAsync();
                            onChange(o.key);
                        }}
                        style={[styles.segment, on && [styles.thumb, { backgroundColor: c.segmentThumb }]]}
                    >
                        <Text style={[t.labelM, { color: on ? c.text : c.textTertiary }]}>{o.label}</Text>
                        {o.count ? <Text style={[t.numS, { color: c.textTertiary }]}>{o.count}</Text> : null}
                    </Pressable>
                );
            })}
        </View>
    );
}

/** A scrolling row of filter pills; the selected one is inverted (text colour fill). */
export function FilterPills<K extends string>({ options, value, onChange, style }: {
    options: { key: K; label: string }[];
    value: K;
    onChange: (key: K) => void;
    style?: StyleProp<ViewStyle>;
}) {
    const { c, t } = useTheme();
    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.pills, style]}>
            {options.map((o) => {
                const on = o.key === value;
                return (
                    <Pressable
                        key={o.key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        onPress={() => { void Haptics.selectionAsync(); onChange(o.key); }}
                        style={({ pressed }) => [styles.pill, { backgroundColor: on ? c.text : c.surface }, pressed && { opacity: 0.8 }]}
                    >
                        <Text style={[t.labelS, { color: on ? c.canvas : c.textSecondary }]}>{o.label}</Text>
                    </Pressable>
                );
            })}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    pills: { gap: 8, paddingHorizontal: 20 },
    pill: { height: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: 'center' },
    track: { flexDirection: 'row', height: 40, padding: 3, borderRadius: 13, gap: 2 },
    segment: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 10 },
    thumb: { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
});
