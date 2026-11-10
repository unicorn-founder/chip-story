#!/bin/zsh
# Opens each redesigned app screen on the iPhone (screenshot build,
# EXPO_PUBLIC_SCREENSHOT_MODE=1, demo data from apps/mobile/services/screenshot-fixtures.ts,
# `chipstory://…` deep links — see apps/mobile/services/screenshot-mode.ts) and screenshots it.
# Never taps. Waits (up to 5 min) whenever the phone is locked.
#   ./capture-app-screens.sh [out_dir] [only_name_substring]
DEV=00008110-0001341A2EFB801E
APP=com.chipstory.app
OUT=${1:-$(dirname $0)/raw}
ONLY=${2:-}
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

open_and_shoot() { # name url seconds
  if [ -n "$ONLY" ] && [[ "$1" != *"$ONLY"* ]]; then return; fi
  wait_unlocked $1
  xcrun devicectl device process launch --device $DEV --terminate-existing --payload-url "$2" $APP >/dev/null 2>"$OUT/$1.err"
  if [ $? -ne 0 ]; then echo "launch failed: $1: $(grep -m1 -i error "$OUT/$1.err")"; return; fi
  sleep $3
  wait_unlocked $1
  xcrun devicectl device capture screenshot --device $DEV --destination "$OUT/$1.png" >/dev/null 2>&1 || echo "screenshot failed: $1"
  rm -f "$OUT/$1.err"
  echo "ok $1"
}

open_and_shoot 20-events "chipstory://" 6
open_and_shoot 21-profile "chipstory://profile" 5
open_and_shoot 22-event-detail "chipstory://event-detail?id=demo-wsop" 6
open_and_shoot 23-event-detail-new "chipstory://event-detail?id=demo-home" 5
open_and_shoot 24-select-event "chipstory://select-event" 5
open_and_shoot 25-camera "chipstory://chipstack-modal?eventId=demo-wsop" 6
open_and_shoot 26-camera-tip "chipstory://chipstack-modal?eventId=demo-wsop&state=tip" 6
open_and_shoot 27-processing "chipstory://chip-processing?demo=1" 5
open_and_shoot 28-stack-details "chipstory://chip-detail?eventId=demo-wsop" 6
open_and_shoot 29-story "chipstory://snapshot-detail?snapshotId=demo-wsop-snap-9" 8
open_and_shoot 30-story-stickers "chipstory://snapshot-detail?snapshotId=demo-wsop-snap-9&sheet=stickers" 8
open_and_shoot 31-chart-poster "chipstory://event-chart-share?id=demo-wsop" 6
open_and_shoot 32-add-event "chipstory://add-event?demo=1" 5
open_and_shoot 33-add-event-chips "chipstory://add-event?demo=1&step=3" 5
open_and_shoot 34-event-chips "chipstory://event-chips?eventId=demo-wsop" 5
echo "all done"
