#!/usr/bin/env bash
# Proof for the run record, no network: a fake piece written end to end, the gate failing, and two real pieces replayed.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; AP="$HERE/../ap-event"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export AP_LOG=local AP_LOG_DIR="$T/log" AP_ENV=laptop AP_AGENT=claude-code AP_MODEL=claude-opus-5-5
cd "$T" && git init -q scratch && cd scratch && git checkout -q -b claude/fake-piece
echo "== 1. fake piece, written with one command per event (t N = N minutes after 10:00)"
t() { AP_NOW=$(date -u -d "2026-12-16T10:00:00Z + $1 minutes" +%FT%TZ) $AP "${@:2}"; }
t 0 intake point kind=product issue 1
t 0 design skip settled by issue 1
t 1 build start;            t 41 build end
t 41 review start;          t 44 review end clean
t 44 verify start --key v1; t 53 verify end --key v1 2 steps failed
t 53 fix start --key f1;    t 63 fix end --key f1
t 63 verify start --key v2; t 67 verify end --key v2 pass
t 67 wait start --key q1 "which option?"
t 82 decision "which option?" "option A (recommended)" 15
t 82 wait end --key q1 auto-took option A
echo "== 2. the gate on a complete record"
$AP check ready; t 83 ready; $AP check merge; t 90 merge point; $AP report --dir "$T/log"
echo; echo "== 3. the gate on a record with a missing phase and an open wait (must fail)"
git checkout -q -b claude/broken-piece
$AP intake point; $AP build start; $AP build end; $AP review start; $AP review end; $AP wait start --key q9 "stuck?"
$AP ready; echo "ap-event ready exit=$?"
$AP check merge; echo "ap-event check merge exit=$?"
echo; echo "== 4. two real pieces replayed from the audit (laptop B6c, cloud PR 185)"
python3 "$HERE/../events.py" report --dir "$HERE/fixtures" --no-gate
