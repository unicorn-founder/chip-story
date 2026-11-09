// lib/i18n/common/en.ts — words every area uses: buttons, switches, the generic failure.
// English, the source every other language in this folder is typed against.
// Add here only what several areas share; a word with one home goes in that area.

export const en = {
    cancel: 'Cancel',
    ok: 'OK',
    done: 'Done',
    save: 'Save',
    delete: 'Delete',
    edit: 'Edit',
    remove: 'Remove',
    reset: 'Reset',
    tryAgain: 'Try again',
    continue: 'Continue',
    back: 'Back',
    next: 'Next',
    close: 'Close',
    skip: 'Skip',
    notNow: 'Not now',
    share: 'Share',
    yes: 'Yes',
    no: 'No',
    on: 'On',
    off: 'Off',
    signIn: 'Sign in',
    signOut: 'Sign out',
    openSettings: 'Open Settings',
    somethingWentWrong: 'Something went wrong.',
    somethingWentWrongRetry: 'Something went wrong. Please try again.',
};

export type CommonMessages = typeof en;
