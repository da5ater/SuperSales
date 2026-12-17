// group-sort (B15, #77): the posts not sorted yet, oldest first, through the sorter the AI_* settings select. A
// request becomes a Wish with no buyer (#49: no Person from a group post) and its areas, gets its top three offers
// and a drafted reply, and waits on اليوم as a nudge. A listing becomes a Sighting with no Property and no poster
// (#80, #49), which the match jobs then match to buyers' wishes. A broker post becomes its poster's Office (found
// by its Facebook page, made once), which office-nightly counts; any post by a known office links to it, and a
// request from a blocked office gets no reply. Noise only records what the sorter said.
// Each post is sorted and written on its own: one that fails, in the sorter or in its writes, keeps its failure
// count and reason and is tried again next run, and the third failure labels it NOISE (sortedBy `failed`) so it
// leaves the unsorted queue. A Wish's id comes from Facebook's post
// id and a Sighting's from the post's text, so a rerun converges and a repost is one Sighting.
import { createHash } from 'node:crypto';

import { chooseTemplate, draftReply, egpWords, offerLine, type ReplyTemplate, sourceCode, wishLine } from 'src/groups/draft';
import { postUrl } from 'src/groups/ingest';
import { sorterFromEnv, type AiEnv } from 'src/groups/llm';
import { type KnownOffice, officesByProfile, type OfficePlan, type OfficeRelationship, planOffice } from 'src/groups/office';
import { dealTypeOf, normalize } from 'src/groups/rules';
import { type OfferFields, type PostLabel, type Sorted, type Sorter } from 'src/groups/sort';
import { uid } from 'src/ids';
import { createOnce, type createApi, egpMoney, WITH_DELETED } from 'src/jobs/api';
import { type Fit, matchFit, type OfferRow, type WishRow } from 'src/jobs/match';
import { readLiveOffers } from 'src/jobs/match-run';

type Api = ReturnType<typeof createApi>;

export const SORT_LIMIT = 50;
// Posts sorted at once: a model takes seconds per post.
const SORT_CONCURRENCY = 5;
const TOP_MATCHES = 3;
export const MAX_SORT_FAILURES = 3;

export type UnsortedPost = {
  id: string;
  postId: string;
  text: string | null;
  postedAt: string | null;
  sortFailures: number | null;
  authorLink?: { primaryLinkUrl: string | null } | null;
  group: { name: string | null; url: { primaryLinkUrl: string | null } | null; replyMode: string } | null;
};

export type Planned = {
  wish: Record<string, unknown> & { id: string };
  wishAreas: { id: string; name: string; wishId: string; areaId: string }[];
  line: string;
};

export type PostPlan = {
  id: string;
  label: PostLabel;
  update: Record<string, unknown>;
  // Only for a request that names something to look for.
  planned: Planned | null;
  // Only for a listing.
  sighting: (Record<string, unknown> & { id: string }) | null;
  // The office a broker post makes, once.
  office: OfficePlan['create'];
  // A better name for the poster's office (see planOffice).
  officeRename: { id: string; name: string } | null;
};

// The text's fingerprint: the same post copied into another group, or sent again, is one Sighting.
export const textHash = (text: string) => createHash('sha256').update(normalize(text)).digest('hex').slice(0, 32);
export const sightingIdOfText = (text: string) => uid(`sighting.fromGroupText.${textHash(text)}`);

// A listing the sorter read nothing from is still a Sighting (#80): its deal type from the words, the rest unknown.
const blankOffer = (text: string): OfferFields => ({ dealType: dealTypeOf(text), propertyType: null, areaName: null, price: null, priceUnit: 'TOTAL', sizeM2: null });

// A listing post's Sighting. No poster, no name, no phone (#49): the post's link is the only way back to it.
const planSighting = (post: UnsortedPost, offer: OfferFields, ctx: { now: Date; areaIds: ReadonlyMap<string, string> }) => {
  const text = post.text ?? '';
  const areaId = offer.areaName ? (ctx.areaIds.get(offer.areaName) ?? null) : null;
  const url = postUrl(post.group?.url?.primaryLinkUrl, post.postId);
  return {
    id: sightingIdOfText(text),
    name: offerLine(offer),
    source: 'FACEBOOK_GROUP',
    ...(url ? { postUrl: { primaryLinkUrl: url } } : {}),
    contentHash: textHash(text),
    seenAt: post.postedAt ?? ctx.now.toISOString(),
    price: egpMoney(offer.price),
    priceUnit: offer.priceUnit,
    dealType: offer.dealType,
    propertyType: offer.propertyType,
    areaId,
    sizeM2: offer.sizeM2,
    locationPrecision: areaId ? 'AREA' : 'UNKNOWN',
  };
};

// Best first, with the Match's own labels for the fit.
const FIT_ORDER: readonly Fit[] = ['EXACT', 'OVER_BUDGET', 'PRICE_UNKNOWN', 'OTHER_CURRENCY'];
const FIT_LABEL: Record<Fit, string> = { EXACT: 'في الميزانية', OVER_BUDGET: 'فوق الميزانية', PRICE_UNKNOWN: 'السعر مش معروف', OTHER_CURRENCY: 'بعملة تانية' };

// The best offers for a wish, best first: in budget before over it, our listings before sightings. matchFit
// refuses a wish with no buyer, and a group's wish has none (#49), so the wish's own id stands in as its buyer:
// no offer belongs to it, and nothing here is written as a Match.
export const topMatches = (wish: Omit<WishRow, 'buyerId' | 'buyerName' | 'buyerLost' | 'active'>, offers: readonly OfferRow[]) =>
  offers
    .flatMap((offer) => {
      const fit = matchFit({ ...wish, buyerId: wish.id, buyerName: '', buyerLost: false, active: true }, offer);
      return fit ? [{ offer, fit }] : [];
    })
    .sort(
      (a, b) =>
        FIT_ORDER.indexOf(a.fit) - FIT_ORDER.indexOf(b.fit) ||
        Number(a.offer.kind === 'sighting') - Number(b.offer.kind === 'sighting') ||
        (typeof a.offer.total === 'number' ? a.offer.total : Infinity) - (typeof b.offer.total === 'number' ? b.offer.total : Infinity),
    )
    .slice(0, TOP_MATCHES)
    .map(({ offer, fit }) => `${offer.name} · ${typeof offer.total === 'number' ? egpWords(offer.total) : 'من غير سعر'} · ${FIT_LABEL[fit]}`);

// What one sorted post becomes: pure, so a test can read every field.
export const planPost = (
  post: UnsortedPost,
  sorted: Sorted,
  ctx: {
    sortedBy: string;
    now: Date;
    areaIds: ReadonlyMap<string, string>;
    offers: readonly OfferRow[];
    whatsapp: string | undefined;
    offices?: ReadonlyMap<string, KnownOffice>;
  },
): PostPlan => {
  const office = planOffice(sorted.label, post.authorLink?.primaryLinkUrl, post.text ?? '', ctx.offices ?? new Map());
  const base = {
    label: sorted.label,
    extracted: sorted,
    sortedBy: ctx.sortedBy,
    sortedAt: ctx.now.toISOString(),
    ...(office.officeId ? { officeId: office.officeId } : {}),
  };
  if (sorted.label === 'LISTING') {
    const sighting = planSighting(post, sorted.offer ?? blankOffer(post.text ?? ''), ctx);
    return { id: post.id, label: 'LISTING', planned: null, sighting, office: null, officeRename: null, update: { ...base, sightingId: sighting.id, name: sighting.name } };
  }
  if (sorted.label !== 'REQUEST') {
    const officeRename = office.rename && office.officeId ? { id: office.officeId, name: office.rename } : null;
    return { id: post.id, label: sorted.label, update: base, planned: null, sighting: null, office: office.create, officeRename };
  }

  const code = sourceCode(post.id);
  const wish = sorted.wish;
  let planned: Planned | null = null;
  let lines: string[] = [];
  if (wish) {
    const wishId = uid(`wish.fromGroupPost.${post.postId}`);
    const areas = wish.areaNames.flatMap((name) => (ctx.areaIds.has(name) ? [[name, ctx.areaIds.get(name)!] as const] : []));
    const line = wishLine(wish);
    lines = topMatches(
      {
        id: wishId,
        dealType: wish.dealType,
        propertyTypes: wish.propertyTypes,
        areaIds: areas.map(([, id]) => id),
        budgetMin: wish.budgetMin,
        budgetMax: wish.budgetMax,
        paymentMode: wish.paymentMode,
        downPaymentMax: null,
        installmentYearsMin: null,
      },
      ctx.offers,
    );
    planned = {
      line,
      wish: {
        id: wishId,
        name: line,
        status: 'ACTIVE',
        dealType: wish.dealType,
        propertyTypes: wish.propertyTypes,
        budgetMin: egpMoney(wish.budgetMin),
        budgetMax: egpMoney(wish.budgetMax),
        paymentMode: wish.paymentMode,
        // The post is the only contact there is; no buyer, no name, no phone (#49).
        notes: postUrl(post.group?.url?.primaryLinkUrl, post.postId),
      },
      wishAreas: areas.map(([name, areaId]) => ({ id: uid(`wishArea.fromGroupPost.${post.postId}.${areaId}`), name, wishId, areaId })),
    };
  }
  const template: ReplyTemplate = chooseTemplate(sorted, lines.length);
  return {
    id: post.id,
    label: 'REQUEST',
    planned,
    sighting: null,
    office: null,
    officeRename: null,
    update: {
      ...base,
      ...(planned ? { wishId: planned.wish.id, name: planned.line } : {}),
      template,
      draftReply: draftReply({ template, code, whatsapp: ctx.whatsapp, wish, matches: lines.length }),
      sourceCode: code,
      // Twenty stores '' as null: no matches is null, never ''.
      topMatches: lines.length ? lines.join('\n') : null,
      // Written once, here; after this the field is Mohamed's (رديت on اليوم). We never answer a blocked office.
      replyStatus: post.group?.replyMode === 'SKIP' || office.blocked ? 'NONE' : 'OPEN',
    },
  };
};

// What a failed post gets: one more failure and why. The last allowed failure takes it off the unsorted queue.
export const failedUpdate = (post: Pick<UnsortedPost, 'sortFailures'>, error: unknown, now: Date): Record<string, unknown> => {
  const sortFailures = (post.sortFailures ?? 0) + 1;
  const sortError = (error instanceof Error ? error.message : String(error)).slice(0, 500);
  return sortFailures >= MAX_SORT_FAILURES
    ? { sortFailures, sortError, label: 'NOISE', sortedBy: 'failed', sortedAt: now.toISOString() }
    : { sortFailures, sortError };
};

export const runGroupSort = async (
  api: Api,
  { now, limit = SORT_LIMIT, env, budgetMs }: { now: Date; limit?: number; env: AiEnv & { WHATSAPP_NUMBER?: string }; budgetMs: number },
  makeSorter: (env: AiEnv, areaNames: readonly string[]) => Sorter = sorterFromEnv,
) => {
  const started = Date.now();
  const { groupPosts } = await api.gql<{ groupPosts: { edges: { node: UnsortedPost }[] } }>(
    `query { groupPosts(first: ${Math.min(Math.max(1, Math.floor(limit)), 200)}, filter: { label: { is: NULL } }, orderBy: [{ postedAt: AscNullsFirst }]) {
      edges { node { id postId text postedAt sortFailures authorLink { primaryLinkUrl } group { name url { primaryLinkUrl } replyMode } } } } }`,
  );
  const posts = groupPosts.edges.map((e) => e.node);
  const summary = { read: posts.length, sorter: '', labels: {} as Record<string, number>, failed: 0, gaveUp: 0, deferred: 0, wishes: 0, wishAreas: 0, sightings: 0, offices: 0, updated: 0 };
  if (!posts.length) return { ...summary, apiCalls: api.calls(), ms: Date.now() - started };

  const areas = await api.readAll<{ id: string; name: string | null }>('areas', 'id name');
  const areaIds = new Map(areas.flatMap((a) => (a.name ? [[a.name, a.id] as const] : [])));
  // Every office with a Facebook page, trashed ones too: a poster's office is found by it, and one Mohamed put in
  // the trash is not made again. Read only when a post has a poster's link.
  const officeMap = posts.some((post) => post.authorLink?.primaryLinkUrl)
    ? officesByProfile(
        await api.readAll<{
          id: string;
          name: string | null;
          deletedAt: string | null;
          relationship: OfficeRelationship | null;
          facebookPage: { primaryLinkUrl: string | null } | null;
        }>(
          'companies',
          'id name deletedAt relationship facebookPage { primaryLinkUrl }',
          `{ ${WITH_DELETED} }`,
        ),
      )
    : new Map<string, KnownOffice>();
  const sorter = makeSorter(env, [...areaIds.keys()]);
  summary.sorter = sorter.id;
  let offers: readonly OfferRow[] | null = null;

  // The wish and its areas, the sighting or the office first, the post's label last: a run that stops in between sorts the
  // post again, and the id is already there.
  const land = async (post: UnsortedPost, sorted: Sorted) => {
    const plan = planPost(post, sorted, { sortedBy: sorter.id, now, areaIds, offers: offers ?? [], whatsapp: env.WHATSAPP_NUMBER, offices: officeMap });
    // Five posts land at once: each count is added after its await, never read across one.
    if (plan.planned) {
      const wishes = await createOnce(api, 'Wish', 'Wishes', [plan.planned.wish]);
      summary.wishes += wishes;
      const wishAreas = await createOnce(api, 'WishArea', 'WishAreas', plan.planned.wishAreas);
      summary.wishAreas += wishAreas;
    }
    if (plan.sighting) {
      // A repost of a text already seen creates nothing: its post links to the first one's Sighting.
      const sightings = await createOnce(api, 'Sighting', 'Sightings', [plan.sighting]);
      summary.sightings += sightings;
    }
    if (plan.office) {
      // Only when the batch's own try failed; its id comes from the page, so this makes it at most once.
      const made = await createOnce(api, 'Company', 'Companies', [plan.office]);
      summary.offices += made;
      // The poster's later posts in this run link to it too.
      officeMap.set(plan.office.facebookPage.primaryLinkUrl, { id: plan.office.id, relationship: 'NONE', trashed: false, name: plan.office.name });
    }
    if (plan.officeRename) {
      const { id, name } = plan.officeRename;
      await api.updateByValue('Company', 'Companies', [{ id, value: name }], (value) => ({ name: value }));
      for (const office of officeMap.values()) if (office.id === id) office.name = name;
    }
    // No guard on label being empty: Twenty 2.9 builds an `is NULL` filter on an app object's update against the
    // wrong table (see match-run's nameWishAreas), and two runs at once write the same values.
    const updated = await api.updateByValue('GroupPost', 'GroupPosts', [{ id: plan.id, value: plan.update }], (data) => data);
    summary.updated += updated;
    summary.labels[plan.label] = (summary.labels[plan.label] ?? 0) + 1;
  };

  const recordFailure = async (post: UnsortedPost, error: unknown) => {
    summary.failed++;
    console.error(`group-sort could not sort ${post.postId}: ${error instanceof Error ? error.message : String(error)}`);
    const update = failedUpdate(post, error, now);
    try {
      await api.updateByValue('GroupPost', 'GroupPosts', [{ id: post.id, value: update }], (data) => data);
      if (update.label) summary.gaveUp++;
    } catch (writeError) {
      console.error(`group-sort could not record the failure on ${post.postId}: ${writeError instanceof Error ? writeError.message : String(writeError)}`);
    }
  };

  for (let i = 0; i < posts.length; i += SORT_CONCURRENCY) {
    // The rest wait for the next run rather than run past the timeout.
    if (Date.now() - started > budgetMs) {
      summary.deferred = posts.length - i;
      break;
    }
    const batch = posts.slice(i, i + SORT_CONCURRENCY);
    const results = await Promise.allSettled(batch.map((post) => sorter.sort(post.text ?? '')));
    // A broker post's new office is made before any post of the batch lands, so the poster's other posts in it
    // link to a row that exists. One that fails here is left unknown: its broker post tries again in land().
    for (const [index, post] of batch.entries()) {
      const result = results[index];
      if (result.status !== 'fulfilled' || result.value.label !== 'BROKER') continue;
      const { create } = planOffice('BROKER', post.authorLink?.primaryLinkUrl, post.text ?? '', officeMap);
      if (!create) continue;
      try {
        summary.offices += await createOnce(api, 'Company', 'Companies', [create]);
        officeMap.set(create.facebookPage.primaryLinkUrl, { id: create.id, relationship: 'NONE', trashed: false, name: create.name });
      } catch (error) {
        console.error(`group-sort could not make the office of ${post.postId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    // Read once, when the first wish needs them; a failure here is the run's, not a post's.
    if (offers === null && results.some((r) => r.status === 'fulfilled' && r.value.label === 'REQUEST' && r.value.wish)) offers = await readLiveOffers(api, now);
    await Promise.all(
      batch.map(async (post, index) => {
        const result = results[index];
        try {
          if (result.status === 'rejected') throw result.reason;
          await land(post, result.value);
        } catch (error) {
          await recordFailure(post, error);
        }
      }),
    );
  }
  return { ...summary, apiCalls: api.calls(), ms: Date.now() - started };
};
