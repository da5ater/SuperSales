#!/usr/bin/env python3
"""The run record: one append-only event log per piece, written by the run itself.

Write (one short command, no agent turn):
  ap-event build start                       ap-event build end
  ap-event design skip settled by issue 85   ap-event verify start --key full
  ap-event wait start "which option?"        ap-event wait end answered
  ap-event decision "<question>" "<option taken>" <minutes waited>
  ap-event ready                             (checks the record, then writes the ready event)
  ap-event pr-ready <pr> | pr-merge <pr>     (check, then `gh pr ready|merge`, then the event)
Read:
  ap-event check ready|merge [piece]         exit 1 and name what is missing
  ap-event report [--repo owner/name] [--dir D] [--hours H] [--no-gate]
  ap-event gate-pr <owner/name> <pr> [ready|merge]   the same check for a PR (used by CI)
  ap-event selftest                          which write channels this environment can reach

A line is: time(UTC) piece phase edge key env agent model detail, tab separated.
Phases: intake design build review verify fix ci base ready merge handoff catchup
        wait machine decision incident.   Edges: start end point skip.
Home: the orphan branch `autopilot-log` of the project repo, file pieces/<piece>.tsv, written through
the GitHub contents API (works wherever `gh` or GH_TOKEN works, no PR needed, no CI runs). Every line is
spooled first to ~/.cache/autopilot/log/ (or $AP_LOG_DIR) and flushed on the next call, so a dropped
connection loses nothing. AP_LOG=local makes the spool the only home (tests, offline). When the API refuses a write (a cloud
session's proxy does), the same lines go by git push from the clone; AP_LOG=git forces that channel.
"""
import base64, datetime as dt, json, os, re, socket, subprocess, sys, tempfile

PHASES = ['intake', 'design', 'build', 'review', 'verify', 'fix', 'ci', 'base', 'ready', 'merge',
          'handoff', 'catchup', 'wait', 'machine', 'decision', 'incident']
EDGES = ['start', 'end', 'point', 'skip']
BRANCH = os.environ.get('AP_LOG_BRANCH', 'autopilot-log')
SPOOL = os.environ.get('AP_LOG_DIR') or os.path.expanduser('~/.cache/autopilot/log')
REQUIRED = ['intake', 'design', 'build', 'review', 'verify']      # a ready PR has each ended or skipped
REQUIRED_UPKEEP = ['intake', 'build']
SPANS = ['intake', 'design', 'build', 'review', 'verify', 'fix', 'ci', 'base', 'handoff', 'catchup', 'wait', 'machine']
CODE = ('build', 'fix')                                              # phases that change code


def now():
    return os.environ.get('AP_NOW') or dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')   # AP_NOW is for tests


def ts(s):
    return dt.datetime.fromisoformat(s.replace('Z', '+00:00'))


def sh(*a, inp=None):
    return subprocess.run(a, capture_output=True, text=True, input=inp)


# ---------------------------------------------------------------- who and where

def env_name():
    if os.environ.get('AP_ENV'):
        return os.environ['AP_ENV']
    return 'cloud' if os.environ.get('CLAUDE_CODE_REMOTE') or os.environ.get('CODESPACES') else 'laptop'


def agent_name():
    if os.environ.get('AP_AGENT'):
        return os.environ['AP_AGENT']
    if os.environ.get('CODEX_HOME') or os.environ.get('CODEX_SANDBOX') or os.environ.get('CODEX_THREAD_ID'):
        return 'codex'
    if os.environ.get('T3CODE_HOME') or os.environ.get('T3_CODE'):
        return 't3code'
    return 'claude-code' if os.environ.get('CLAUDECODE') else 'unknown'


def model_name():
    return os.environ.get('AP_MODEL') or os.environ.get('ANTHROPIC_MODEL') or ''


def slug(s):
    return re.sub(r'[^A-Za-z0-9._-]+', '-', s).strip('-')


def piece_id():
    if os.environ.get('AP_PIECE'):
        return slug(os.environ['AP_PIECE'])
    r = sh('git', 'branch', '--show-current')
    return slug(r.stdout.strip()) if r.stdout.strip() else sys.exit('ap-event: no piece: set AP_PIECE or run inside the piece branch')


def repo_name():
    if os.environ.get('AP_REPO'):
        return os.environ['AP_REPO']
    m = re.search(r'github\.com[:/]([^/]+/[^/.\s]+?)(?:\.git)?\s*$', sh('git', 'remote', 'get-url', 'origin').stdout.strip())
    return m.group(1) if m else ''


# ---------------------------------------------------------------- storage

def spool_path(piece):
    return os.path.join(SPOOL, 'pieces', piece + '.tsv')


def gh_api(*a, inp=None):
    r = sh('gh', 'api', *a, *(['--input', '-'] if inp is not None else []), inp=inp)
    return r.returncode, r.stdout, r.stderr


def remote_read(repo, piece):
    rc, out, err = gh_api(f'repos/{repo}/contents/pieces/{piece}.tsv?ref={BRANCH}')
    if rc != 0:
        if '404' in err or 'Not Found' in err:
            return '', None
        raise RuntimeError(err.strip()[:200])
    j = json.loads(out)
    return base64.b64decode(j['content']).decode(), j['sha']


def ensure_branch(repo):
    rc, _, err = gh_api(f'repos/{repo}/git/ref/heads/{BRANCH}')
    if rc == 0:
        return
    rc, out, err = gh_api(f'repos/{repo}/git/trees', '-X', 'POST', inp=json.dumps({'tree': [{
        'path': 'README.md', 'mode': '100644', 'type': 'blob',
        'content': 'Autopilot run records: pieces/<piece>.tsv, one event per line. Written by ap-event; do not edit.\n'}]}))
    if rc != 0:
        raise RuntimeError('create tree: ' + err.strip()[:200])
    tree = json.loads(out)['sha']
    rc, out, err = gh_api(f'repos/{repo}/git/commits', '-X', 'POST',
                          inp=json.dumps({'message': 'autopilot-log: start', 'tree': tree, 'parents': []}))
    if rc != 0:
        raise RuntimeError('create commit: ' + err.strip()[:200])
    rc, out2, err = gh_api(f'repos/{repo}/git/refs', '-X', 'POST',
                           inp=json.dumps({'ref': f'refs/heads/{BRANCH}', 'sha': json.loads(out)['sha']}))
    if rc != 0:
        raise RuntimeError('create branch: ' + err.strip()[:200])


def remote_append(repo, piece, lines):
    """Add the lines the remote file lacks. Retries once when another writer won the race."""
    ensure_branch(repo)
    for _ in range(3):
        text, sha = remote_read(repo, piece)
        have = set(text.splitlines())
        new = [l for l in lines if l not in have]
        if not new:
            return 0
        body = {'message': f'event: {piece}', 'branch': BRANCH,
                'content': base64.b64encode((text + '\n'.join(new) + '\n').encode()).decode()}
        if sha:
            body['sha'] = sha
        rc, _, err = gh_api(f'repos/{repo}/contents/pieces/{piece}.tsv', '-X', 'PUT', inp=json.dumps(body))
        if rc == 0:
            return len(new)
        if '409' not in err and '422' not in err:
            raise RuntimeError(err.strip()[:200])
    raise RuntimeError('too many write races')


def git_append(piece, lines):
    """Second channel, for places where the API refuses writes (a cloud session's proxy): build the commit with
    git plumbing in the current clone and push it to the log branch. No checkout, no working-tree change."""
    def g(*a, inp=None, env=None):
        r = subprocess.run(('git',) + a, capture_output=True, text=True, input=inp, env=env)
        if r.returncode != 0:
            raise RuntimeError(f'git {a[0]}: {r.stderr.strip()[:160]}')
        return r.stdout.strip()
    path, last = f'pieces/{piece}.tsv', ''
    for _ in range(3):
        parent = text = ''
        if sh('git', 'fetch', '-q', 'origin', BRANCH).returncode == 0:
            parent = g('rev-parse', 'FETCH_HEAD')
            r = sh('git', 'show', f'{parent}:{path}')
            text = r.stdout if r.returncode == 0 else ''
        have = set(text.splitlines())
        new = [l for l in lines if l not in have]
        if not new:
            return 0
        blob = g('hash-object', '-w', '--stdin', inp=text + '\n'.join(new) + '\n')
        with tempfile.TemporaryDirectory() as d:
            env = dict(os.environ, GIT_INDEX_FILE=os.path.join(d, 'index'),
                       GIT_AUTHOR_NAME='autopilot', GIT_AUTHOR_EMAIL='autopilot@users.noreply.github.com',
                       GIT_COMMITTER_NAME='autopilot', GIT_COMMITTER_EMAIL='autopilot@users.noreply.github.com')
            if parent:
                g('read-tree', parent, env=env)
            g('update-index', '--add', '--cacheinfo', f'100644,{blob},{path}', env=env)
            tree = g('write-tree', env=env)
            commit = g('commit-tree', tree, *(['-p', parent] if parent else []), '-m', f'event: {piece}', env=env)
        r = sh('git', 'push', '-q', 'origin', f'{commit}:refs/heads/{BRANCH}')
        if r.returncode == 0:
            return len(new)
        last = r.stderr.strip()[:200]
        if 'fetch first' not in last and 'non-fast-forward' not in last and 'rejected' not in last:
            break
    raise RuntimeError('git push: ' + last)


def write_remote(repo, piece, lines):
    """API first; when it fails, git push from the clone. Returns (lines written, channel)."""
    if os.environ.get('AP_LOG') != 'git':
        try:
            return remote_append(repo, piece, lines), 'api'
        except Exception as e:
            api_err = str(e)
    else:
        api_err = 'skipped (AP_LOG=git)'
    try:
        return git_append(piece, lines), 'git'
    except Exception as e:
        raise RuntimeError(f'api: {api_err}; {e}')


def append(piece, line):
    """Spool the line, then flush the whole spool to the remote. Never raises: a run must not stop on a log."""
    p = spool_path(piece)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'a') as f:
        f.write(line + '\n')
    return flush(piece)


def flush(piece):
    repo = repo_name()
    if os.environ.get('AP_LOG') == 'local' or not repo:
        return 'spool'
    try:
        write_remote(repo, piece, open(spool_path(piece)).read().splitlines())
        return f'{repo}@{BRANCH}'
    except Exception as e:
        sys.stderr.write(f'ap-event: kept in spool, remote write failed: {e}\n')
        return 'spool'


def load(piece, repo=None):
    if os.environ.get('AP_LOG') == 'local' or not (repo or repo_name()):
        p = spool_path(piece)
        return open(p).read().splitlines() if os.path.exists(p) else []
    text, _ = remote_read(repo or repo_name(), piece)
    return text.splitlines()


def load_all(repo=None, dirpath=None):
    out = {}
    if dirpath or os.environ.get('AP_LOG') == 'local' or not (repo or repo_name()):
        d = os.path.join(dirpath or SPOOL, 'pieces')
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if f.endswith('.tsv'):
                out[f[:-4]] = open(os.path.join(d, f)).read().splitlines()
        return out
    repo = repo or repo_name()
    rc, o, err = gh_api(f'repos/{repo}/contents/pieces?ref={BRANCH}')
    if rc != 0:
        return out
    for e in json.loads(o):
        if e['name'].endswith('.tsv'):
            out[e['name'][:-4]] = remote_read(repo, e['name'][:-4])[0].splitlines()
    return out


# ---------------------------------------------------------------- parse, spans, gate

def parse(lines):
    ev = []
    for l in lines:
        c = l.split('\t')
        if len(c) >= 8 and c[2] in PHASES and c[3] in EDGES:
            ev.append(dict(t=ts(c[0]), piece=c[1], phase=c[2], edge=c[3], key=c[4], env=c[5], agent=c[6],
                           model=c[7], detail=c[8] if len(c) > 8 else ''))
    return sorted(ev, key=lambda e: e['t'])


def spans(ev):
    """(phase, key, start, end) per start/end pair; a start with no end has end None."""
    open_, done = {}, []
    for e in ev:
        k = (e['phase'], e['key'])
        if e['edge'] == 'start':
            open_.setdefault(k, []).append(e['t'])
        elif e['edge'] == 'end' and open_.get(k):
            done.append((e['phase'], e['key'], open_[k].pop(0), e['t']))
    for (p, key), starts in open_.items():
        done += [(p, key, s, None) for s in starts]
    return done


def is_upkeep(ev):
    return any(e['phase'] == 'intake' and 'kind=upkeep' in e['detail'] for e in ev)


def problems(ev, stage):
    """What is missing for stage 'ready' or 'merge'. Empty list = pass."""
    out = []
    need = REQUIRED_UPKEEP if is_upkeep(ev) else REQUIRED
    for ph in need:
        mine = [e for e in ev if e['phase'] == ph]
        ended = any(e['edge'] == 'end' for e in mine) or any(e['edge'] == 'point' for e in mine)
        skipped = [e for e in mine if e['edge'] == 'skip']
        if skipped and not skipped[-1]['detail'].strip():
            out.append(f'{ph}: skipped with no reason')
        elif not ended and not skipped:
            out.append(f'{ph}: no end event' if any(e['edge'] == 'start' for e in mine) else f'{ph}: no events')
    for ph, key, s, e in spans(ev):
        if e is None:
            out.append(f'{ph}{"/" + key if key else ""}: started {s:%H:%M}Z and never ended')
    for e in ev:
        if e['phase'] == 'decision' and len(e['detail'].split('|')) < 3:
            out.append('decision: detail must be "question|option taken|minutes waited"')
    if stage == 'merge' and not any(e['phase'] == 'ready' for e in ev):
        out.append('ready: no ready event (run `ap-event ready` first)')
    return out


# ---------------------------------------------------------------- report

def mins(a, b):
    return (b - a).total_seconds() / 60


def piece_row(piece, ev):
    sp = spans(ev)
    by = {}
    for ph, key, s, e in sp:
        if e:
            by[ph] = by.get(ph, 0) + mins(s, e)
    first = ev[0]['t']
    merge = next((e['t'] for e in ev if e['phase'] == 'merge'), None)
    code_ends = [e for ph, k, s, e in sp if ph in CODE and e]
    base_n = sum(1 for e in ev if e['phase'] == 'base' and e['edge'] in ('start', 'point'))
    dec = [e for e in ev if e['phase'] == 'decision']
    return dict(piece=piece, by=by, total=mins(first, merge) if merge else None, merged=bool(merge),
                tail=mins(max(code_ends), merge) if merge and code_ends else None,
                verifies=sum(1 for ph, k, s, e in sp if ph == 'verify'), base=base_n,
                decisions=len(dec), decision_min=sum(float((e['detail'].split('|') + ['0', '0', '0'])[2] or 0) for e in dec),
                incidents=sum(1 for e in ev if e['phase'] == 'incident'), upkeep=is_upkeep(ev),
                where=','.join(sorted({e['env'] for e in ev})), agent=','.join(sorted({e['agent'] for e in ev})),
                model=','.join(sorted({e['model'] for e in ev if e['model']})),
                missing=[p for p in REQUIRED if not any(e['phase'] == p for e in ev)] if not is_upkeep(ev) else [])


def report(pieces, hours=None, gate=True):
    rows = []
    for piece, lines in sorted(pieces.items()):
        if piece == 'selftest':
            continue
        ev = parse(lines)
        if not ev:
            continue
        if hours and (dt.datetime.now(dt.timezone.utc) - ev[-1]['t']).total_seconds() > hours * 3600:
            continue
        rows.append(piece_row(piece, ev))
    if not rows:
        print('no run records')
        return
    cols = ['intake', 'design', 'build', 'review', 'verify', 'fix', 'ci', 'base', 'handoff', 'catchup', 'wait', 'machine']
    print(f"{'piece':<26}{'where':<7}" + ''.join(f'{c:>8}' for c in cols) + f"{'tail':>7}{'total':>7}  notes")
    for r in rows:
        cells = ''.join(f"{r['by'][c]:>8.0f}" if c in r['by'] else f"{'-':>8}" for c in cols)
        notes = []
        if r['missing'] and gate:
            notes.append('no events: ' + ','.join(r['missing']))
        if not r['merged']:
            notes.append('not merged')
        if r['upkeep']:
            notes.append('upkeep')
        print(f"{r['piece'][:25]:<26}{r['where'][:6]:<7}{cells}" + (f"{r['tail']:>7.0f}" if r['tail'] is not None else f"{'-':>7}")
              + (f"{r['total']:>7.0f}" if r['total'] is not None else f"{'-':>7}") + '  ' + '; '.join(notes))
    done = [r for r in rows if r['merged']]
    tot = sum(r['total'] for r in done)
    tail = sum(r['tail'] for r in done if r['tail'] is not None)
    s = lambda k: sum(r['by'].get(k, 0) for r in rows)
    print(f'\nFive sinks, from the records alone ({len(done)} merged of {len(rows)} pieces, minutes):')
    print(f"  1 tail after the last code push (build/fix end to merge): {tail:.0f} of {tot:.0f} ({100 * tail / tot:.0f}%)" if tot else '  1 tail: no merged piece')
    print(f"  2 verify and fix: verify {s('verify'):.0f} in {sum(r['verifies'] for r in rows)} runs, fix {s('fix'):.0f}, base merges {sum(r['base'] for r in rows)} costing {s('base'):.0f}")
    print(f"  3 machine contention: waits {s('machine'):.0f}, incidents (kills, disk, reboots) {sum(r['incidents'] for r in rows)}")
    print(f"  4 upkeep run as pieces: {sum(r['total'] or 0 for r in rows if r['upkeep']):.0f} in {sum(1 for r in rows if r['upkeep'])} pieces")
    print(f"  5 waiting on Mohamed or a relay: {s('wait'):.0f} in wait spans; {sum(r['decisions'] for r in rows)} questions "
          f"taken by default after {sum(r['decision_min'] for r in rows):.0f} min of waiting")
    runs = {(r['where'], r['agent'], r['model']) for r in rows}
    print('  runs: ' + '; '.join(f'{w} / {a} / {m or "?"}' for w, a, m in sorted(runs)))


# ---------------------------------------------------------------- commands

def write(phase, edge, key, detail, piece=None):
    piece = piece or piece_id()
    line = '\t'.join([now(), piece, phase, edge, key, env_name(), agent_name(), model_name(), detail.replace('\t', ' ').replace('\n', ' ')])
    where = append(piece, line)
    print(f'{phase} {edge} {key} -> {where}'.replace('  ', ' '))


def run_gate(stage, piece):
    ev = parse(load(piece))
    if not ev:
        return [f'no record for {piece}: nothing was written with ap-event']
    return problems(ev, stage)


def pr_info(repo, n):
    """REST, not `gh pr view`: the cloud gh refuses GraphQL (alameen, 2026-12-16)."""
    r = sh('gh', 'api', f'repos/{repo}/pulls/{n}')
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip()[:200])
    j = json.loads(r.stdout)
    return {'headRefName': j['head']['ref'], 'body': j.get('body') or ''}


def gate_pr(repo, n, stage):
    """Problems for PR n at stage ready|merge. A batch PR passes when every PR it lists has a complete record and a ready event."""
    info = pr_info(repo, n)
    head = info['headRefName']
    if not head.startswith('batch/'):
        return gate_piece(repo, slug(head), stage), [slug(head)]
    out, pieces = [], []
    for m in sorted(set(re.findall(r'#(\d+)', info['body'] or '')), key=int):
        try:
            h = pr_info(repo, m)['headRefName']
        except RuntimeError:
            continue
        if h.startswith('batch/') or h == head:
            continue
        pieces.append(slug(h))
        out += [f'#{m}: {p}' for p in gate_piece(repo, slug(h), 'merge')]
    return out, pieces


def gate_piece(repo, piece, stage):
    ev = parse(load(piece, repo))
    return problems(ev, stage) if ev else [f'no record for {piece}: nothing was written with ap-event']


def project_repos():
    here = os.path.join(os.path.dirname(os.path.realpath(__file__)), 'projects')
    out = set()
    for f in os.listdir(here) if os.path.isdir(here) else []:
        for line in open(os.path.join(here, f)):
            m = re.match(r'repo:\s*(\S+)', line)
            if m:
                out.add(m.group(1))
    return out


def hook():
    """PreToolUse hook for Bash: refuse a raw `gh pr ready|merge` on an autopilot project whose record is incomplete."""
    try:
        cmd = json.load(sys.stdin).get('tool_input', {}).get('command', '') or ''
    except Exception:
        return 0
    m = re.search(r'(?:^|[;&|(]\s*|\s)gh\s+pr\s+(ready|merge)\s+(\d+)([^;&|\n]*)', cmd)
    if not m or re.search(r'\bAP_GATE=off\b', cmd):
        return 0
    stage, n, rest = ('ready' if m[1] == 'ready' else 'merge'), m[2], m[3]
    r = re.search(r'(?:-R|--repo)[ =](\S+)', rest) or re.search(r'(?:-R|--repo)[ =](\S+)', cmd)
    repo = r[1] if r else repo_name()
    if repo not in project_repos():
        return 0
    try:
        probs, _ = gate_pr(repo, n, stage)
    except Exception as e:
        sys.stderr.write(f'autopilot-gate: could not read the run record ({e}); not blocking\n')
        return 0
    if probs:
        sys.stderr.write(f'Blocked: PR #{n} cannot be marked {stage} while its run record is incomplete:\n'
                         + '\n'.join('  ' + p for p in probs)
                         + '\nWrite the missing events with `ap-event <phase> start|end|skip <reason>`, then use '
                           f'`ap-event pr-{stage} {n}`.\n')
        return 2
    return 0


def selftest():
    repo, ok = repo_name(), True
    print(f'env={env_name()} agent={agent_name()} model={model_name() or "?"} repo={repo or "?"} branch={BRANCH}')
    if not repo:
        print('FAIL no GitHub repo found (set AP_REPO or run in a clone)')
        return 1
    rc, out, err = gh_api(f'repos/{repo}', '--jq', '.permissions.push')
    print(f'gh api reads the repo: {"ok" if rc == 0 else "FAIL " + err.strip()[:100]}')
    line = f'{now()}\tselftest\tintake\tpoint\t\t{env_name()}\t{agent_name()}\t{model_name()}\tselftest'
    try:
        n = remote_append(repo, 'selftest', [line])
        print(f'write to {BRANCH} through the contents API: ok ({n} line)')
    except Exception as e:
        print(f'write to {BRANCH} through the contents API: FAIL {e}')
        try:
            n = git_append('selftest', [line])
            print(f'write to {BRANCH} by git push: ok ({n} line)')
        except Exception as e2:
            ok = False
            print(f'write to {BRANCH} by git push: FAIL {e2}')
    return 0 if ok else 1


def pr_rest(repo, n, stage, flags):
    """`gh pr ready|merge` through REST: cloud sessions refuse GraphQL (alameen, 2026-12-16)."""
    if stage == 'ready':
        return sh('gh', 'api', '-X', 'POST', f'repos/{repo}/pulls/{n}/ccr/ready_for_review')
    method = next((m for m in ('merge', 'rebase', 'squash') if f'--{m}' in flags), 'squash')
    pr = json.loads(sh('gh', 'api', f'repos/{repo}/pulls/{n}').stdout)
    r = sh('gh', 'api', '-X', 'PUT', f'repos/{repo}/pulls/{n}/merge', '-f', f'merge_method={method}',
           '-f', f"sha={pr['head']['sha']}")
    if r.returncode == 0 and '--delete-branch' in flags and pr['head']['repo']['full_name'] == repo:
        sh('gh', 'api', '-X', 'DELETE', f"repos/{repo}/git/refs/heads/{pr['head']['ref']}")
    return r


def main(a):
    if not a or a[0] in ('-h', '--help'):
        print(__doc__)
        return 0
    cmd = a[0]
    if cmd == 'selftest':
        return selftest()
    if cmd == 'check':
        stage = a[1] if len(a) > 1 else 'ready'
        piece = slug(a[2]) if len(a) > 2 else piece_id()
        p = run_gate(stage, piece)
        print('\n'.join(['record incomplete for ' + stage + ':'] + ['  ' + x for x in p]) if p else f'record complete for {stage}')
        return 1 if p else 0
    if cmd == 'report':
        o = dict(zip(a[1::2], a[2::2])) if all(x.startswith('--') for x in a[1::2]) else {}
        pieces = load_all(o.get('--repo'), o.get('--dir'))
        report(pieces, float(o['--hours']) if '--hours' in o else None, gate='--no-gate' not in a)
        return 0
    if cmd == 'flush':
        print(flush(piece_id()))
        return 0
    if cmd == 'decision':
        if len(a) < 4:
            sys.exit('usage: ap-event decision "<question>" "<option taken>" <minutes waited>')
        write('decision', 'point', '', '|'.join(a[1:4]))
        return 0
    if cmd == 'ready':
        p = run_gate('ready', piece_id())
        if p:
            print('record incomplete for ready:\n' + '\n'.join('  ' + x for x in p))
            return 1
        write('ready', 'point', '', '')
        return 0
    if cmd in ('pr-ready', 'pr-merge'):
        n = a[1]
        repo = repo_name()
        stage = 'ready' if cmd == 'pr-ready' else 'merge'
        p, pieces = gate_pr(repo, n, stage)
        if p:
            print(f'record incomplete for {stage}:\n' + '\n'.join('  ' + x for x in p))
            return 1
        if stage == 'ready':
            write('ready', 'point', '', f'pr={n}', pieces[0])
        r = sh('gh', 'pr', 'ready' if stage == 'ready' else 'merge', n, '-R', repo, *a[2:])
        if r.returncode != 0 and 'GraphQL' in r.stderr:
            r = pr_rest(repo, n, stage, a[2:])
        sys.stdout.write(r.stdout)
        sys.stderr.write(r.stderr)
        if r.returncode == 0 and stage == 'merge':
            for pc in pieces:
                write('merge', 'point', '', f'pr={n}', pc)
        return r.returncode
    if cmd == 'gate-pr':
        p, _ = gate_pr(a[1], a[2], a[3] if len(a) > 3 else 'ready')
        print('\n'.join(['record incomplete:'] + ['  ' + x for x in p]) if p else 'record complete')
        return 1 if p else 0
    if cmd == 'hook':
        return hook()
    if cmd in PHASES:
        edge = a[1] if len(a) > 1 and a[1] in EDGES else 'point'
        rest = a[2:] if len(a) > 1 and a[1] in EDGES else a[1:]
        key = ''
        if '--key' in rest:
            i = rest.index('--key')
            key = rest[i + 1]
            rest = rest[:i] + rest[i + 2:]
        write(cmd, edge, key, ' '.join(rest))
        return 0
    sys.exit(f'ap-event: unknown command {cmd}')


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
