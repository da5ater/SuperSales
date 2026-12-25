// The القرارات queue on اليوم, as the steps read it (features/decisions.md). A decision's row carries its key
// (`module.type.recordId`) in its data-testid (the one data attribute a front component can set), so a step
// finds a row by the record, not by text that other rows (a buyer's name in a match line and in a follow-up) share.
export const callKey = (taskId) => `crm.call.due.${taskId}`;
export const escalationKey = (taskId) => `crm.call.escalation.${taskId}`;
export const matchKey = (matchId) => `crm.match.new.${matchId}`;
export const notReadyKey = (listingId) => `vivia.listing.notReady.${listingId}`;
export const brokerKey = (personId) => `crm.broker.suspected.${personId}`;
export const followUpKey = (personId) => `crm.followUp.due.${personId}`;
// step: nudge | escalation | close
export const leadKey = (step, taskId) => `crm.lead.${step}.${taskId}`;
export const bookingKey = (personId) => `crm.booking.today.${personId}`;
export const toBookKey = (personId) => `crm.viewing.toBook.${personId}`;

export const decisionRow = (page, key) => page.locator(`[data-testid="decision-${key}"]`);

// The queue has answered: a row's button, or the empty line. Until then the widget says it is loading.
export const queueLoaded = (page) => page.getByText(/^(No decisions right now|Skip)$/).first().waitFor({ state: 'visible', timeout: 30000 });

// Opens اليوم from the menu and reloads, so what shows is what the server answers now, never the client's copy.
export const openToday = async (page) => {
  await page.getByText('Today', { exact: true }).first().click();
  await page.waitForURL(/\/page\/[0-9a-f-]{36}/);
  await page.reload();
  await queueLoaded(page);
};

export const expectDecision = async (page, key, what) => {
  try { await decisionRow(page, key).first().waitFor({ state: 'visible', timeout: 15000 }); }
  catch { throw new Error(`expected: ${what}`); }
};

// The queue is loaded (openToday), so an absent row is absent from the page; the page shows only the top 50,
// so the server's whole answer (`queueKeys` from workspaceApi) must not hold the key either.
export const expectNoDecision = async (page, key, what, queueKeys) => {
  if (await decisionRow(page, key).count()) throw new Error(`${what}: the row is still on اليوم after a reload`);
  if ((await queueKeys()).includes(key)) throw new Error(`${what}: ${key} is still in the server's whole queue`);
};

// Text of a probe that must not be anywhere in the queue (its line holds the name inside a <bdi>).
export const expectNoDecisionText = async (page, texts, where) => {
  for (const text of texts) {
    if (await page.getByText(text).filter({ visible: true }).count()) throw new Error(`${where} shows "${text}"`);
  }
};

export const agentWork = async (page, locale = 'en') => {
  const english = locale === 'en';
  await page.getByText(english ? 'Assistant activity' : 'شغل المساعد', { exact: true }).filter({ visible: true }).first().click();
  await page.getByText(english ? 'Today’s calls' : 'مكالمات النهارده', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 });
};
