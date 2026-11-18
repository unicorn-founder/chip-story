// lib/analytics.ts
import { Mixpanel } from 'mixpanel-react-native';

const token = process.env.EXPO_PUBLIC_MIXPANEL_TOKEN;
if (!token) {
    throw new Error('Missing EXPO_PUBLIC_MIXPANEL_TOKEN');
}

const mixpanel = new Mixpanel(token, false, false);

let isInitialized = false;
let initPromise: Promise<void> | null = null;

export const initAnalytics = async () => {
    if (isInitialized) return;
    if (initPromise) return initPromise;

    initPromise = (async () => {
        await mixpanel.init(false, {}, 'https://api-eu.mixpanel.com');
        mixpanel.setLoggingEnabled(false);
        isInitialized = true;
    })();

    return initPromise;
};

export const analytics = {
    track: async (event: string, properties?: Record<string, any>) => {
        await initAnalytics();
        await mixpanel.track(event, properties);
        await mixpanel.flush();
    },

    /**
     * The Supabase user id only: the privacy policy promises Mixpanel never gets a name or email.
     * Profiles from builds that sent them lose them the next time the user opens the app.
     */
    async identify(user: { id: string }) {
        await initAnalytics();

        await mixpanel.identify(user.id);

        mixpanel.getPeople().unset('$email');
        mixpanel.getPeople().unset('$name');

        mixpanel.flush();
    },

    reset: async () => {
        await initAnalytics();
        await mixpanel.reset();
    },

    flush: async () => {
        await initAnalytics();
        await mixpanel.flush();
    },

    hasOptedOutTracking: async () => {
        await initAnalytics();
        return mixpanel.hasOptedOutTracking();
    },
};

export async function sendDebugEvent() {
    await initAnalytics();
    mixpanel.track('debug_event', {
        env: __DEV__ ? 'dev' : 'prod',
        ts: new Date().toISOString(),
    });
    mixpanel.flush();
}