// lib/analytics.ts
import { Mixpanel } from 'mixpanel-react-native';

const mixpanel = new Mixpanel(process.env.EXPO_PUBLIC_MIXPANEL_TOKEN!, false);
mixpanel.init();

export const analytics = {
    track: (event: string, properties?: Record<string, any>) => {
        mixpanel.track(event, properties);
    },

    identify: (userId: string) => {
        mixpanel.identify(userId);
    },

    reset: () => {
        mixpanel.reset();
    },
};