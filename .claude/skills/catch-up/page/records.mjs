// Shared by sync-tabs.mjs and lint-tabs.mjs: tab keys and how a record joins the cached list.

// Keys as the page numbers them: a tab's stored `key`, else <piece>-<n>, n counting that piece's tabs in file order.
export const keysOf = (records) => {
  const counts = {};
  return records.flatMap((r) => (Array.isArray(r?.tabs) ? r.tabs : []).map((t) => {
    const n = (counts[r.piece] = (counts[r.piece] ?? 0) + 1);
    return t?.key ?? `${r.piece}-${n}`;
  }));
};

// Gives every tab its key, stored on the tab, so a later record can never renumber it.
export const pinKeys = (records) => {
  const keys = keysOf(records);
  let i = 0;
  return records.map((r) => (Array.isArray(r?.tabs) ? { ...r, tabs: r.tabs.map((t) => ({ ...t, key: keys[i++] })) } : r));
};

const nextNumber = (records, piece) => 1 + Math.max(0, ...keysOf(records).filter((k) => k.startsWith(`${piece}-`)).map((k) => Number(k.slice(piece.length + 1)) || 0));
const bare = (record) => ({ ...record, tabs: record.tabs.map(({ key, ...tab }) => tab) });

// New records replace the same pr, else append. Tabs keep their keys; new tabs get the next number of their piece.
// A replacement is refused unless its key list is the old one, or the old one plus new tabs on the piece's last record.
export const upsert = (cache, incoming) => {
  const out = pinKeys(cache);
  const warnings = [];
  for (const record of incoming) {
    const fresh = bare(record);
    const at = Number.isInteger(record.pr) ? out.findIndex((r) => r.pr === record.pr) : -1;
    const old = at >= 0 ? out[at] : { tabs: [] };
    const before = old.tabs.map((t) => t.key);
    if (at >= 0) {
      const refuse = (why) => warnings.push(`PR #${record.pr}: kept the cached record, ${why}`);
      if (fresh.piece !== old.piece) { refuse(`the new one changes the piece from ${old.piece} to ${fresh.piece}`); continue; }
      if (fresh.tabs.length < before.length) { refuse(`the new one drops ${before.slice(fresh.tabs.length).join(', ')}`); continue; }
      if (fresh.tabs.length > before.length && out.findLastIndex((r) => r.piece === old.piece) !== at) { refuse('it adds tabs but is not its piece\'s last record'); continue; }
    }
    let n = nextNumber(out, fresh.piece);
    // A `fits` written into the cache later (a backfill) survives when the PR body has none.
    const tabs = fresh.tabs.map((t, i) => ({ ...t, ...(t.fits || !old.tabs[i]?.fits ? {} : { fits: old.tabs[i].fits }), key: before[i] ?? `${fresh.piece}-${n++}` }));
    const journey = fresh.journey ?? old.journey;
    const merged = { ...fresh, ...(journey ? { journey } : {}), tabs };
    if (at >= 0) out[at] = merged; else out.push(merged);
  }
  return { out, warnings };
};
