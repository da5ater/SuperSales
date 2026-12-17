import { type createApi } from 'src/jobs/api';
import { STAGE_ITEMS, stageMissing, type StageItem, type StagePerson, type StageWish } from 'src/fields/stage-requirements';

// Recomputes Person.stageMissing for some people, or all, and writes only the ones whose stored set differs:
// people with the same result share one update of up to 200 ids. Only stageMissing is written, and no stage-gaps
// trigger listens to it, so a write never starts another run. A person with neither stage gets [], so one who
// leaves both boards is cleared.

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'readWhereIn' | 'updateByValue'>;
type PersonRow = Omit<StagePerson, 'wishes' | 'listingCount'> & { id: string; stageMissing: string[] | null };

const PERSON_FIELDS =
  'id buyerStage sellerStage phones { primaryPhoneNumber } leadSource moneyReadiness bookedAt viewingMode lostReason stageMissing';

// The nightly run reads the people a stage or a stored gap makes interesting, not every person (group posters
// have neither): one on a board, or one who left both boards with gaps still stored, so they get cleared. A
// multi-select is non-empty when it holds any of its options.
const ALL_ITEMS = JSON.stringify(STAGE_ITEMS.map(([item]) => item));
const INTERESTING_PEOPLE = `{ or: [{ buyerStage: { is: NOT_NULL } }, { sellerStage: { is: NOT_NULL } }, { stageMissing: { containsAny: ${ALL_ITEMS} } }] }`;

type WishRow = { buyerId: string | null } & StageWish;

const WISH_FIELDS = 'buyerId status budgetMax { amountMicros }';

const groupWishes = (rows: readonly WishRow[]) => {
  const byBuyer = new Map<string, StageWish[]>();
  for (const { buyerId, ...wish } of rows) if (buyerId) byBuyer.set(buyerId, [...(byBuyer.get(buyerId) ?? []), wish]);
  return byBuyer;
};

const countBy = (rows: readonly (string | null)[]) => {
  const counts = new Map<string, number>();
  for (const id of rows) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
};

const same = (stored: readonly string[] | null, computed: readonly StageItem[]) => [...(stored ?? [])].sort().join() === [...computed].sort().join();

// Passes at most: one, and a re-read after each pass that wrote.
const MAX_PASSES = 3;

const computeChanges = async (api: Api, scope: 'all' | readonly string[]) => {
  const people =
    scope === 'all'
      ? await api.readAll<PersonRow>('people', PERSON_FIELDS, INTERESTING_PEOPLE)
      : await api.readWhereIn<PersonRow>('people', PERSON_FIELDS, 'id', [...new Set(scope)]);
  const ids = people.map((p) => p.id);
  // Chunks of 200 ids, one after the other.
  const wishRows = await api.readWhereIn<WishRow>('wishes', WISH_FIELDS, 'buyerId', ids);
  const wishes = groupWishes(wishRows);
  const listingRows = await api.readWhereIn<{ ownerId: string | null }>('listings', 'id ownerId', 'ownerId', ids);
  const listings = countBy(listingRows.map((l) => l.ownerId));

  const changes = people.flatMap((person) => {
    const computed = stageMissing({ ...person, wishes: wishes.get(person.id) ?? [], listingCount: listings.get(person.id) ?? 0 });
    return same(person.stageMissing, computed) ? [] : [{ id: person.id, value: computed }];
  });
  return { changes, read: { people: people.length, wishes: wishRows.length, listings: listingRows.length } };
};

// Runs overlap (a salesperson fills three fields in a row), and the last to write need not be the last to read, so
// a run that wrote reads its people again and writes until a read after its own write agrees, like runReadiness.
// Runs that still disagree after MAX_PASSES are left to the nightly run.
export const runStageGaps = async (api: Api, scope: 'all' | readonly string[]) => {
  let ids = scope;
  let read: Awaited<ReturnType<typeof computeChanges>>['read'] | null = null;
  let written = 0;
  let passes = 0;

  while (passes < MAX_PASSES) {
    passes++;
    const pass = await computeChanges(api, ids);
    read ??= pass.read;
    if (pass.changes.length === 0) break;
    written += await api.updateByValue('Person', 'People', pass.changes, (missing) => ({ stageMissing: missing }));
    ids = pass.changes.map((c) => c.id);
  }

  return { read: read!, written, passes };
};
