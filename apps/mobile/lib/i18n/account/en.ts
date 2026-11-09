// lib/i18n/account/en.ts — onboarding, sign-in, paywall, trial, profile and the app shell.
// English, the source every other language in this folder is typed against.
//
// A headline with an accent (`title` + `titleAccent`) sets the accent apart by
// finding it in the title, so the accent must appear in the title word for word.
// Subscription wording (renewal, billing, cancelling) is App Review copy: keep
// it exact in every language. Prices arrive already localised from the store.

/** "a, b and c" */
const list = (items: string[]) => (items.length < 2 ? items[0] ?? '' : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

export const en = {
    /** Words more than one screen here uses. */
    shared: {
        yourBrand: 'Your brand',
        proUnlocked: 'Pro unlocked',
        signOutConfirm: 'Are you sure?',
        deleteAccount: 'Delete account',
        terms: 'Terms of Service',
        privacy: 'Privacy Policy',
    },

    onboarding: {
        welcome: {
            /** The headline's two lines; the second is greyed. */
            titleStart: 'Every tournament,\n',
            titleEnd: 'ready to post.',
            body: 'Hand reels, stack updates, recaps and vlogs from the phone in your pocket. AI does the editing; you keep playing.',
            start: 'Get started',
            haveAccount: 'I already have an account',
        },
        problem: {
            overline: 'The problem',
            title: 'Great moments.\nNone of them posted.',
            body: 'The double-up, the cooler, the deep run. By the time you’re home the hand has gone cold, and the clip is buried in your camera roll.',
        },
        blockers: {
            overline: '1 of 3 · What stops you',
            title: 'What stops you\nposting?',
            body: 'Pick all that apply. We’ll show you how each one goes away.',
            editing: { title: 'Editing takes too long', subtitle: 'Cutting, captions, graphics' },
            details: { title: 'Getting the details right', subtitle: 'Cards, chip counts, the equity' },
            ideas: { title: 'Not sure what to post', subtitle: 'What’s worth sharing from a day' },
            busy: { title: 'I’m busy playing', subtitle: 'No time between levels' },
        },
        insight: {
            overline: 'Good news',
            title: 'That’s the part\nwe do for you.',
            /** Each blocker as the sentence below lists it. */
            said: {
                editing: 'editing',
                details: 'getting the details right',
                ideas: 'not knowing what to post',
                busy: 'having no time while you play',
            },
            body: (said: string[]) => `You said ${list(said)}. Poker Creator AI reads the cards, counts the chips and cuts the post. You check it and share.`,
        },
        formats: {
            overline: 'What you can make',
            title: 'Every kind of\npoker post.',
            body: 'From a 20-second all-in to the story of the whole day. Pick a format; the app knows what goes in it.',
        },
        read: {
            overline: 'AI does the poker part',
            title: 'We read the cards\nand count the chips.',
            body: 'AI reads the hands, the board and the equity from your clip, and counts every chip from one photo. You just check.',
        },
        timeline: {
            overline: 'Live events',
            title: 'Your tournament\nbuilds itself.',
            body: 'Every hand, stack and photo lands on the event’s timeline as you play. At the end of the day, it’s a recap in one tap.',
        },
        games: {
            overline: '2 of 3 · Your game',
            title: 'What do you play?',
            body: 'Pick all that apply. We set up your events to match.',
            tournaments: { title: 'Tournaments', subtitle: 'Live events, from local to the WSOP' },
            cash: { title: 'Cash games', subtitle: 'Sessions at the casino or card room' },
            home: { title: 'Home games', subtitle: 'Friends, your chips, your rules' },
        },
        handle: {
            overline: '3 of 3 · Your channel',
            title: 'Where can people\nfind you?',
            body: 'Pick where you post and enter your handle. We grab your profile photo and take your colours from it.',
            noHandle: 'I don’t post yet',
            label: (platform: string) => `Your ${platform} handle`,
            placeholder: 'yourname',
            privacy: 'We only look up your public profile photo. We never post for you.',
        },
        confirm: {
            yes: 'Yes, that’s me',
            pickPhoto: 'Pick a photo',
            changePhoto: 'Change photo',
            useDefault: 'Use the default look',
            foundOverline: 'Found you',
            foundTitle: 'Is this you?',
            foundBody: 'We sign your posts with this and give them a look from the colours in your photo. Change it any time in Your brand.',
            missingOverline: 'Almost there',
            missingTitle: 'Add your photo',
            missingBody: (platform: string) => `We couldn’t get your photo from ${platform}. Pick it from your camera roll and we’ll take your colours from it.`,
        },
        notifications: {
            cta: 'Turn on notifications',
            overline: 'One last thing',
            title: 'Get a ping when\nit’s ready to post.',
            body: 'Hand reels finish in the background. Put your phone away and play; we’ll tell you when they’re ready to post.',
        },
    },

    /** The demo pictures inside the onboarding steps: made-up posts, counts and a lock screen. */
    visuals: {
        // Welcome: a reel, a story and a poster.
        hook: '93% … and then the river',
        opponent: 'Opponent',
        caption: '32% preflop. Then the river 😮‍💨',
        currentStack: 'CURRENT STACK',
        pills: ['Hand reels', 'Stack updates', 'Recaps', 'Vlogs'],
        // The problem: last night's moments.
        lastNight: 'LAST NIGHT · KING’S RESORT',
        moments: (n: number) => (n === 1 ? '1 MOMENT' : `${n} MOMENTS`),
        level: (n: number) => `LEVEL ${n}`,
        break: 'BREAK',
        doubledWith: 'Doubled up with A-5',
        riverBeat: '93% to 0% on the river',
        stackAt: (stack: string) => `Stack at ${stack}, 61 BB`,
        finalTwo: 'Final two tables',
        notPosted: 'Not posted',
        cameraRoll: (n: number) => `${n} clips sitting in your camera roll`,
        posted: (n: number) => `${n} POSTED`,
        // The insight: each blocker crossed out, and what replaces it.
        fixes: { editing: 'Auto edit', details: 'AI reads cards and chips', ideas: 'Ready-made formats', busy: 'Built as you play' },
        timeToPost: 'TIME TO MAKE ONE POST',
        inEditingApp: 'In an editing app',
        editingTime: '2 h+',
        editingSteps: 'Cut · type in cards and counts · graphics',
        withApp: 'With Poker Creator AI',
        appTime: '2 min',
        appSteps: 'Film or snap · check · post',
        // Formats.
        shortHook: '93% … the river',
        /** A recap's finishing place and field. */
        place: '23rd',
        ofField: 'of 412',
        dayOneClip: 'DAY 1 · 3:40',
        finalTable: 'Final table!',
        tiles: {
            reels: { title: 'Hand reels', from: 'FROM A CLIP' },
            stacks: { title: 'Stack updates', from: 'FROM ONE PHOTO' },
            recaps: { title: 'Tournament recaps', from: 'FROM YOUR DAY' },
            vlogs: { title: 'Vlogs', from: 'FROM YOUR CLIPS' },
            posters: { title: 'Chart posters', from: 'FROM YOUR COUNTS' },
            stories: { title: 'Stories', from: 'FROM ANY MOMENT' },
        },
        soon: 'SOON',
        // We read the cards and count the chips.
        readTitle: 'All-in, Rozvadov',
        readMeta: '0:48 · READ IN 41 S',
        readTag: 'Read',
        hands: 'Hands',
        versus: 'vs',
        equity: 'Your equity',
        stackTitle: 'Stack at the break',
        stackMeta: '5 STACKS · 34 CHIPS',
        counted: 'Counted',
        chips: 'Chips',
        yourStack: 'Your stack',
        flagNote: 'Not sure about a card or a chip? We flag it, and you fix it in a tap.',
        // The event timeline.
        event: 'WSOP CIRCUIT · DAY 1',
        live: 'LIVE',
        handReel: 'Hand reel',
        doubledUp: 'Doubled up',
        stackUpdate: 'Stack update',
        photo: 'Photo',
        featureTable: 'The feature table',
        note: 'Note',
        dayRecap: 'Day 1 recap',
        dayVlog: 'Day 1 vlog',
        ready: 'READY',
        // Is this you?
        lookingFor: (handle: string, platform: string) => `Looking for @${handle} on ${platform}…`,
        lookFromPhoto: 'YOUR LOOK, FROM YOUR PHOTO',
        noColours: 'NO CLEAR COLOURS IN IT, SO THE DEFAULT LOOK',
        untilThen: 'UNTIL THEN, THE DEFAULT LOOK',
        hookDoubled: 'Doubled up 🔥',
        photoColoursBody: 'The main colours in your photo, on your plates, captions and end card.',
        defaultBody: 'Violet and white. Add a photo with some colour and its colours replace these.',
        // The lock screen, as the phone writes its date.
        lockDate: 'Saturday 8 November',
        now: 'now',
        notificationTitle: 'Your hand reel is ready 🎬',
        notificationBody: 'The all-in from Rozvadov is cut, with the runout. Tap to post.',
    },

    login: {
        afterPurchaseTitle: 'One last step:\nsave your stacks.',
        afterPurchaseAccent: 'save your stacks.',
        signUpTitle: 'Create your\naccount.',
        signUpAccent: 'account.',
        signInTitle: 'Welcome\nback.',
        signInAccent: 'back.',
        afterPurchaseSignUp: 'Your subscription is active. Create an account so your events and stacks are saved and on every device.',
        afterPurchaseSignIn: 'Sign in and your subscription moves to your account.',
        tagline: 'Track your chips. Tell your story.',
        apple: 'Continue with Apple',
        google: 'Continue with Google',
        orEmail: 'or with email',
        email: 'Email',
        emailPlaceholder: 'you@example.com',
        password: 'Password',
        newPassword: 'Create a password',
        yourPassword: 'Your password',
        createAccount: 'Create account',
        /** Followed by the link to switch mode. */
        haveAccount: 'Already have an account? ',
        noAccount: 'Don’t have an account? ',
        signUp: 'Sign up',
        /** "By continuing, you agree to our [Terms of Service] and [Privacy Policy]." */
        legalBefore: 'By continuing, you agree to our ',
        legalBetween: ' and ',
        legalAfter: '.',
        googleFailed: 'Google sign in failed. Please try again.',
        missingFields: 'Please enter your email and password.',
        /** Supabase's auth errors, by their code. */
        errors: {
            invalidCredentials: 'Wrong email or password.',
            emailExists: 'There’s already an account with this email. Sign in instead.',
            weakPassword: 'That password is too weak. Pick a longer one.',
            emailNotConfirmed: 'Confirm your email first: we sent you a link.',
            invalidEmail: 'That email address doesn’t look right.',
            tooManyTries: 'Too many tries. Wait a minute and try again.',
        },
    },

    paywall: {
        notActivatedTitle: 'Almost there',
        /** "Restore purchases" is the RevenueCat paywall's button, as the store's language names it. */
        notActivatedBody: 'Your purchase went through but has not been activated yet. Tap “Restore purchases” in a moment.',
        pendingTitle: 'Purchase pending',
        pendingBody: 'Your purchase is waiting for approval. You will get access as soon as it goes through.',
        nothingToRestoreTitle: 'Nothing to restore',
        nothingToRestoreBody: (store: string) => `No active subscription was found for your ${store} account.`,
        restoreFailed: 'Restore failed',
        account: 'Account',
        loadFailed: 'Could not load subscription plans.',
        /** The free-trial explainer. `days` is always 3 or more (services/trial.ts). */
        trial: {
            overline: 'Before you start',
            title: 'How your\nplan works.',
            titleAccent: 'plan works.',
            summary: (days: number) => `An auto-renewing yearly subscription. The first ${days} days are free.`,
            today: 'Today',
            todayTitle: 'Full access, right away',
            todayBody: 'Photo counts, event tracking and story sharing — all unlocked.',
            day: (n: number) => `Day ${n}`,
            reminderTitle: 'We’ll remind you',
            reminderBody: 'A notification two days before your trial ends.',
            billedTitle: (price: string) => `You’re billed ${price}/year`,
            billedBody: 'Renews automatically every year until you cancel. Cancel before this day and you won’t be charged.',
            perYear: (price: string) => `${price}/year`,
            terms: (days: number, store: string) => `Free for ${days} days, then billed automatically each year until you cancel. Cancel any time in your ${store} account settings.`,
            cta: 'Remind me & continue',
        },
        /** The account sheet for a signed-in user without a subscription. */
        sheet: {
            title: 'Account',
            signedInAs: (email: string) => `Signed in as ${email}`,
            deleting: 'Deleting account…',
            subscriptionNote: (store: string) => `Deleting your account does not cancel a subscription. Cancel it in your ${store} account settings.`,
        },
    },

    /** The confirmation before deleting the account (services/account.ts). */
    deleteAccount: {
        title: 'Delete Account',
        /** Followed by the paywall sheet's subscription note. */
        permanent: 'This will permanently delete your account and all data. This cannot be undone.',
        failedTitle: 'Error',
        failedBody: 'Could not delete account. Please contact support@chipsstory.com',
    },

    trialStarted: {
        trialStarted: 'Trial started',
        title: 'You’re in. Let’s log\nyour first event.',
        titleAccent: 'first event.',
        /** `ends` and `remind` are short dates, e.g. "Dec 9". */
        trialWithReminder: (ends: string, remind: string) => `Your trial runs until ${ends}. We’ll remind you on ${remind} — two days before it ends.`,
        trial: (ends: string) => `Your trial runs until ${ends}. Cancel any time before then in Settings.`,
        active: 'Your subscription is active and everything is unlocked.',
        readyFromSetup: 'Ready from your setup',
        createEvent: 'Create first event',
        explore: 'Explore first',
    },

    /** The local notification two days before the trial ends (services/trial.ts). */
    trialReminder: {
        title: 'Your Poker Creator AI trial ends in 2 days',
        /** `day` is a short date; `price` the yearly price, when the store gave one. */
        body: (day: string, price?: string) => (price
            ? `Your plan starts on ${day} at ${price}/year. Cancel any time before then in Settings.`
            : `Your plan starts on ${day}. Cancel any time before then in Settings.`),
    },

    profile: {
        /** The back button reads "Live", the tab's name in every language. */
        backToLive: 'Back to Live',
        net: 'Net',
        roi: 'ROI',
        events: 'Events',
        brandRow: 'Brand & end card',
        signReels: 'Sign your reels',
        signReelsDetail: 'Handle, colours, end card',
        /** Marketing consent: whether we may feature the user's hand clips. */
        featureHands: 'Let us feature your hands',
        featureFailedTitle: 'Could not change it',
        featureFailedBody: 'Try again in a moment.',
        appearance: 'Appearance',
        system: 'System',
        light: 'Light',
        dark: 'Dark',
        /** Profile → Language: the app's own language, or the phone's; it switches at once. */
        language: 'Language',
        languagePhone: 'Phone language',
        subscription: 'Subscription',
        manage: 'Manage',
        account: 'Account',
        signingOut: 'Signing out…',
    },

    /** Profile → Your brand. */
    creator: {
        intro: 'Set it once: every hand reel gets your @handle in the corner, your colours, and ends on your end card. You can still change any reel in the editor.',
        remove: 'Remove your brand',
        removeTitle: 'Remove your brand?',
        removeBody: 'New reels get no handle badge and no end card until you set it up again.',
    },

    /** The tab bar; the Live tab is called Live in every language. */
    tabs: {
        events: 'Events',
        add: 'Add to timeline',
    },

    /** The Expo template's modal route. */
    modal: {
        title: 'This is a modal',
        home: 'Go to home screen',
    },
};

export type AccountMessages = typeof en;
