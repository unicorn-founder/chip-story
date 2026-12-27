#!/bin/sh
# SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ROBOFLOW_API_KEY come from
# apps/backend/.env.local, which git ignores. Don't write a key in here.
cd "$(dirname "$0")" || exit 1

export ROBOFLOW_DATASET="stack-count-inzqf"

exec node --env-file=../../apps/backend/.env.local upload-stacks-to-roboflow.js
