#!/bin/zsh
# Opens each first-run screen on the iPhone (screenshot build, EXPO_PUBLIC_SCREENSHOT_MODE=1,
# `chipstory://…` deep links — see apps/mobile/services/screenshot-mode.ts) and screenshots it.
# Never taps. Waits (up to 5 min) whenever the phone is locked.
DEV=00008110-0001341A2EFB801E
APP=com.chipstory.app
OUT=${1:-$(dirname $0)/shots}
mkdir -p "$OUT"

unlocked() { xcrun devicectl device info lockState --device $DEV 2>/dev/null | grep -q "passcodeRequired: false"; }

wait_unlocked() {
  local tries=0
  until unlocked; do
    tries=$((tries + 1))
    if [ $tries -gt 150 ]; then echo "gave up: phone stayed locked before $1"; exit 1; fi
    sleep 2
  done
}

capture() { # name
  wait_unlocked $1
  xcrun devicectl device capture screenshot --device $DEV --destination "$OUT/$1.png" >/dev/null 2>&1 || echo "screenshot failed: $1"
}

open_and_shoot() { # name url seconds
  wait_unlocked $1
  xcrun devicectl device process launch --device $DEV --terminate-existing --payload-url "$2" $APP >/dev/null 2>"$OUT/$1.err"
  if [ $? -ne 0 ]; then echo "launch failed: $1: $(grep -m1 -i error "$OUT/$1.err")"; return; fi
  sleep $3
  capture $1
  rm -f "$OUT/$1.err"
  echo "ok $1"
}

S='chipstory://onboarding?step='
open_and_shoot 01-welcome "${S}welcome" 5
open_and_shoot 02-problem-count "${S}problem-count" 4
open_and_shoot 03-problem-story "${S}problem-story" 4
open_and_shoot 04-q-games "${S}q-games" 4
open_and_shoot 05-q-tracking "${S}q-tracking" 4
open_and_shoot 06-insight "${S}insight" 4
open_and_shoot 06b-insight-notes "${S}insight&tracking=notes" 4
open_and_shoot 07-q-currency "${S}q-currency" 4
open_and_shoot 08-count "${S}count" 4
open_and_shoot 09-track "${S}track" 4
open_and_shoot 10-share "${S}share" 4
open_and_shoot 11-setup "${S}setup" 4
open_and_shoot 12-signup "chipstory://login?mode=signup" 4
open_and_shoot 12c-signin "chipstory://login?mode=signin" 4
open_and_shoot 13-trial-intro "chipstory://paywall?stage=intro" 9
open_and_shoot 14-paywall "chipstory://paywall" 9
open_and_shoot 14b-account "chipstory://paywall?account=1" 9
open_and_shoot 15-trial-started "chipstory://trial-started" 5
echo "all done"
