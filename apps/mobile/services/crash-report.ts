// services/crash-report.ts
//
// The last run's crash, when it died from an uncaught exception, as one
// app_crashed event on the next launch: what threw, why, on which queue, and
// whether the app was leaving (modules/crash-log). iOS's crash report doesn't
// name a React Native module that throws on its own queue; this does.
//
// Development builds only log it: they send to the same Mixpanel project as
// the store builds, and a crash while developing isn't one players hit.

import { takeLastCrash } from '@/modules/crash-log';
import { analytics } from '@/services/mixpanel';

/** Mixpanel cuts string properties at 255 characters. */
const cut = (s: string | null | undefined) => (s ?? '').slice(0, 255);

/** React Native's words for a module's void method that threw (RCTTurboModule.mm convertNSExceptionToJSError). */
const MODULE_THREW = /^([\w$]+)\.([\w$]+) raised an exception: /;

export function reportLastCrash(): void {
    const crash = takeLastCrash();
    if (!crash) return;
    // A JSError's message ends in the JS stack, after a blank line.
    const said = crash.reason.split('\n\n')[0];
    const threw = MODULE_THREW.exec(said);
    console.warn('[crash] The last run died:', crash.type, said, crash.queue ?? '', crash.appState);
    if (__DEV__) return;
    void analytics.track('app_crashed', {
        crashed_at: crash.at,
        crashed_build: `${crash.version} (${crash.build})`,
        kind: crash.kind,
        type: cut(crash.type),
        module: threw?.[1] ?? null,
        method: threw?.[2] ?? null,
        reason: cut(threw ? said.slice(threw[0].length) : said),
        queue: cut(crash.queue),
        main_thread: crash.mainThread,
        app_state: crash.appState,
        seconds_in_state: crash.secondsInState,
        load_address: crash.loadAddress,
        stack: crash.stack.slice(0, 12).map(cut),
    });
}
