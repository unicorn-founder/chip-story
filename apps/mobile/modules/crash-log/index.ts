// modules/crash-log
//
// Why the app last died, when it died from an uncaught exception: written down
// by ios/CrashLogRecorder.mm as it went, handed over once on the next launch
// (services/crash-report.ts sends it). iOS only; Android has no recorder.

import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export interface LastCrash {
    /** When it died (ISO 8601), and the build that did. */
    at: string;
    version: string;
    build: string;
    /** cpp: a C++ exception (React Native's jsi::JSError among them); objc: an NSException. */
    kind: 'cpp' | 'objc' | 'terminate';
    /** The C++ type or NSException name. */
    type: string;
    /** What it said. A module's void method that threw reads "<Module>.<method> raised an exception: <reason>". */
    reason: string;
    /** The dispatch queue it died on: com.facebook.react.<Module>Queue for a module's own. */
    queue: string | null;
    mainThread: boolean;
    /** The app's state then, as UIKit last announced it, and for how long. */
    appState: 'unknown' | 'active' | 'inactive' | 'background';
    secondsInState: number | null;
    /** Where the binary was loaded, for symbolicating its frames with the archive's dSYM. */
    loadAddress: string | null;
    stack: string[];
}

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<{ takeLastCrash(): string | null }>('CrashLog') : null;

/** The last run's crash, once: null after that, when it didn't crash, or in a build without the recorder. */
export function takeLastCrash(): LastCrash | null {
    try {
        const raw = native?.takeLastCrash();
        return raw ? (JSON.parse(raw) as LastCrash) : null;
    } catch {
        return null;
    }
}
