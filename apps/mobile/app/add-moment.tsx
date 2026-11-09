// app/add-moment.tsx
//
// Add a photo or a note to an event's timeline, from the Add sheet's grid
// (app/capture.tsx). A photo is taken or picked, then gets an optional caption;
// a note is just its text. Saved through services/moments.ts.

import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { NavBar } from '@/components/cs/layout';
import { addNoteMoment, addPhotoMoment } from '@/services/moments';
import { analytics } from '@/services/mixpanel';
import { t as i18n } from '@/lib/i18n';

const copy = i18n.chips.moment;

export default function AddMomentRoute() {
    return (
        <AppThemeProvider>
            <AddMoment />
        </AppThemeProvider>
    );
}

/**
 * The table missing (migration not applied yet) reads differently from a dropped
 * connection. Matches the server's English; any other message is shown as it came.
 */
function saveError(e: unknown): string {
    const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '';
    if (/event_moments/.test(msg) && /(does not exist|schema cache)/.test(msg)) {
        return copy.notSwitchedOn;
    }
    return msg || copy.checkConnection;
}

function AddMoment() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const { kind, eventId } = useLocalSearchParams<{ kind: 'photo' | 'note'; eventId: string }>();
    const [uri, setUri] = useState<string | null>(null);
    const [text, setText] = useState('');
    const [saving, setSaving] = useState(false);
    const photo = kind === 'photo';

    async function pick(source: 'camera' | 'library') {
        void Haptics.selectionAsync();
        if (source === 'camera') {
            const p = await ImagePicker.requestCameraPermissionsAsync();
            if (!p.granted) {
                Alert.alert(copy.cameraOffTitle, copy.cameraOffBody);
                return;
            }
        }
        const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.75, exif: false };
        const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
        if (!res.canceled && res.assets[0]) setUri(res.assets[0].uri);
    }

    async function save() {
        if (saving || !eventId) return;
        setSaving(true);
        try {
            if (photo) await addPhotoMoment(eventId, uri!, text);
            else await addNoteMoment(eventId, text);
            analytics.track('moment_added', { event_id: eventId, kind });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.back();
        } catch (e) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert(photo ? copy.photoFailed : copy.noteFailed, saveError(e));
            setSaving(false);
        }
    }

    const canSave = photo ? !!uri : text.trim().length > 0;

    return (
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.canvas }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <NavBar title={photo ? copy.photoTitle : copy.noteTitle} onBack={() => router.back()} backIcon="close" style={{ marginTop: Platform.OS === 'ios' ? 8 : insets.top }} />
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                {photo ? (
                    uri ? (
                        <Pressable onPress={() => void pick('library')} accessibilityLabel={copy.chooseAnother}>
                            <Image source={{ uri }} style={[styles.preview, { backgroundColor: c.raised }]} resizeMode="cover" />
                        </Pressable>
                    ) : (
                        <View style={styles.sources}>
                            <Source icon="camera" label={copy.takePhoto} onPress={() => void pick('camera')} />
                            <Source icon="image" label={copy.fromLibrary} onPress={() => void pick('library')} />
                        </View>
                    )
                ) : null}
                {!photo || uri ? (
                    <TextInput
                        value={text}
                        onChangeText={setText}
                        placeholder={photo ? copy.captionPlaceholder : copy.notePlaceholder}
                        placeholderTextColor={c.textTertiary}
                        multiline
                        autoFocus={!photo}
                        maxLength={600}
                        style={[t.bodyL, styles.input, { color: c.text, backgroundColor: c.surface, minHeight: photo ? 56 : 160 }]}
                    />
                ) : null}
            </ScrollView>
            <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                <Button
                    label={saving ? i18n.chips.saving : photo ? copy.addPhoto : copy.addNote}
                    iconNode={saving ? <ActivityIndicator color={c.onAccent} /> : undefined}
                    onPress={() => void save()}
                    disabled={!canSave || saving}
                />
            </View>
        </KeyboardAvoidingView>
    );
}

function Source({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
    const { c, t } = useTheme();
    return (
        <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.source, { backgroundColor: c.surface }, pressed && { opacity: 0.85 }]}>
            <View style={[styles.sourceIcon, { backgroundColor: c.accentSoft }]}><Icon name={icon} size={22} color={c.accentInk} /></View>
            <Text style={t.labelL}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    content: { padding: 20, gap: 14 },
    preview: { width: '100%', aspectRatio: 4 / 5, borderRadius: 24 },
    sources: { flexDirection: 'row', gap: 10 },
    source: { flex: 1, height: 140, borderRadius: 22, padding: 16, justifyContent: 'space-between' },
    sourceIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    input: { borderRadius: 18, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, textAlignVertical: 'top' },
    bar: { paddingHorizontal: 20, paddingTop: 12 },
});
