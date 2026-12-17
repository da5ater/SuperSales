#!/usr/bin/env bash
# Cloud-only bootstrap, started by setup.sh. Every cloud piece of 2026-12-12 spent its first
# ~10 minutes doing this by hand. The quick parts run here; dockerd, the image pulls, the root
# install and the Playwright alias run detached so the session starts at once.
#   bootstrap.sh          set up and start the background part (idempotent)
#   bootstrap.sh --bg     the background part itself (setup.sh never waits on it)
# Wait for it with: timeout 900 bash -c 'until [ -e ~/.cache/alameen-bootstrap/done ]; do sleep 5; done'
# then read ~/.cache/alameen-bootstrap/done (per-step exit codes and seconds) and bootstrap.log.
R="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
S="$HOME/.cache/alameen-bootstrap"
mkdir -p "$S" "$HOME/.local/bin"

start_dockerd() {
  docker info > /dev/null 2>&1 && return 0
  # A resumed container keeps /var/run/docker.pid but not the process, and dockerd refuses to start
  # over it ("process with PID 530 is still running") while this hook reported it restarted (2026-12-17).
  local old; old=$(cat /var/run/docker.pid 2>/dev/null)
  if [ -n "$old" ] && ! kill -0 "$old" 2>/dev/null; then rm -f /var/run/docker.pid; fi
  setsid nohup dockerd > "$S/dockerd.log" 2>&1 < /dev/null &
  timeout 60 bash -c 'until docker info > /dev/null 2>&1; do sleep 1; done'
}
if [ "${1:-}" != --bg ]; then
  # Node 24 (.nvmrc) and yarn 4 for every later shell: ~/.local/bin is ahead of /opt/node22 on PATH.
  N=$(ls -d /opt/node24/bin 2>/dev/null)
  if [ -n "$N" ]; then
    for b in node npm npx corepack; do ln -sfn "$N/$b" "$HOME/.local/bin/$b"; done
  fi
  printf '#!/bin/sh\nexec node "%s/.yarn/releases/%s" "$@"\n' "$R" "$(cd "$R/.yarn/releases" && ls yarn-*.cjs | tail -1)" > "$HOME/.local/bin/yarn"
  chmod +x "$HOME/.local/bin/yarn"
  # Docker Hub answers 429 to these sandboxes; mirror.gcr.io serves the same official images.
  if [ ! -e /etc/docker/daemon.json ]; then
    mkdir -p /etc/docker && echo '{ "registry-mirrors": ["https://mirror.gcr.io"] }' > /etc/docker/daemon.json
  fi
  read -r _ pid < "$S/started" 2>/dev/null
  if [ -e "$S/done" ]; then
    # A resumed session keeps ~/.cache but not its processes: dockerd is gone while done says it ran,
    # and the next up.sh failed on "Cannot connect to the Docker daemon" (2026-12-16).
    if ! docker info > /dev/null 2>&1; then
      if start_dockerd; then echo "bootstrap: restarted dockerd after a resume"
      else echo "bootstrap: dockerd did NOT start after a resume; see $S/dockerd.log"; fi
    fi
    echo "bootstrap: done ($(tr '\n' ';' < "$S/done"))"
  elif [ -n "$pid" ] && grep -qa bootstrap.sh "/proc/$pid/cmdline" 2>/dev/null; then
    echo "bootstrap: still running (pid $pid); wait for ~/.cache/alameen-bootstrap/done"
  else
    setsid nohup "$0" --bg > "$S/bootstrap.log" 2>&1 < /dev/null &
    echo "$(date -u +%FT%TZ) $!" > "$S/started"
    echo "bootstrap: node $("$HOME/.local/bin/node" -v), yarn shim, docker mirror set; dockerd, image pulls, yarn install and the Playwright alias run in the background. Before any yarn, docker or verify command wait for ~/.cache/alameen-bootstrap/done (it lists each step's exit code)"
  fi
  exit 0
fi

export PATH="$HOME/.local/bin:$PATH"
step() {
  local name=$1 t=$SECONDS; shift
  echo "== $name"; "$@"; local rc=$?
  echo "$name rc=$rc $((SECONDS - t))s" >> "$S/steps"
  return $rc
}
pull_images() {
  local rc=0 image
  for image in $(sed -n 's/^ *image: *//p' "$R/alameen/dev/docker-compose.yml"); do docker pull -q "$image" || rc=1; done
  return $rc
}
# Point the browser revisions this checkout's playwright wants at the pre-installed chromium,
# so verify.mjs never downloads one (playwright install is slow here and often blocked).
playwright_alias() {
  # The cloud image sets PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers, which verify.mjs keeps (it only fills it when unset).
  local dir="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/alameen-playwright}" json="$R/node_modules/playwright-core/browsers.json" name rev have
  [ -e "$json" ] || return 1
  mkdir -p "$dir"
  for name in chromium chromium-headless-shell ffmpeg; do
    rev=$(node -e 'const b = require(process.argv[1]).browsers.find((b) => b.name === process.argv[2]); console.log(b ? b.revision : "")' "$json" "$name")
    have=$(ls -d /opt/pw-browsers/"${name//-/_}"-[0-9]* 2>/dev/null | sort -V | tail -1)
    [ -n "$rev" ] && [ -n "$have" ] && [ ! -e "$dir/${name//-/_}-$rev" ] && ln -sn "$have" "$dir/${name//-/_}-$rev"
  done
  ls "$dir"
}
: > "$S/steps"
( step dockerd start_dockerd && step images pull_images ) &
step yarn-install bash -c "cd '$R' && yarn install --immutable"
step playwright playwright_alias
wait
cp "$S/steps" "$S/done"
