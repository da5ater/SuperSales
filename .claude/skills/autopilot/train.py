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


def gh(*args):
    return json.loads(subprocess.run(['gh', *args], check=True, capture_output=True, text=True).stdout)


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
    repo, base = setting(project, 'repo'), setting(project, 'base')
    now = dt.datetime.now(dt.timezone.utc)
    prs = gh('pr', 'list', '-R', repo, '--state', 'open', '--base', base, '--limit', '20', '--json',
             'number,title,isDraft,headRefName,files,statusCheckRollup,commits,author,mergeable')
    prs = [p for p in prs if not p['author'].get('is_bot') and 'dependabot' not in p['author']['login']]
    if not prs:
        print('no open pieces')
        return
    for p in prs:
        p['paths'] = {f['path'] for f in p['files']}
        p['ci'] = ci(p)
        p['pushed'] = ts(p['commits'][-1]['committedDate'])
        p['ready'] = not p['isDraft'] and p['ci'] == 'green' and p['mergeable'] != 'CONFLICTING'
    for p in sorted(prs, key=lambda p: p['number']):
        state = piece_state(p)
        idle = mins(p['pushed'], now)
        stuck = f'  STUCK: no push for {idle} min' if not p['ready'] and idle >= STUCK_MIN else ''
        try:
            gaps = events.gate_pr(repo, p['number'], 'ready')[0]
        except Exception:
            gaps = ['unreadable']
        record = 'record ok' if not gaps else f'RECORD: {gaps[0]}'
        print(f"#{p['number']:<4} {state:<8} ci:{p['ci']:<7} last push {idle:>3} min ago  {p['headRefName']}  {record}{stuck}")

    ready = [p for p in prs if p['ready'] and not p['headRefName'].startswith('batch/')]
    groups = []
    for p in sorted(ready, key=lambda p: p['number']):
        hit = [g for g in groups if any(p['paths'] & q['paths'] for q in g)]
        for g in hit:
            groups.remove(g)
        groups.append(sum(hit, []) + [p])
    print()
    for p in prs:
        if p['ready'] and p['headRefName'].startswith('batch/'):
            print(f"merge batch PR #{p['number']} with --merge once its full verify is green")
    for g in groups:
        g.sort(key=lambda p: p['number'])
        nums = ' '.join(f"#{p['number']}" for p in g)
        if len(g) == 1:
            p = g[0]
            coming = [q for q in prs if not q['ready'] and q['paths'] & p['paths']]
            waited = mins(p['pushed'], now)
            if coming and waited < BATCH_WAIT_MIN:
                print(f"hold {nums} up to {BATCH_WAIT_MIN - waited} more min: " + ' '.join(f"#{q['number']}" for q in coming) + ' shares files and is not ready yet')
            else:
                print(f'merge alone: {nums}')
            continue
        shared = sorted(set.union(*[a['paths'] & b['paths'] for a in g for b in g if a is not b]))
        print(f"batch: {' '.join(f'#' + str(p['number']) for p in g[:BATCH_MAX])}  ({len(shared)} shared files: {', '.join(os.path.basename(s) for s in shared[:8])})")
        if len(g) > BATCH_MAX:
            print(f"next batch: {' '.join(f'#' + str(p['number']) for p in g[BATCH_MAX:])}")
    if not ready:
        print('nothing ready to merge')


def report(project, hours):
    repo, base = setting(project, 'repo'), setting(project, 'base')
    since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=hours)
    prs = gh('pr', 'list', '-R', repo, '--state', 'merged', '--base', base, '--limit', '20', '--json',
             'number,title,body,createdAt,mergedAt,commits,additions,deletions,author')
    rows = []
    for p in prs:
        if ts(p['mergedAt']) < since or 'dependabot' in p['author']['login'] or p['title'].startswith('claude:'):
            continue
        start = ts(p['commits'][0]['committedDate'])
        # A PR into a non-default base gets no linked issues from GitHub, so read the numbers from its text.
        for issue in set(re.findall(r'(?:[Cc]loses|[Ff]ixes) #(\d+)', p['body'])):
            for c in gh('issue', 'view', issue, '-R', repo, '--json', 'comments')['comments']:
                if c['body'].startswith('Autopilot: building'):
                    start = min(start, ts(c['createdAt']))
        merges = sum(1 for c in p['commits'] if c['messageHeadline'].startswith('Merge'))
        rows.append((ts(p['mergedAt']), p['number'], mins(start, ts(p['createdAt'])), mins(start, ts(p['mergedAt'])),
                     merges, p['additions'] + p['deletions'], p['title'][:44]))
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
