// modules/testflight
//
// Whether this is a TestFlight build. Decided at runtime from the store
// receipt, not at build time: the binary testers get is the same one that is
// later promoted to the App Store, and that one must behave as a store build.

import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<{ isTestFlight: boolean }>('TestFlight') : null;

/** True in a TestFlight release build. Never in development, never on Android. */
export const isTestFlight = !__DEV__ && !!native?.isTestFlight;
