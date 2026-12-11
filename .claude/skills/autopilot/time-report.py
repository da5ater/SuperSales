# Where pieces spend their time: per step (stack start, verify, install, typecheck, agents...) across a project's
# Claude Code transcripts. Usage: python3 time-report.py [project-dir-glob] [step ...]   (step names print examples)
import json, glob, re, collections, datetime as dt, os, sys
H = os.path.expanduser('~/.claude/projects/')
P = sys.argv.pop(1) if len(sys.argv) > 1 and '*' in sys.argv[1] else '-home-mohamed-Personal-alameen*'
files = glob.glob(H + P + '/*.jsonl') + glob.glob(H + P + '/*/subagents/*.jsonl')
def ts(s): return dt.datetime.fromisoformat(s.replace('Z', '+00:00'))
CATS = [
 ('verify-run', r'verify\.mjs|/verify/[a-z-]+\.mjs|skills/verify'),
 ('stack-up', r'\bup\.sh|docker compose up|compose .*up -d|dev/up'),
 ('stack-down', r'down\.sh|compose .*down'),
 ('install', r'yarn install|yarn$|npm (ci|install)|warm\.sh'),
 ('typecheck', r'typecheck|tsc\b|tsgo'),
 ('unit-tests', r'jest|vitest|nx (run|test)[^|]*test|yarn test'),
 ('lint', r'eslint|nx [^|]*lint|oxlint|prettier'),
 ('build', r'nx [^|]*build|yarn build|vite build|twenty .*build'),
 ('app-deploy', r'app:(sync|dev|deploy)|twenty (app|deploy)|sync-app|deploy\.mjs'),
 ('handoff/playwright', r'playwright|click-all|handoff'),
 ('ci-wait', r'gh (pr checks|run watch|run view)|--watch'),
 ('seed', r'seed'),
 ('git/gh', r'^\s*(git|gh)\b'),
]
def cat(cmd):
    c = cmd.replace('heavy.sh', '')
    for n, rx in CATS:
        if re.search(rx, c): return n
    return 'other-bash'
def agentcat(d):
    d = d.lower()
    for n, k in [('agent:verifier', 'verif'), ('agent:reviewer', 'review'), ('agent:fix', 'fix'), ('agent:panel', 'architect|panel|design|plan'), ('agent:builder', 'build|implement'), ('agent:explore', 'explor|trace|read|mine|research')]:
        if re.search(k, d): return n
    return 'agent:other'
tot = collections.Counter(); cnt = collections.Counter(); ex = collections.defaultdict(list)
for f in files:
    pend = {}; bg = {}
    for line in open(f):
        try: r = json.loads(line)
        except Exception: continue
        if not r.get('timestamp'): continue
        t = ts(r['timestamp']); c = (r.get('message') or {}).get('content')
        if not isinstance(c, list):
            if isinstance(c, str):
                for tid in re.findall(r'<task-id>([a-z0-9]+)</task-id>', c):
                    if tid in bg:
                        s, lab, cmd = bg.pop(tid); d = (t - s).total_seconds()
                        if d < 4 * 3600: tot[lab] += d; cnt[lab] += 1; ex[lab].append((d, cmd))
            continue
        for b in c:
            if b.get('type') == 'tool_use':
                i = b.get('input', {})
                if b['name'] == 'Bash': pend[b['id']] = (t, cat(i.get('command', '')), i.get('command', '')[:2000].replace('\n', ' '), True)
                elif b['name'] in ('Agent', 'Task'): pend[b['id']] = (t, agentcat(i.get('description', '')), i.get('description', ''), False)
            elif b.get('type') == 'tool_result' and b.get('tool_use_id') in pend:
                s, lab, cmd, isb = pend.pop(b['tool_use_id'])
                txt = json.dumps(b.get('content'))
                m = re.search(r'background with ID: ([a-z0-9]+)', txt)
                m2 = re.search(r'agentId: ([a-z0-9]+)', txt)
                if m: bg[m.group(1)] = (s, lab, cmd); continue
                if m2 and not isb: bg[m2.group(1)] = (s, lab, cmd); continue
                d = (t - s).total_seconds()
                if d < 4 * 3600: tot[lab] += d; cnt[lab] += 1; ex[lab].append((d, cmd))
            elif b.get('type') == 'text':
                for tid in re.findall(r'<task-id>([a-z0-9]+)</task-id>', b.get('text', '')):
                    if tid in bg:
                        s, lab, cmd = bg.pop(tid); d = (t - s).total_seconds()
                        if d < 4 * 3600: tot[lab] += d; cnt[lab] += 1; ex[lab].append((d, cmd))
print(f'{len(files)} transcripts')
print(f'{"step":22}{"hours":>7}{"runs":>6}{"median min":>11}{"max min":>9}')
for lab, s in tot.most_common():
    ds = sorted(d for d, _ in ex[lab]); med = ds[len(ds) // 2]
    print(f'{lab:22}{s/3600:7.1f}{cnt[lab]:6}{med/60:11.1f}{ds[-1]/60:9.1f}')
for lab in sys.argv[1:]:
    print('\n==', lab)
    for d, c in sorted(ex[lab], reverse=True)[:12]: print(f'{d/60:6.1f}  {c}')
