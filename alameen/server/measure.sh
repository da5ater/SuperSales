#!/usr/bin/env bash
# Samples the box every few seconds: each container's memory (cgroup usage less page cache, what `docker stats`
# shows) and CPU, plus the whole box's used memory (MemTotal - MemAvailable), swap and load. Writes the samples
# as JSON lines and prints one summary line per series (mean and max).
#   measure.sh <ssh-target> <label> <seconds> [interval]   -> ~/.config/alameen-server/measure/<label>.jsonl
# A load run (load-day.mjs) goes in another shell while this samples.
set -euo pipefail
TARGET="${1:?usage: measure.sh <ssh-target> <label> <seconds> [interval]}"; LABEL="${2:?}"; SECS="${3:?}"; EVERY="${4:-5}"
[[ "$LABEL" =~ ^[a-z0-9-]+$ ]] || { echo "label: a-z 0-9 -" >&2; exit 2; }
read -r -a SSH_EXTRA <<<"${ALAMEEN_SSH_OPTS:-}"
OUT="$HOME/.config/alameen-server/measure"; mkdir -p "$OUT"
ssh -o BatchMode=yes "${SSH_EXTRA[@]}" "$TARGET" "bash -s" >"$OUT/$LABEL.jsonl" <<EOF
end=\$((SECONDS + $SECS))
while [ \$SECONDS -lt \$end ]; do
  t=\$(date +%s)
  docker stats --no-stream --format '{{json .}}' | sed "s/^/{\"t\":\$t,\"c\":/; s/\$/}/"
  awk -v t=\$t '/^MemTotal/{tot=\$2} /^MemAvailable/{av=\$2} /^SwapTotal/{st=\$2} /^SwapFree/{sf=\$2}
    END{getline l < "/proc/loadavg"; split(l, a, " "); printf "{\"t\":%d,\"box\":{\"usedMB\":%d,\"swapMB\":%d,\"load1\":%s}}\n", t, (tot-av)/1024, (st-sf)/1024, a[1]}' /proc/meminfo
  sleep $EVERY
done
EOF
node - "$OUT/$LABEL.jsonl" "$LABEL" <<'JS'
const [file, label] = process.argv.slice(2);
const rows = require('fs').readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const mb = (s) => { const [v, u] = [parseFloat(s), s.replace(/[\d.\s]/g, '')]; return v * ({ B: 1 / 2 ** 20, KiB: 1 / 1024, MiB: 1, GiB: 1024 }[u] ?? NaN); };
const series = {};
const add = (k, v) => (series[k] ??= []).push(v);
for (const r of rows) {
  if (r.c) { const name = r.c.Name.replace(/^alameen-|-1$/g, ''); add(`${name} MB`, mb(r.c.MemUsage.split(' / ')[0])); add(`${name} CPU%`, parseFloat(r.c.CPUPerc)); }
  else { add('box used MB', r.box.usedMB); add('box swap MB', r.box.swapMB); add('box load1', r.box.load1); }
}
const out = Object.fromEntries(Object.entries(series).map(([k, a]) => [k, { mean: +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(1), max: +Math.max(...a).toFixed(1), n: a.length }]));
console.log(JSON.stringify({ label, file, samples: rows.filter((r) => r.box).length, series: out }));
JS
