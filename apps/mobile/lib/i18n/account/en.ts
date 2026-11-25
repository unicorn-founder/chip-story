// lib/i18n/account/en.ts — onboarding, sign-in, paywall, trial, profile and the app shell.
// English, the source every other language in this folder is typed against.
//
// A headline with an accent (`title` + `titleAccent`) sets the accent apart by
// finding it in the title, so the accent must appear in the title word for word.
// Subscription wording (renewal, billing, cancelling) is App Review copy: keep
// it exact in every language. Prices arrive already localised from the store.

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
            body: 'AI turns your clips and chip photos into hand reels, stack updates and recaps. You keep playing; AI does the editing.',
            start: 'Get started',
            haveAccount: 'I already have an account',
        },
        time: {
            overline: 'Why so few players post',
            title: 'Great hands.\nNo time to edit them.',
            body: 'Cutting the clip, typing in the cards, working out the equity, building the graphics. That’s an evening, for a 30-second Reel.',
        },
        example: {
            overline: 'AI makes it look good',
            title: 'Boring clip in.\nGreat reel out.',
            body: 'Film the hand like you always do. AI adds the cards, the equity, captions and music. Here’s one of ours.',
        },
        snap: {
            overline: 'At every break',
            title: 'Snap your stack\nat every break.',
            body: 'One photo and AI counts every chip. Do it each break and you have a record of your stack, and a post ready to go.',
        },
        timeline: {
            overline: 'Live events',
            title: 'Your tournament\nin a timeline.',
            body: 'Every break snapshot and hand lands here as you play. That’s the basis for your recap: at the end of the day, AI cuts it into one post.',
        },
        /** Only shown when the store offers a free trial; `days` is its length (services/trial.ts). */
        reminder: {
            overline: 'Before you start',
            title: 'We’ll remind you\nbefore your trial ends.',
            body: (days: number) => `Your first ${days} days are free. Two days before the trial ends, we send you a ping, so you can cancel in time if Pro isn’t for you.`,
            cta: 'Remind me',
        },
    },

    /** The demo pictures inside the onboarding steps: made-up posts, counts and a lock screen. */
    visuals: {
        // Welcome: a reel, a story and a poster.
        hook: '93% … and then the river',
        opponent: 'Opponent',
        caption: '32% preflop. Then the river 😮‍💨',
        currentStack: 'CURRENT STACK',
        pills: ['Hand reels', 'Stack updates', 'Recaps'],
        // Great hands, no time to edit them.
        timeToPost: 'TIME TO POST ONE HAND',
        inEditingApp: 'In an editing app',
        editingTime: '2 h+',
        editingSteps: 'Cut · type the cards · equity calculator · graphics',
        withApp: 'With Poker Creator AI',
        appTime: '2 min',
        appSteps: 'Film · AI reads the cards · post',
        // Boring clip in, great reel out.
        yourClip: 'Your clip',
        rawClip: 'NO CARDS · NO EQUITY',
        ourExample: 'Our example',
        finishedReel: 'CARDS · EQUITY · MUSIC',
        readNote: 'AI reads the hand from the video: both players’ cards, the board, the equity on every street. You just check.',
        // Snap your stack at every break.
        breakAt: (n: number, time: string) => `Break ${n} · ${time}`,
        stackMeta: '5 STACKS · 34 CHIPS',
        counted: 'Counted',
        chips: 'Chips',
        yourStack: 'Your stack',
        breakN: (n: number) => `BREAK ${n}`,
        security: 'Chip security: a time-stamped photo of every stack, in case chips go missing or a count is disputed.',
        social: 'Social: every snapshot is a stack update, ready to post to your story.',
        // The event timeline.
        event: 'WSOP CIRCUIT · DAY 1',
        live: 'LIVE',
        level: (n: number) => `LEVEL ${n}`,
        break: 'BREAK',
        handReel: 'Hand reel',
        doubledUp: 'Doubled up',
        stackUpdate: 'Stack update',
        photo: 'Photo',
        featureTable: 'The feature table',
        note: 'Note',
        finalTwo: 'Final two tables',
        dayRecap: 'Day 1 recap',
        /** A recap's finishing place and field. */
        place: '23rd',
        ofField: 'of 412',
        ready: 'READY',
        // The lock screen with the trial reminder.
        now: 'now',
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
        checkInbox: (email: string) => `Almost there: we sent a link to ${email}. Open it on this phone to finish signing up.`,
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
            title: 'How your free\ntrial works.',
            titleAccent: 'trial works.',
            summary: (days: number) => `An auto-renewing yearly subscription. The first ${days} days are free.`,
            today: 'Today',
            todayTitle: 'Everything unlocked',
            todayBody: 'Post from your next session: hand reels, stack updates and recaps.',
            day: (n: number) => `Day ${n}`,
            billedTitle: (price: string) => `You’re billed ${price}/year`,
            billedBody: 'Renews automatically every year until you cancel. Cancel before this day and you won’t be charged.',
            perYear: (price: string) => `${price}/year`,
            terms: (days: number, store: string) => `Free for ${days} days, then billed automatically each year until you cancel. Cancel any time in your ${store} account settings.`,
            nothingToday: 'Nothing to pay today',
            cta: 'See the plans',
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
        failedBody: 'Could not delete account. Please contact development@unicornfounder.ai',
    },

    /** Right after subscribing: "Got a video already?" (app/trial-started.tsx). */
    trialStarted: {
        trialStarted: 'Trial started',
        title: 'Got a video\nalready?',
        body: 'Start with what you have. You can do the other any time.',
        haveClip: { title: 'Yes, I have a clip', subtitle: 'Pick it from your camera roll. AI turns it into a hand reel now.' },
        notYet: { title: 'Not yet', subtitle: 'Start your event and snap your first stack at the next break.' },
        /** `ends` and `remind` are short dates, e.g. "Dec 9". */
        trialWithReminder: (ends: string, remind: string) => `Your trial runs until ${ends}. We’ll remind you on ${remind} — two days before it ends.`,
        trial: (ends: string) => `Your trial runs until ${ends}. Cancel any time before then in Settings.`,
        active: 'Your subscription is active and everything is unlocked.',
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
        /** Profile → Username: what Live greets you by; never on a reel (that's the @handle). */
        username: 'Username',
        usernameNotSet: 'Not set',
        usernameTitle: 'Your username',
        usernameBody: 'What Poker Creator calls you, like on Live. It stays in the app and never goes on a reel.',
        usernamePlaceholder: 'Your name',
        usernameFailedTitle: 'Couldn’t save it',
        usernameFailedBody: 'Try again in a moment.',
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
