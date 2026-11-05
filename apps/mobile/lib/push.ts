// lib/push.ts
//
// This device's Expo push token, registered for the signed-in user (table
// push_tokens on the App project, via register_push_token) once notifications
// are allowed. With it, the server tells the user their hand reel is read even
// after iOS has suspended or closed the app (apps/backend lib/push.ts); a read
// asks for that with `notify` (lib/hand/read.ts).
//
// Needs the EAS project id in app.json (extra.eas.projectId, written by
// `eas init`) and the APNs key on the Expo project; without them nothing is
// registered and reads fall back to the local notification, which only fires
// while the app is still alive in the background. The id is read from
// app.json itself as well: a native build embeds the config it was built with,
// so one built before `eas init` doesn't have it.

import * as Notifications from 'expo-notifications';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { supabase } from '@/services/supabase';
import appJson from '@/app.json';

/** The token registered for the current session, or null. */
let registered: string | null = null;
let running: Promise<boolean> | null = null;
let warned = false;

function projectId(): string | null {
    const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
    return Constants.easConfig?.projectId ?? extra?.eas?.projectId ?? appJson.expo.extra?.eas?.projectId ?? null;
}

/**
 * Registers this device for pushes when notifications are allowed. Never asks
 * for permission itself (askToNotify in lib/hand/read.ts does, at the moment it
 * makes sense). Resolves to whether the device can now receive them.
 */
export function registerPush(): Promise<boolean> {
    running ??= (async () => {
        try {
            const { granted } = await Notifications.getPermissionsAsync();
            if (!granted) return false;
            const id = projectId();
            if (!id) {
                if (__DEV__ && !warned) { warned = true; console.warn('[push] no EAS project id in app.json (run `eas init`): push notifications are off'); }
                return false;
            }
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return false;
            // A phone's build says which APNs environment it uses (its provisioning profile);
            // a simulator build has no profile, but always gets sandbox tokens.
            const simulator = Platform.OS === 'ios' && await Application.getIosApplicationReleaseTypeAsync() === Application.ApplicationReleaseType.SIMULATOR;
            const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id, ...(simulator ? { development: true } : {}) });
            const { error } = await supabase.rpc('register_push_token', { p_token: token, p_platform: Platform.OS });
            if (error) throw new Error(error.message);
            registered = token;
            return true;
        } catch (e) {
            // A simulator without push, no network, no APNs key yet: the local notification still covers a live app.
            if (__DEV__) console.warn('[push] could not register:', e instanceof Error ? e.message : e);
            return false;
        } finally {
            running = null;
        }
    })();
    return running;
}

/** Whether the server will push to this device when a read finishes. */
export function pushReady(): boolean {
    return registered !== null;
}

/** Before signing out: this device stops getting the user's notifications. */
export async function unregisterPush(): Promise<void> {
    const token = registered;
    registered = null;
    if (!token) return;
    try {
        await supabase.from('push_tokens').delete().eq('token', token);
    } catch {
        // Signing in as someone else takes the token over anyway.
    }
}

// Signed in (at launch, or later): register if notifications are already allowed.
supabase.auth.onAuthStateChange((event, session) => {
    if (session && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) void registerPush();
    if (event === 'SIGNED_OUT') registered = null;
});
