// components/live/profile-button.tsx
//
// The avatar at the top right of Live, which opens Profile (app/profile.tsx):
// the creator avatar from "Your brand" when there is one, otherwise the
// account's initials on the violet gradient.

import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_USER_EMAIL } from '@/services/screenshot-fixtures';
import { useCreator } from '@/lib/hand/creator';
import { Avatar } from '@/components/hand/reel-overlay';
import { useTheme } from '@/hooks/use-theme';
import { t } from '@/lib/i18n';

/** The signed-in account's email; the demo one in screenshot builds. */
export function useAccountEmail(): string | null {
    const [email, setEmail] = useState<string | null>(SCREENSHOT_MODE ? DEMO_USER_EMAIL : null);
    useEffect(() => {
        if (SCREENSHOT_MODE) return;
        void supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
    }, []);
    return email;
}

/** The longest username Profile takes. */
export const USERNAME_MAX = 30;

/** A username as stored: trimmed, inner runs of spaces as one, at most USERNAME_MAX characters; null when nothing is left. */
export function cleanUsername(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const s = raw.trim().replace(/\s+/g, ' ').slice(0, USERNAME_MAX).trim();
    return s || null;
}

/**
 * The username the user set in Profile (the account's user_metadata.username),
 * or null when there is none. Follows a change at once: saving it updates the
 * session, which every screen using this hears.
 */
export function useAccountUsername(): string | null {
    const [name, setName] = useState<string | null>(null);
    useEffect(() => {
        if (SCREENSHOT_MODE) return;
        void supabase.auth.getUser().then(({ data }) => setName(cleanUsername(data.user?.user_metadata?.username)));
        const { data } = supabase.auth.onAuthStateChange((_event, session) => setName(cleanUsername(session?.user.user_metadata?.username)));
        return () => data.subscription.unsubscribe();
    }, []);
    return name;
}

/** Saves the username to the account; null or blank removes it. Throws when the server says no. */
export async function saveUsername(raw: string | null): Promise<void> {
    const { error } = await supabase.auth.updateUser({ data: { username: cleanUsername(raw) } });
    if (error) throw error;
}

export const initialsOf = (email: string | null) => (email ? email.slice(0, 2).toUpperCase() : '');

export function GradientAvatar({ email, size }: { email: string | null; size: number }) {
    return (
        <LinearGradient colors={['#8C73FF', '#4A2EC9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.round, { width: size, height: size, borderRadius: size / 2 }]}>
            <Text style={[styles.initials, { fontSize: size * 0.36 }]}>{initialsOf(email)}</Text>
        </LinearGradient>
    );
}

export function ProfileButton() {
    const router = useRouter();
    const creator = useCreator();
    const email = useAccountEmail();
    const { c } = useTheme();
    return (
        <Pressable
            onPress={() => { void Haptics.selectionAsync(); router.push('/profile' as Href); }}
            accessibilityRole="button"
            accessibilityLabel={t.events.profile}
            hitSlop={8}
            style={({ pressed }) => [styles.ring, { borderColor: c.borderStrong }, pressed && { opacity: 0.8 }]}
        >
            {creator?.avatar ? <Avatar uri={creator.avatar} handle={creator.handle} size={38} /> : <GradientAvatar email={email} size={38} />}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    ring: { borderRadius: 21, borderWidth: 1, padding: 1 },
    round: { alignItems: 'center', justifyContent: 'center' },
    initials: { color: '#FFFFFF', fontFamily: 'SchibstedGrotesk_600SemiBold' },
});
