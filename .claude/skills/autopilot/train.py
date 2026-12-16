#!/usr/bin/env python3
# The root's view of a run of several pieces, from GitHub alone (works on the laptop and in the cloud).
#   train.py status <project>            which open PRs are ready, which share files, and what to do next
#   train.py report <project> [hours]    start, PR open and merge times of PRs merged in the last N hours (default 24),
#                                        then the per-piece phase table and the five-sink totals from the run records
# <project> is a name under projects/ (its `repo:` and `base:` lines are read).
import datetime as dt, json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import events  # the run record: per-piece event logs (see events.py)

HERE = os.path.dirname(os.path.realpath(__file__))
BATCH_MAX = 6
BATCH_WAIT_MIN = 10
STUCK_MIN = 60


def setting(project, key):
    for line in open(os.path.join(HERE, 'projects', project + '.md')):
        m = re.match(rf'{key}:\s*(\S+)', line)
        if m:
            return m.group(1)
    sys.exit(f'{project}: no {key}: line')


def rest(path):
    # REST only: cloud sessions refuse GraphQL, which `gh pr list|view` and `gh issue view` use (2026-12-16).
    return json.loads(subprocess.run(['gh', 'api', path], check=True, capture_output=True, text=True).stdout)


def ts(s):
    return dt.datetime.fromisoformat(s.replace('Z', '+00:00'))


def mins(a, b):
    return round((b - a).total_seconds() / 60)


def ci(pr):
    checks = pr['statusCheckRollup'] or []
    if not checks:
        return 'none'
    if any(c.get('status') not in (None, 'COMPLETED') for c in checks):
        return 'running'
    return 'green' if all(c.get('conclusion') in ('SUCCESS', 'SKIPPED', 'NEUTRAL') for c in checks) else 'red'


def piece_state(pr):
    if pr['ready']:
        return 'ready'
    if pr['isDraft']:
        return 'draft'
    if pr['mergeable'] == 'CONFLICTING':
        return 'conflict'
    return 'waiting'


def status(project):
    # train.mjs holds the one REST implementation of the train; keep a single copy of its rules.
    sys.exit(subprocess.run(['node', os.path.join(HERE, 'train.mjs'), 'status', project]).returncode)


def report(project, hours):
    repo, base = setting(project, 'repo'), setting(project, 'base')
    since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=hours)
    prs = [p for p in rest(f'repos/{repo}/pulls?state=closed&base={base}&sort=updated&direction=desc&per_page=30')
           if p['merged_at']]
    rows = []
    for p in prs:
        if ts(p['merged_at']) < since or 'dependabot' in p['user']['login'] or p['title'].startswith('claude:'):
            continue
        commits = rest(f"repos/{repo}/pulls/{p['number']}/commits?per_page=100")
        detail = rest(f"repos/{repo}/pulls/{p['number']}")
        start = ts(commits[0]['commit']['committer']['date'])
        # A PR into a non-default base gets no linked issues from GitHub, so read the numbers from its text.
        for issue in set(re.findall(r'(?:[Cc]loses|[Ff]ixes|Part of) #(\d+)', p['body'] or '')):
            # An issue built in slices has one such comment per slice: the last one before this PR is its start.
            claims = [ts(c['created_at']) for c in rest(f'repos/{repo}/issues/{issue}/comments?per_page=100')
                      if c['body'].startswith('Autopilot: building') and ts(c['created_at']) <= ts(p['created_at'])]
            if claims:
                start = min(start, max(claims))
        merges = sum(1 for c in commits if c['commit']['message'].startswith('Merge'))
        rows.append((ts(p['merged_at']), p['number'], mins(start, ts(p['created_at'])), mins(start, ts(p['merged_at'])),
                     merges, detail['additions'] + detail['deletions'], p['title'][:44]))
    if not rows:
        print(f'no pieces merged into {base} in the last {hours} h')
        return
    print(f"{'PR':<6}{'to PR open':>11}{'to merged':>11}{'base merges':>13}{'lines':>7}  title   (minutes from start)")
    for _, n, o, m, merges, lines, title in sorted(rows):
        print(f'#{n:<5}{max(o, 0):>11}{m:>11}{merges:>13}{lines:>7}  {title}')
    total = sorted(r[3] for r in rows)
    print(f'{len(rows)} pieces, median {total[len(total) // 2]} min from start to merged, longest {total[-1]}, {sum(r[4] for r in rows)} merges of {base}')
    print('\nPhase table from the run records (ap-event):')
    events.report(events.load_all(repo), hours)


if __name__ == '__main__':
    if len(sys.argv) < 3 or sys.argv[1] not in ('status', 'report'):
        sys.exit('usage: train.py status|report <project> [hours]')
    if sys.argv[1] == 'status':
        status(sys.argv[2])
    else:
        report(sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 24)
