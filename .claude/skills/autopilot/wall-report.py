# Where a piece's wall-clock time went: waiting on background work, waiting on the user, model work, commands.
# Usage: python3 wall-report.py ['<project-dir-glob>']   (default: alameen and its worktrees)
import json, glob, re, collections, datetime as dt, os, sys
H = os.path.expanduser('~/.claude/projects/')
CATS = [
 ('verify-run', r'verify\.mjs|/verify/[a-z-]+\.mjs|skills/verify'),
 ('stack-up', r'\bup\.sh|docker compose up|compose .*up -d|dev/up'),
 ('install', r'yarn install|yarn$|npm (ci|install)|warm\.sh'),
 ('typecheck/test/lint/build', r'typecheck|tsc\b|tsgo|jest|vitest|nx |yarn test|eslint|yarn build'),
 ('handoff/playwright', r'playwright|click-all|handoff'),
 ('ci-wait', r'gh (pr checks|run watch|run view)|--watch'),
 ('sleep/wait', r'\bsleep \d|tail --pid|until |while '),
 ('git/gh', r'^\s*(cd [^;&]+(&&|;)\s*)?(git|gh)\b'),
]
def cat(cmd):
    c = cmd.replace('heavy.sh', '')
    for n, rx in CATS:
        if re.search(rx, c): return 'bash:' + n
    return 'bash:other'
def ts(s): return dt.datetime.fromisoformat(s.replace('Z', '+00:00'))
rows = []
G = collections.Counter()
for d in sorted(glob.glob(H + (sys.argv[1] if len(sys.argv)>1 else '-home-mohamed-Personal-alameen*'))):
    name = d.split('alameen')[-1].replace('--claude-worktrees-', '') or 'MAIN'
    for f in sorted(glob.glob(d + '/*.jsonl')):
        tot = collections.Counter(); prev = None; tools = {}; first = last = None; prevkind = None
        for line in open(f):
            try: r = json.loads(line)
            except Exception: continue
            if not r.get('timestamp') or r.get('isSidechain'): continue
            t = ts(r['timestamp']); typ = r.get('type')
            if typ not in ('user', 'assistant'): continue
            c = (r.get('message') or {}).get('content')
            kind = None
            if typ == 'assistant':
                kind = 'model'
                if isinstance(c, list):
                    for b in c:
                        if b.get('type') == 'tool_use':
                            i = b.get('input', {})
                            n = b['name']
                            lab = cat(i.get('command', '')) if n == 'Bash' else ('agent' if n in ('Agent', 'Task') else ('ask-user' if n == 'AskUserQuestion' else 'tool:other'))
                            if n == 'Bash' and i.get('run_in_background'): lab = 'tool:other'
                            tools[b['id']] = lab
            else:
                txt = c if isinstance(c, str) else ' '.join((b.get('text') or '') if b.get('type') == 'text' else '' for b in c)
                res = [b for b in c if b.get('type') == 'tool_result'] if isinstance(c, list) else []
                if res:
                    kind = tools.get(res[0].get('tool_use_id'), 'tool:other')
                elif 'task-notification' in txt or 'side-sessions-event' in txt or 'ci-monitor-event' in txt or 'system-reminder' in txt[:40]:
                    kind = 'idle:waiting-on-background'
                else:
                    kind = 'idle:waiting-on-human'
            if prev is not None:
                g = (t - prev).total_seconds()
                tot[kind] += g
            prev = t; first = first or t; last = t
        if first is None: continue
        wall = (last - first).total_seconds()
        if wall < 600: continue
        rows.append((name, os.path.basename(f)[:8], first, wall, tot))
        for k, v in tot.items(): G[k] += v
print(f'{"piece":34}{"start":>12}{"wall h":>7}{"human":>7}{"bg-wait":>8}{"model":>7}{"agent":>7}{"bash":>7}{"ask":>6}')
for name, sid, first, wall, tot in sorted(rows, key=lambda r: r[2]):
    bash = sum(v for k, v in tot.items() if k.startswith('bash:'))
    h = lambda x: f'{x/3600:.1f}'
    print(f'{(name+" "+sid)[:33]:34}{first.astimezone().strftime("%m-%d %H:%M"):>12}{h(wall):>7}{h(tot["idle:waiting-on-human"]):>7}{h(tot["idle:waiting-on-background"]):>8}{h(tot["model"]):>7}{h(tot["agent"]):>7}{h(bash):>7}{h(tot["ask-user"]):>6}')
S = sum(G.values())
print('\nALL SESSIONS wall-clock split')
for k, v in G.most_common(): print(f'{k:32}{v/3600:7.1f} h {100*v/S:5.1f}%')
