import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, TEST, untilServer, workspaceApi } from './api.mjs';
import { SAMPLE_LISTING } from './listing-media.mjs';
import { checkShootBrief } from './shoot-brief.mjs';
import { openTab } from './tabs.mjs';

const flat = 'بيع شقة وسط البلد (عينة)';
const offsetDate = (day, days) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
const path = '/marketing-campaigns';
const control = (page, key) => page.getByTestId(`marketing-${key}`);
const card = (page, id) => control(page, `card-${id}`);
const menu = (page, label) => page.locator('a[href^="/page/"]').filter({ hasText: label }).first();

const signInArabic = async (page, account, FRONT, zw) => {
  page.setDefaultTimeout(20000);
  await page.goto(`${FRONT}/welcome`);
  await page.getByPlaceholder(zw('البريد الإلكتروني')).fill(account.email);
  await page.getByRole('button', { name: 'استمر', exact: true }).click();
  const password = page.getByPlaceholder(zw('كلمة السر'));
  await password.fill(account.password);
  await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click();
  await password.waitFor({ state: 'hidden' });
  await menu(page, 'اليوم').waitFor();
  await page.locator('html[lang="ar-SA"][dir="rtl"]').waitFor();
};

const create = async (page, { assigneeId, dueDate, blocker }, onListing = false) => {
  await control(page, 'new').press('Enter');
  if (!onListing) await control(page, 'listing').selectOption(SAMPLE_LISTING);
  await control(page, 'assignee').selectOption(assigneeId);
  await control(page, 'due').fill(dueDate);
  await control(page, 'blocker').fill(blocker);
  await control(page, 'save').click();
  await control(page, 'save').waitFor({ state: 'hidden' });
};

const checkCard = async (page, id, { name, dueDate, blocker }, stage, action) => {
  const row = card(page, id);
  await row.waitFor();
  assert.equal(await row.evaluate((node) => getComputedStyle(node).direction), 'rtl');
  for (const text of [flat, name]) await row.locator('bdi', { hasText: text }).first().waitFor();
  for (const text of [dueDate, blocker, action].filter(Boolean)) assert.ok((await row.innerText()).includes(text), `card is missing ${text}`);
  assert.equal(await control(page, `stage-${id}`).innerText(), stage);
  await page.waitForFunction((id) => {
    const photo = document.querySelector(`[data-testid="marketing-thumbnail-${id}"]`);
    return photo?.naturalWidth > 0;
  }, id);
  const technical = control(page, `technical-${id}`);
  assert.equal(await technical.isVisible(), false);
  assert.ok(!(await row.innerText()).includes(id));
  await control(page, `details-${id}`).press('Enter');
  await technical.waitFor();
  assert.ok((await technical.innerText()).includes(id));
  await control(page, `details-${id}`).press('Enter');
  await technical.waitFor({ state: 'hidden' });
};

const openPropertyAndReturn = async (page, id, property, shot) => {
  const button = control(page, `property-${id}`).and(page.getByRole('button', { name: 'افتح العقار' }));
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: desktop.width, height: 320 });
  await control(page, `edit-${id}`).focus();
  await page.keyboard.press('Tab');
  await button.and(page.locator(':focus')).waitFor();
  await button.scrollIntoViewIfNeeded();
  const position = (node) => {
    let offset = 0;
    for (let el = node.parentElement; el; el = el.parentElement) {
      if (/^(auto|scroll)$/.test(getComputedStyle(el).overflowY)) offset += el.scrollTop;
    }
    return { offset, top: node.getBoundingClientRect().top };
  };
  const before = await button.evaluate(position);
  assert.ok(before.offset > 0, 'Open property must start on a scrolled board');
  const board = page.url();
  await page.keyboard.press('Enter');
  await page.waitForURL(new RegExp(`/object/property/${property.id}`));
  await page.getByText(property.name, { exact: true }).first().waitFor();
  await shot(page, 'marketing-property');
  await page.goBack();
  await page.waitForURL(board);
  await control(page, 'week-cards').waitFor();
  assert.equal(await control(page, 'week').innerText(), 'الأسبوع ده (محدد)');
  await button.and(page.locator(':focus')).waitFor();
  const after = await button.evaluate(position);
  assert.ok(Math.abs(after.offset - before.offset) < 2 && Math.abs(after.top - before.top) < 2,
    `property Back changed scroll from ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
  console.log(`     property Back restored this week, focus and ${after.offset}px scroll`);
  await shot(page, 'marketing-return');
  await page.setViewportSize(desktop);
};

export const marketingSteps = ({ FRONT, SERVER, DEV, shot, zw }) => {
  const { graphql, route, signIn, untilSaved, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const accounts = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours;
  const run = Date.now();
  const first = `مستنيين المفتاح ${run}`;
  const second = `تصوير تاني ${run}`;
  const ids = new Set();
  const withdrawalId = randomUUID();
  const probes = async () => {
    const markers = `{ blocker: { in: ${JSON.stringify([first, second])} } }`;
    const filter = ids.size ? `{ or: [${markers}, { id: { in: ${JSON.stringify([...ids])} } }] }` : markers;
    const { marketingCampaigns } = await gql(`{ marketingCampaigns(filter: ${filter}) {
      edges { node { id listingId assigneeId blocker stage revision } }
    } }`);
    return marketingCampaigns.edges.map(({ node }) => ({ ...node, blocker: node.blocker ?? '' }));
  };
  const effects = async (listingId = SAMPLE_LISTING) => {
    const { posts, mediaSends, decisionMarks } = await gql(`{
      posts(filter: { listingId: { eq: "${listingId}" } }, orderBy: [{ id: AscNullsLast }]) {
        totalCount edges { node { id status externalPostId postedAt } }
      }
      mediaSends { totalCount }
      decisionMarks { totalCount }
    }`);
    return { posts, mediaSends, decisionMarks };
  };
  const checkWithdrawal = async (shoot) => {
    await gql(`mutation { createListing(data: {
      id: "${withdrawalId}", name: "عرض تجربة سحب ${run}", dealType: SALE, status: AVAILABLE
    }) { id } }`);
    const baseline = await effects(withdrawalId);
    assert.equal(baseline.posts.totalCount, 0);
    const request = { action: 'create', id: randomUUID(), listingId: withdrawalId, ...shoot };
    ids.add(request.id);
    const created = await route(path, request, 'owner');
    assert.ok(created.ok, `could not create the withdrawal probe: ${created.reason}`);
    const saved = created.board.campaigns.find((row) => row.id === request.id);
    assert.equal(saved.stage, 'PLAN');
    const { updateListing } = await gql(`mutation { updateListing(id: "${withdrawalId}", data: { status: WITHDRAWN }) { status } }`);
    assert.equal(updateListing.status, 'WITHDRAWN');

    const update = { ...request, action: 'update', stage: 'SCHEDULED', revision: saved.revision, updatedAt: saved.updatedAt };
    const another = { ...request, id: randomUUID() };
    ids.add(another.id);
    for (const change of [update, another]) {
      assert.deepEqual(await route(path, change, 'owner'), { ok: false, reason: 'unavailable' });
    }
    assert.deepEqual(await route('/shoot-brief', {
      action: 'read', campaignId: request.id, listingId: withdrawalId,
    }, 'owner'), { ok: false, reason: 'unavailable' });
    const latest = await route(path, { action: 'list' }, 'owner');
    assert.ok(latest.ok);
    assert.ok(!latest.board.listings.some((row) => row.id === withdrawalId));
    assert.ok(!latest.board.campaigns.some((row) => row.listingId === withdrawalId));
    const { marketingCampaigns, listings } = await gql(`{
      marketingCampaigns(filter: { listingId: { eq: "${withdrawalId}" } }) {
        edges { node { id name listingId assigneeId dueDate blocker stage revision updatedAt } }
      }
      listings(filter: { id: { eq: "${withdrawalId}" } }) { edges { node { status } } }
    }`);
    assert.deepEqual(listings.edges, [{ node: { status: 'WITHDRAWN' } }]);
    assert.deepEqual(marketingCampaigns.edges, [{ node: saved }]);
    assert.deepEqual(await effects(withdrawalId), baseline, 'the withdrawn listing produced a post, send or decision');
    console.log('     withdrawal hid the listing and shoot, rejected create and update, and preserved the saved shoot');
  };
  const access = async (create, update) => {
    const { id } = update;
    const query = `{ marketingCampaigns(filter: { id: { eq: "${id}" } }) { edges { node { id blocker } } } }`;
    assert.equal((await gql(query)).marketingCampaigns.edges[0].node.blocker, first);
    assert.deepEqual((await graphql(TEST, query)).marketingCampaigns.edges, []);
    for (const seat of ['agent', 'outsider']) {
      for (const body of [{ action: 'list' }, create, update]) {
        assert.deepEqual(await route(path, body, seat), { ok: false, reason: 'forbidden' }, `${seat} ${body.action}`);
      }
      const response = await fetch(`${SERVER}/graphql`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${await signIn(seat)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      });
      const result = await response.json();
      assert.ok(!result.data?.marketingCampaigns?.edges?.length &&
        (result.errors?.length || result.data?.marketingCampaigns?.edges?.length === 0), `${seat} read a campaign`);
    }
  };

  return [{
    name: 'marketing-shared-shoot',
    async run({ page }) {
      const contexts = [];
      const errors = [];
      const session = async (account) => {
        const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
        contexts.push(context);
        const tab = await context.newPage();
        tab.on('pageerror', (error) => errors.push(error.message));
        tab.on('console', (message) => {
          if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(message.text());
        });
        tab.on('response', (response) => {
          const { origin, pathname } = new URL(response.url());
          if (response.status() >= 400 && [FRONT, SERVER].includes(origin)) errors.push(`${response.status()} ${pathname}`);
        });
        await signInArabic(tab, account, FRONT, zw);
        return tab;
      };

      try {
        const owner = await session(accounts.owner);
        const partner = await session(accounts.dad);
        const { listings, workspaceMembers } = await gql(`{
          listings(filter: { id: { eq: "${SAMPLE_LISTING}" } }) { edges { node { name status property { id name } } } }
          workspaceMembers(filter: { userEmail: { eq: ${JSON.stringify(accounts.dad.email)} } }) { edges { node { id } } }
        }`);
        const listing = listings.edges[0].node;
        assert.equal(listing.name, flat);
        assert.equal(listing.status, 'AVAILABLE');
        await untilServer('a public thumbnail for the sample flat', async () => {
          const { medias } = await gql(`{ medias(filter: { listingId: { eq: "${SAMPLE_LISTING}" },
            visibility: { eq: PUBLIC }, kind: { eq: PHOTO } }) { edges { node { thumbnail { url } } } } }`);
          return medias.edges.some(({ node }) => node.thumbnail?.[0]?.url);
        }, true);
        const result = await route(path, { action: 'list' }, 'owner');
        assert.ok(result.ok, `owner cannot load campaigns: ${result.reason}`);
        const { board } = result;
        const dad = board.members.find((member) => member.id === workspaceMembers.edges[0].node.id);
        assert.ok(dad?.name, 'Dad must be available for assignment');
        const shoot = { assigneeId: dad.id, dueDate: board.today, blocker: first };
        const baseline = await effects();
        assert.ok(baseline.posts.totalCount > 0, 'the sample flat must already have its post');

        await menu(owner, 'التسويق').click();
        await control(owner, 'cards').waitFor();
        assert.equal(await control(owner, 'all').innerText(), 'الكل (محدد)');
        await control(owner, 'week').press('Enter');
        await control(owner, 'week-cards').waitFor();
        assert.equal(await control(owner, 'week').innerText(), 'الأسبوع ده (محدد)');
        assert.equal(await control(owner, 'all').innerText(), 'الكل');
        await create(owner, shoot);
        const [saved] = await untilServer('the Downtown shoot', probes, (rows) => rows.length === 1);
        const { id } = saved;
        ids.add(id);
        assert.deepEqual(saved, { id, listingId: SAMPLE_LISTING, assigneeId: dad.id, blocker: first, stage: 'PLAN', revision: 1 });
        await checkCard(owner, id, { ...shoot, name: dad.name }, 'خطة', 'حلّ العائق');
        await shot(owner, 'marketing-plan');
        const request = { action: 'create', id, listingId: SAMPLE_LISTING, ...shoot };
        const retry = await route(path, request, 'owner');
        assert.equal(retry.ok, true);
        assert.deepEqual(await probes(), [saved]);
        console.log('     create retry kept one shoot at revision 1');
        await openPropertyAndReturn(owner, id, listing.property, shot);

        const { listingId, revision, updatedAt } = retry.board.campaigns.find((campaign) => campaign.id === id);
        const update = { action: 'update', id, ...shoot, listingId, revision, updatedAt, stage: 'EDIT' };
        await access(request, update);
        await menu(partner, 'اليوم').click();
        await partner.waitForURL(/\/page\//);
        await partner.reload();
        await openTab(partner, 'التسويق', { shows: card(partner, id) });
        await checkCard(partner, id, { ...shoot, name: dad.name }, 'خطة', 'حلّ العائق');
        const plan = card(partner, id);
        await plan.getByTestId('shoot-brief-' + id).press('Enter');
        const blank = plan.getByTestId('shoot-hook1');
        assert.equal(await blank.inputValue(), '');
        await blank.press('Escape');
        await blank.waitFor({ state: 'hidden' });
        console.log('     Today opened the same campaign with an empty manual brief');
        const edit = control(partner, `edit-${id}`);
        await edit.press('Enter');
        const blocker = control(partner, 'blocker');
        await blocker.clear();
        assert.equal(await blocker.inputValue(), '');
        await blocker.press('Escape');
        await blocker.waitFor({ state: 'hidden' });
        assert.deepEqual(await probes(), [saved]);
        await edit.press('Enter');
        assert.equal(await blocker.inputValue(), first);
        const stage = control(partner, 'stage');
        assert.deepEqual(await stage.locator('option').allTextContents(), ['خطة', 'مونتاج', 'مراجعة', 'مجدول', 'متابعة']);
        await blocker.clear();
        const revisedDue = offsetDate(shoot.dueDate, new Date(shoot.dueDate).getUTCDay() === 5 ? -1 : 1);
        await control(partner, 'due').fill(revisedDue);
        await stage.selectOption('EDIT');
        await control(partner, 'save').click();
        await untilSaved('marketingCampaigns', id, 'stage revision dueDate', { stage: 'EDIT', revision: 2, dueDate: revisedDue });
        await control(partner, 'save').waitFor({ state: 'hidden' });
        const editing = { name: dad.name, dueDate: revisedDue };
        await checkCard(partner, id, editing, 'مونتاج', 'جهّز المونتاج');
        await shot(partner, 'marketing-partner-edit');
        await owner.reload();
        await checkCard(owner, id, editing, 'مونتاج', 'جهّز المونتاج');
        const edited = { ...saved, stage: 'EDIT', blocker: '', revision: 2 };
        assert.deepEqual(await route(path, update, 'owner'), { ok: false, reason: 'conflict' });
        assert.deepEqual(await probes(), [edited]);
        assert.deepEqual(await effects(), baseline, 'editing changed the posts, sends or decisions');

        await partner.goto(`${FRONT}/object/listing/${SAMPLE_LISTING}`);
        await openTab(partner, 'التسويق', { shows: card(partner, id) });
        await checkCard(partner, id, editing, 'مونتاج', 'جهّز المونتاج');
        await checkShootBrief({ owner, partner, id, route, shot, gql, removeEventsAbout });
        assert.deepEqual(await probes(), [edited]);
        assert.deepEqual(await effects(), baseline, 'drafting the brief changed posts, sends or decisions');
        const later = offsetDate(board.today, 14);
        await create(partner, { ...shoot, dueDate: later, blocker: second }, true);
        const rows = await untilServer('two distinct shoots', probes, (rows) => rows.length === 2);
        const another = rows.find((row) => row.blocker === second);
        ids.add(another.id);
        assert.notEqual(another.id, id);
        assert.equal(another.listingId, SAMPLE_LISTING);
        assert.deepEqual(rows.find((row) => row.id === id), edited);
        await partner.goto(`${FRONT}/object/marketingCampaign/${another.id}`);
        await checkCard(partner, another.id, { name: dad.name, dueDate: later, blocker: second }, 'خطة', 'حلّ العائق');
        assert.equal(await partner.getByTestId(/^marketing-card-/).count(), 1);
        await shot(partner, 'marketing-campaign-record');
        await owner.reload();
        await card(owner, another.id).waitFor();
        await card(owner, id).waitFor();
        await shot(owner, 'marketing-two-shoots');
        await control(owner, 'week').click();
        await control(owner, 'week-cards').waitFor();
        await card(owner, id).waitFor();
        assert.equal(await card(owner, another.id).count(), 0);
        await control(owner, `edit-${id}`).click();
        await control(owner, 'blocker').fill(first);
        await gql(`mutation { updateMarketingCampaign(id: "${id}", data: { stage: REVIEW }) { id } }`);
        await control(owner, 'save').click();
        await control(owner, 'error').filter({ hasText: 'حد عدّل الحملة' }).waitFor();
        assert.deepEqual((await probes()).find((row) => row.id === id), { ...edited, stage: 'REVIEW' });
        console.log('     stale save rejected, review preserved at revision 2');
        await control(owner, 'cancel').click();
        await control(owner, `stage-${id}`).filter({ hasText: 'مراجعة' }).waitFor();
        await control(owner, `edit-${id}`).click();
        await control(owner, 'stage').selectOption('SCHEDULED');
        await control(owner, 'save').click();
        await untilSaved('marketingCampaigns', id, 'stage revision dueDate', { stage: 'SCHEDULED', revision: 3, dueDate: revisedDue });
        await control(owner, 'save').waitFor({ state: 'hidden' });
        console.log('     fresh save scheduled the shoot at revision 3');
        await checkWithdrawal(shoot);
        assert.deepEqual(await effects(), baseline, 'planning changed the posts, sends or decisions');
        console.log('     posts, media send count and decision count unchanged');
        assert.deepEqual(errors, [], 'browser errors in the Arabic sessions');
      } catch (error) {
        for (const [i, context] of contexts.entries()) {
          await shot(context.pages()[0], `FAIL-marketing-${i}`).catch(() => {});
        }
        throw error;
      } finally {
        const closed = await Promise.allSettled(contexts.map((context) => context.close()));
        // A save can reach the server before a failing UI assertion records its id.
        for (const row of await probes()) ids.add(row.id);
        if (ids.size) {
          const filter = `{ id: { in: ${JSON.stringify([...ids])} } }`;
          await gql(`mutation { deleteMarketingCampaigns(filter: ${filter}) { id } }`);
          assert.equal((await gql(`{ marketingCampaigns(filter: ${filter}) { totalCount } }`)).marketingCampaigns.totalCount, 0);
        }
        const listingFilter = `{ id: { eq: "${withdrawalId}" } }`;
        await gql(`mutation { deleteListings(filter: ${listingFilter}) { id } }`);
        await removeEventsAbout([...ids, withdrawalId]);
        assert.equal((await gql(`{ listings(filter: ${listingFilter}) { totalCount } }`)).listings.totalCount, 0);
        console.log('     cleanup verified no probe campaigns or withdrawal listing remain');
        for (const result of closed) if (result.status === 'rejected') throw result.reason;
      }
    },
  }];
};

const src = 'packages/twenty-apps/alameen/src';
export const group = {
  name: 'marketing', order: 231, steps: marketingSteps,
  scope: [
    { glob: '.claude/skills/verify/shoot-brief.mjs', why: 'exercise the same Downtown campaign and its cleanup' },
    { glob: `${src}/marketing/brief/*`, why: 'brief editor, suggestions and persistence' },
    { glob: `${src}/logic-functions/shoot-brief.logic-function.ts`, why: 'authenticated brief reads and saves' },
    { glob: `${src}/{vivia/answer,fields/type-facts,jobs/freshness}.ts`, why: 'recognized questions and current evidence' },
    { glob: '.claude/skills/verify/tabs.mjs', why: 'open Marketing on Today and the listing' },
    { glob: `${src}/marketing/*.{ts,tsx}`, why: 'planning, stages and this week in Cairo' },
    { glob: `${src}/{objects,fields,logic-functions,page-layouts}/marketing*.ts`, why: 'campaigns, the listing relation, route and board' },
    { glob: `${src}/page-layouts/{listing-record-page,today}.page-layout.ts`, why: 'the two embedded boards' },
    { glob: `${src}/front-components/{marketing.front-component.tsx,marketing-campaign.front-component.tsx,app-route.ts,serialized-value.ts}`, why: 'card controls and saves' },
    { glob: `${src}/pulse/{io,new-listings}.ts`, why: 'public listing covers' },
    { glob: `${src}/decisions/display.ts`, why: 'listing display helpers used by the cover reader' },
    { glob: `${src}/objects/{listing,property,media,post,media-send,decision-mark}.object.ts`, why: 'the flat, its photos and publication checks' },
    { glob: `${src}/{media/shots,posts/channels,posts/mp4-probe,posts/specs}.ts`, why: 'photo and post options' },
  ],
};
