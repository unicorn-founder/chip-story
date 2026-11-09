// hooks/use-theme.tsx
//
// The active palette and text styles. AppThemeProvider wraps the redesigned
// screens and follows the phone's light/dark setting unless the user picked
// one in Profile. Anything rendered outside it — the scan flow and editor, which
// stay dark — gets the dark palette, the context's default.

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { palettes, typeFor, type Palette, type TypeScale } from '@/constants/design';
import { useLanguage } from '@/lib/i18n';

export type ThemePreference = 'system' | 'light' | 'dark';

type Theme = {
    scheme: 'light' | 'dark';
    c: Palette;
    t: TypeScale;
    preference: ThemePreference;
    setPreference: (p: ThemePreference) => void;
};

const PREF_KEY = 'theme_preference_v1';

const DARK: Theme = { scheme: 'dark', c: palettes.dark, t: typeFor(palettes.dark), preference: 'dark', setPreference: () => {} };
const LIGHT_T = typeFor(palettes.light);

const ThemeContext = createContext<Theme>(DARK);

// One preference for every provider instance (tabs and modals each mount one).
let storedPreference: ThemePreference = 'system';
const listeners = new Set<(p: ThemePreference) => void>();
void AsyncStorage.getItem(PREF_KEY)
    .then((v) => {
        if (v === 'light' || v === 'dark' || v === 'system') {
            storedPreference = v;
            listeners.forEach((l) => l(v));
        }
    })
    .catch(() => {});

function setStoredPreference(p: ThemePreference) {
    storedPreference = p;
    listeners.forEach((l) => l(p));
    void AsyncStorage.setItem(PREF_KEY, p).catch(() => {});
}

/** `statusBarStyle` overrides the scheme's, for a screen that opens on a dark photo. */
export function AppThemeProvider({ children, statusBarStyle }: { children: React.ReactNode; statusBarStyle?: 'light' | 'dark' }) {
    const system = useColorScheme();
    const focused = useIsFocused();
    const language = useLanguage();
    const [preference, setPreference] = useState<ThemePreference>(storedPreference);
    useEffect(() => {
        listeners.add(setPreference);
        return () => { listeners.delete(setPreference); };
    }, []);
    const scheme = preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference;
    const value = useMemo<Theme>(() => ({
        scheme,
        c: palettes[scheme],
        t: scheme === 'light' ? LIGHT_T : DARK.t,
        preference,
        setPreference: setStoredPreference,
    }), [scheme, preference]);
    return (
        <ThemeContext.Provider value={value}>
            {/* A new language remounts the screen: the React Compiler keeps JSX built from module-level
                text (lib/i18n) for as long as an instance lives, so only fresh instances read the new words. */}
            <React.Fragment key={language}>{children}</React.Fragment>
            {/* Only while focused, so a dark legacy screen pushed on top gets the root's light bar back. */}
            {focused ? <StatusBar style={statusBarStyle ?? (scheme === 'dark' ? 'light' : 'dark')} /> : null}
        </ThemeContext.Provider>
    );
}

/**
 * Forces dark for a subtree inside a themed screen, e.g. a camera view. Pass
 * `screen` when it covers the whole screen, so the status bar turns light too.
 */
export function DarkTheme({ children, screen = false }: { children: React.ReactNode; screen?: boolean }) {
    return (
        <ThemeContext.Provider value={DARK}>
            {children}
            {screen ? <StatusBar style="light" /> : null}
        </ThemeContext.Provider>
    );
}

/** The palette and text styles; also re-renders the caller when the app's language changes (lib/i18n). */
export function useTheme(): Theme {
    useLanguage();
    return useContext(ThemeContext);
}

/** StyleSheet factory that rebuilds when the palette changes. */
export function useStyles<T>(factory: (c: Palette, t: TypeScale) => T): T {
    const { c, t } = useTheme();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => factory(c, t), [c, t]);
}
