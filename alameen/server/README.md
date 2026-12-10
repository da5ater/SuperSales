# The shared server (issue #98)

One rented box in Germany holds all the data and the API: Twenty's server and worker, Postgres, Redis, and
Caddy for HTTPS. Mohamed, his brother and Dad all use the same box from the desktop app. There is no sync
between machines: the box is the only leader (#42).

| file | runs on | what it does |
|---|---|---|
| `deploy.sh` | your laptop | installs or upgrades the box, one command, safe to rerun |
| `box-setup.sh` | the box (deploy.sh sends it) | Docker, firewall, SSH keys only, swap, nightly backup timer |
| `compose.yml`, `Caddyfile` | the box, `/opt/alameen` | the five containers; only Caddy's 443 is public |
| `backup.sh` | the box, nightly 02:30 Cairo | database and files, off the box with restic |
| `restore.sh` | the box, by hand | puts a backup back |
| `measure.sh`, `load-day.mjs` | your laptop | the RAM and CPU numbers below |

## Plug your server here

These need you (an account, a card). Everything after step 3 is one command.

1. **Hetzner account.** Sign up at console.hetzner.cloud, make a project (any name), and under
   Security > SSH keys add your laptop's public key: `cat ~/.ssh/id_ed25519.pub` (make one with
   `ssh-keygen -t ed25519` if that file does not exist).
2. **Rent the box.** Add Server: location **Nuremberg** (Germany), image **Ubuntu 24.04**, type
   **CX23** (shared x86, 2 vCPU, 4 GB, 40 GB), public IPv4 on, your SSH key ticked, no volume, no
   Hetzner backups (ours go to the Storage Box). Note its IPv4, e.g. `49.12.34.56`.
   If CX23 is shown as unavailable, take **CPX22** (Helsinki is cheaper than Nuremberg); the kit is the same.
3. **(Recommended) a Storage Box for backups.** Storage > Storage Box > BX11 (1 TB, Germany). In its
   settings turn on **SSH support**. Note its user, e.g. `u123456`.
4. **Run it** from the repo on your laptop (the first run builds the server image here, about 20 minutes,
   and sends it to the box):

   ```bash
   ALAMEEN_BACKUP_REPO=sftp:alameen-backup:alameen-restic ALAMEEN_BACKUP_SSH=u123456@u123456.your-storagebox.de:23 \
     alameen/server/deploy.sh root@49.12.34.56
   ```

   Without a Storage Box, drop the two variables: everything works, but backups stay on the box and the
   nightly backup reports failed until you add one (rerun with the variables).
5. **Let the box write to the Storage Box** (once, only with step 3):

   ```bash
   ssh root@49.12.34.56 cat /root/.ssh/alameen_backup.pub | ssh -p 23 u123456@u123456.your-storagebox.de install-ssh-key
   ssh root@49.12.34.56 /opt/alameen/backup.sh && ssh root@49.12.34.56 /opt/alameen/backup.sh --test-restore
   ```

6. **Logins.** deploy.sh made one for each of you with its own random password, kept on your laptop in
   `~/.config/alameen-server/root@49.12.34.56/accounts.json`. Give Dad his (`ours.dad`). Your brother joins
   through the workspace's invite link (Settings > Members > Invite by link) and picks his own password.
   `ours.verify` is the English test login and `test` a hidden test workspace, as on the dev stack.
7. **The address** is `https://49-12-34-56.sslip.io` (your IP with dashes). sslip.io answers every such name
   with the IP inside it, so no domain purchase is needed; Let's Encrypt gives it a real certificate. To use
   your own domain later, point an A record at the box and rerun deploy.sh with `--domain crm.example.com`.

## Upgrade

```bash
git pull   # develop or main
alameen/server/deploy.sh root@49.12.34.56
```

It takes a local backup first when the server image changes, starts the new image (Twenty migrates the
database on start), then publishes and installs a newer alameen app version if there is one. A change
only to `packages/twenty-apps/alameen` keeps the image, so no rebuild. A rerun with nothing new changes
nothing.

## Restore

```bash
ssh root@49.12.34.56
cd /opt/alameen && restic snapshots          # pick one; restic reads .env (set -a; . ./.env)
./restore.sh latest                            # or a snapshot id, or latest-local
```

restore.sh saves the current database to `backups/before-restore` first. On a brand-new box after a loss:
run deploy.sh with the same backup variables, copy the old `.env`'s `RESTIC_PASSWORD` into the new box's
`/opt/alameen/.env` (it is in your password manager: deploy.sh does not copy it off the box, so **save it
now**: `ssh root@<ip> grep RESTIC_PASSWORD /opt/alameen/.env`), then `./restore.sh latest`.

## Day to day

```bash
ssh root@<ip> docker compose -f /opt/alameen/compose.yml ps        # what runs
ssh root@<ip> docker compose -f /opt/alameen/compose.yml logs --tail 100 server worker
ssh root@<ip> systemctl list-timers alameen-backup.timer           # last and next backup
ssh root@<ip> journalctl -u alameen-backup --since yesterday
```

## Sizing (measured)

See issue #98 for the measured table and the price check. Reproduce on any box deploy.sh set up:

```bash
alameen/server/measure.sh root@<ip> idle 600                       # 10 minutes idle
alameen/server/measure.sh root@<ip> day 720 &                     # and, while it samples, a working day in 10 minutes:
alameen/server/tunnel.sh root@<ip> node alameen/server/load-day.mjs --minutes 10
```
