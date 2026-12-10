#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 box (Hetzner's default image) to run the Al-Amin server. deploy.sh copies this
# to the box and runs it as root on every deploy; every step checks first, so a rerun changes nothing.
#   - Docker and Compose from Ubuntu's own archive, restic for off-box backups, a 2 GB swap file
#   - firewall: everything inbound refused except 443 (the app) and 22 (SSH, rate-limited, keys only)
#   - SSH: no passwords
#   - /opt/alameen (0700) and the nightly backup timer (00:30 UTC = 02:30 Cairo)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "FAIL: run as root" >&2; exit 1; }
. /etc/os-release
[ "${ID:-}" = ubuntu ] || { echo "FAIL: expected Ubuntu, got ${PRETTY_NAME:-unknown}" >&2; exit 1; }
log() { printf '[box %s] %s\n' "$(date +%H:%M:%S)" "$*"; }
export DEBIAN_FRONTEND=noninteractive

need=()
for pkg in docker.io docker-compose-v2 ufw restic zstd curl; do dpkg -s "$pkg" >/dev/null 2>&1 || need+=("$pkg"); done
if [ "${#need[@]}" -gt 0 ]; then
  log "installing ${need[*]}"
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends "${need[@]}" >/dev/null
fi

# Container logs are capped; Docker's default json-file driver grows without limit.
DAEMON=/etc/docker/daemon.json
WANT='{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }'
if [ "$(cat "$DAEMON" 2>/dev/null)" != "$WANT" ]; then
  echo "$WANT" >"$DAEMON"
  systemctl restart docker
  log "docker log rotation set"
fi
systemctl enable --now docker >/dev/null 2>&1

if ! swapon --show=NAME --noheadings | grep -qx /swapfile; then
  [ -f /swapfile ] || { fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; }
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  log "2 GB swap on"
fi
SWAPPINESS=/etc/sysctl.d/90-alameen.conf
[ "$(cat "$SWAPPINESS" 2>/dev/null)" = "vm.swappiness=10" ] || { echo "vm.swappiness=10" >"$SWAPPINESS"; sysctl -q -p "$SWAPPINESS"; }

# Rules are compared as a whole, so a changed list is rewritten, not appended to.
want_rules="22/tcp LIMIT Anywhere|443/tcp ALLOW Anywhere|22/tcp (v6) LIMIT Anywhere (v6)|443/tcp (v6) ALLOW Anywhere (v6)"
have_rules="$(ufw status | awk '/^--/{f=1; next} f && NF {$1=$1; print}' | paste -sd'|')"
if ! ufw status | grep -q '^Status: active' || [ "$have_rules" != "$want_rules" ]; then
  ufw --force reset >/dev/null
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw limit 22/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  log "firewall: only 443 and SSH (rate-limited) inbound"
fi

# sshd keeps the first value it reads and reads the drop-ins in name order: 00- beats a provider's 50-cloud-init.
rm -f /etc/ssh/sshd_config.d/90-alameen.conf
SSHD=/etc/ssh/sshd_config.d/00-alameen.conf
WANT_SSHD=$'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password'
if [ "$(cat "$SSHD" 2>/dev/null)" != "$WANT_SSHD" ]; then
  echo "$WANT_SSHD" >"$SSHD"
  sshd -t || { rm -f "$SSHD"; echo "FAIL: sshd refused the keys-only config" >&2; exit 1; }
  systemctl reload ssh
  log "ssh: keys only"
fi
[ "$(sshd -T | awk '$1 == "passwordauthentication" {print $2}')" = no ] || { echo "FAIL: sshd still allows passwords" >&2; exit 1; }

install -d -m 0700 /opt/alameen /opt/alameen/backups

cat >/etc/systemd/system/alameen-backup.service.new <<'UNIT'
[Unit]
Description=Al-Amin nightly backup (database and files, off the box with restic)
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
WorkingDirectory=/opt/alameen
ExecStart=/opt/alameen/backup.sh
TimeoutStartSec=2h
UNIT
cat >/etc/systemd/system/alameen-backup.timer.new <<'UNIT'
[Unit]
Description=Al-Amin nightly backup at 00:30 UTC (02:30 Cairo)

[Timer]
OnCalendar=*-*-* 00:30:00 UTC
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
UNIT
changed=false
for u in alameen-backup.service alameen-backup.timer; do
  if cmp -s "/etc/systemd/system/$u.new" "/etc/systemd/system/$u"; then rm "/etc/systemd/system/$u.new"
  else mv "/etc/systemd/system/$u.new" "/etc/systemd/system/$u"; changed=true; fi
done
$changed && systemctl daemon-reload
systemctl is-enabled --quiet alameen-backup.timer || { systemctl enable --now alameen-backup.timer >/dev/null 2>&1; log "nightly backup timer on"; }
log "box ready ($(nproc) vCPU, $(free -m | awk '/^Mem:/{print $2}') MB RAM, docker $(docker version --format '{{.Server.Version}}'))"
