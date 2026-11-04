import { useEffect } from 'react';
import { useLinkingURL } from 'expo-linking';
import { useRouter } from 'expo-router';
import { supabase } from '@/services/supabase';

export default function AuthCallback() {
    // useLinkingURL starts from the link that opened this screen; useURL only saw the cold-start URL and later ones.
    const url = useLinkingURL();
    const router = useRouter();

    useEffect(() => {
        if (!url) return;

        const fragment = url.includes('#') ? url.split('#')[1] : url.split('?')[1];
        const params = new URLSearchParams(fragment);
        const accessToken = params.get('access_token');
        const refreshToken = params.get('refresh_token');

        if (accessToken) {
            supabase.auth.setSession({
                access_token: accessToken,
                refresh_token: refreshToken ?? '',
            }).then(() => {
                router.replace('/');
            });
        }
    }, [url]);

    return null;
}