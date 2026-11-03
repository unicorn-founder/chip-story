import { useEffect } from 'react';
import { useURL } from 'expo-linking';
import { useRouter } from 'expo-router';
import { supabase } from '@/services/supabase';

export default function AuthCallback() {
    const url = useURL();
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