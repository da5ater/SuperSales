import { chunks, type createApi } from 'src/jobs/api';
import { stageMissing, type StageItem, type StagePerson } from 'src/fields/stage-requirements';

// Recomputes Person.stageMissing for some people, or all, and writes only the ones whose stored set differs:
// people with the same result share one update of up to 200 ids. Only stageMissing is written, and no stage-gaps
// trigger listens to it, so a write never starts another run. A person with neither stage gets [], so one who
// leaves both boards is cleared.

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'updateByValue'>;
type PersonRow = Omit<StagePerson, 'wishCount' | 'listingCount'> & { id: string; stageMissing: string[] | null };

const PERSON_FIELDS =
  'id buyerStage sellerStage phones { primaryPhoneNumber } leadSource priceWanted { amountMicros } moneyReadiness bookedAt viewingMode lostReason stageMissing';

const idIn = (field: string, ids: readonly string[]) => `{ ${field}: { in: ${JSON.stringify(ids)} } }`;

// Every row of `plural` whose `field` is one of `ids`, MAX_ROWS ids per query.
const readWhereIn = async <T>(api: Api, plural: string, fields: string, field: string, ids: readonly string[]): Promise<T[]> =>
  (await Promise.all(chunks([...new Set(ids)]).map((chunk) => api.readAll<T>(plural, fields, idIn(field, chunk))))).flat();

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
    scope === 'all' ? await api.readAll<PersonRow>('people', PERSON_FIELDS) : await readWhereIn<PersonRow>(api, 'people', PERSON_FIELDS, 'id', scope);
  const ids = people.map((p) => p.id);
  const wishes = countBy((await readWhereIn<{ buyerId: string | null }>(api, 'wishes', 'id buyerId', 'buyerId', ids)).map((w) => w.buyerId));
  const listings = countBy((await readWhereIn<{ ownerId: string | null }>(api, 'listings', 'id ownerId', 'ownerId', ids)).map((l) => l.ownerId));

  const changes = people.flatMap((person) => {
    const computed = stageMissing({ ...person, wishCount: wishes.get(person.id) ?? 0, listingCount: listings.get(person.id) ?? 0 });
    return same(person.stageMissing, computed) ? [] : [{ id: person.id, value: computed }];
  });
  return { changes, read: { people: people.length, wishes: [...wishes.values()].reduce((a, b) => a + b, 0), listings: [...listings.values()].reduce((a, b) => a + b, 0) } };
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
