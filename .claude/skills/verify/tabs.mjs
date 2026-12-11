// Opens a record page tab by its title, on the full page or in the side panel (the visible one last on the
// page is the side panel's). A tab that does not fit sits under Twenty's "+N More" button. Only the full page
// puts the tab in the URL hash, so callers wait for what the tab shows, not for the URL. On the full page
// Twenty pins the first tab as the left panel, so that one is a tab only in the side panel.
const MORE = '[data-testid="tab-tab-more-button"]';

export const recordTabs = (page) => page.locator(`[data-testid^="tab-"]:not(${MORE})`).filter({ visible: true });

// `shows` is a locator the tab shows: the click is repeated until it is visible, since a side panel that is
// still opening can reset itself to its first tab after the click (Twenty marks the active tab only in style).
export const openTab = async (page, title, { shows } = {}) => {
  await recordTabs(page).first().waitFor();
  for (let attempt = 1; ; attempt += 1) {
    const tab = recordTabs(page).filter({ hasText: new RegExp(`^${title}$`) }).last();
    if (await tab.count()) {
      await tab.click();
    } else {
      const more = page.locator(MORE).filter({ visible: true }).last();
      if (!(await more.count())) throw new Error(`no ${title} tab on this record page`);
      await more.click();
      await page.getByText(title, { exact: true }).filter({ visible: true }).last().click();
    }
    if (!shows) return;
    try { await shows.waitFor({ state: 'visible', timeout: 5000 }); return; }
    catch (error) { if (attempt === 3) throw new Error(`the ${title} tab did not open: ${error.message.split('\n')[0]}`); }
  }
};
