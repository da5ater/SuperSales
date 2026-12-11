// New on a table's list page, driven so the name typed next is not lost. Not for New on a board or Add New on a
// record page's tab or card: Twenty reloads no list after those (measured), so nothing races the name there.
//
// After a create Twenty reloads the list on its own, about 300 ms later on an idle machine and later under load.
// A script types the new record's name inside that window. When the reload reads the row while the name's save
// is still in flight and its answer lands after the save's answer, the client keeps the older, empty name: the
// server has the name, the side panel and the row show none until a page reload (#136, measured: 5 of 8 runs
// failed at person-in-table this way). A person never types that fast. So `click` the New control through here
// and type only once it returns: it waits for the create's answer and then for the list's reload to answer
// with the new record in it. Returns the new record's id.
const operation = (response) => {
  const request = response.request();
  if (request.method() !== 'POST' || !request.url().endsWith('/graphql')) return null;
  try { return request.postDataJSON(); } catch { return null; }
};

export const newRecord = async (page, click, { seconds = 20 } = {}) => {
  let id = null;
  const seen = [];
  let done;
  const reloaded = new Promise((resolve) => { done = resolve; });
  const onResponse = async (response) => {
    const sent = operation(response);
    if (!sent?.operationName) return;
    try {
      if (!id && /^CreateOne/.test(sent.operationName)) {
        id = Object.values((await response.json()).data ?? {})[0]?.id ?? null;
      } else if (id) {
        const has = (await response.text()).includes(id);
        seen.push(`${sent.operationName} ${JSON.stringify(sent.variables ?? {}).slice(0, 120)}${has ? ' (has it)' : ''}`);
        // limit 1 is Twenty's read of the top row alone, sent before the reload; it is not the list.
        if (has && /^FindMany/.test(sent.operationName) && sent.variables?.limit !== 1) done();
      }
    } catch { /* the page navigated away before the body was read: not the answer we wait for */ }
  };
  page.on('response', onResponse);
  let timer;
  try {
    await click();
    await Promise.race([
      reloaded,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(id
          ? `Twenty did not reload the list with the new record ${id} within ${seconds}s of its create; answers since: ${seen.join(' | ') || 'none'}`
          : `no CreateOne answer within ${seconds}s of the click`)), seconds * 1000);
      }),
    ]);
    return id;
  } finally {
    clearTimeout(timer);
    page.off('response', onResponse);
  }
};
