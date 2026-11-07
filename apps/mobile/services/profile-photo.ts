// services/profile-photo.ts
//
// The creator's photo for onboarding's "Is this you?", without any platform
// integration. The phone asks unavatar.io for the public profile photo behind
// a handle: free and keyless, about 50 lookups a day per IP, so each tester has
// their own allowance because the phone asks, not our backend. Free lookups
// work for TikTok and YouTube; Instagram needs unavatar's paid plan (it answers
// 403 "EPRO" without one, checked 2026-11-07), so Instagram handles go straight
// to the picker. Any miss (private account, unknown handle, rate limit, no
// network) returns null and onboarding offers the photo picker instead.
//
// Either way the photo is kept as the creator avatar (lib/hand/creator.ts) and
// its two main colours become the brand colours (lib/photo-colors.ts).

import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync } from 'expo-image-manipulator';
import { cleanHandle, keepAvatar } from '@/lib/hand/creator';
import { photoColors, type PhotoColors } from '@/lib/photo-colors';

export type Platform = 'instagram' | 'tiktok' | 'youtube';

export const PLATFORM_NAME: Record<Platform, string> = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube Shorts' };

export type ProfilePhoto = {
    /** file:// URI of the square avatar in the app's own storage. */
    avatar: string;
    colors: PhotoColors | null;
    source: 'lookup' | 'picked';
};

const LOOKUP_TIMEOUT_MS = 10_000;
/** Platforms unavatar looks up on its free plan. */
const FREE_LOOKUP: Platform[] = ['tiktok', 'youtube'];

export async function lookUpPhoto(platform: Platform, handle: string): Promise<ProfilePhoto | null> {
    const name = cleanHandle(handle);
    if (!name || !FREE_LOOKUP.includes(platform)) return null;
    const url = `https://unavatar.io/${platform}/${encodeURIComponent(name)}?fallback=false`;
    const dest = `${FileSystem.cacheDirectory}unavatar-${Date.now().toString(36)}.jpg`;
    try {
        const res = await Promise.race([
            FileSystem.downloadAsync(url, dest),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS)),
        ]);
        if (!res || res.status !== 200) return null;
        const type = Object.entries(res.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
        if (!type.startsWith('image/')) return null;
        return await keep(res.uri, 'lookup');
    } catch (e) {
        console.warn('[profile-photo] Lookup failed:', e);
        return null;
    }
}

/** The photo picker, cropped square. Null when the user cancels. */
export async function pickPhoto(): Promise<ProfilePhoto | null> {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85, exif: false });
    if (res.canceled || !res.assets[0]) return null;
    return keep(res.assets[0].uri, 'picked');
}

async function keep(uri: string, source: ProfilePhoto['source']): Promise<ProfilePhoto> {
    // Re-encoding reads the size and turns PNG or WebP into a JPEG keepAvatar can crop.
    const probe = await manipulateAsync(uri, []);
    const avatar = await keepAvatar(probe.uri, probe.width, probe.height);
    const colors = await photoColors(avatar).catch(() => null);
    return { avatar, colors, source };
}
