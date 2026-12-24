import { defineLogicFunction } from 'twenty-sdk/define';

import { posts } from 'src/command-center/modules/posts.module';
import { createApi, createOnce } from 'src/jobs/api';
import { pricesPerArea, WINDOW_DAYS } from 'src/jobs/market';
import { marketNoteCaption, marketNotePostId, planMarketNote, type NotePrice } from 'src/jobs/market-note';
import { readSalePrices } from 'src/jobs/market-read';
import { cairoMonth } from 'src/jobs/monthly-target';
import { trackedFunction } from 'src/running/track';

type WishRow = { id: string; dealType: 'SALE' | 'RENT'; propertyTypes: string[] | null };

// Monthly, on the 1st: the market note (#111) as a draft text post for the Page. It shows on اليوم as a ready
// post; Mohamed edits the text there and publishes it. One draft per month: a rerun leaves the first as it is,
// even when he edited or deleted it. `now` (ISO) moves the clock, for verify.
const handler = async (payload: { now?: string } | undefined) => {
  const started = Date.now();
  const now = payload?.now ? new Date(payload.now) : new Date();
  const api = createApi();
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString();

  const [wishes, areas, sales] = await Promise.all([
    api.readAll<WishRow>('wishes', 'id dealType propertyTypes', '{ status: { eq: ACTIVE } }'),
    api.readAll<{ id: string; name: string | null }>('areas', 'id name'),
    readSalePrices(api, since, now.toISOString()),
  ]);
  const wishAreas = await api.readWhereIn<{ wishId: string; areaId: string | null }>('wishAreas', 'wishId areaId', 'wishId', wishes.map((w) => w.id));

  const { perArea } = pricesPerArea(sales.sightings, sales.deals);
  const prices: NotePrice[] = [...perArea.entries()].flatMap(([areaId, values]) => values.map((perM2) => ({ areaId, perM2 })));
  const month = cairoMonth(now);
  const note = planMarketNote({
    monthKey: month.key,
    wishes: wishes.map((w) => ({
      dealType: w.dealType,
      propertyTypes: w.propertyTypes ?? [],
      areaIds: wishAreas.flatMap((wa) => (wa.wishId === w.id && wa.areaId ? [wa.areaId] : [])),
    })),
    prices,
    areaNames: new Map(areas.map((a) => [a.id, a.name ?? ''])),
  });

  const id = marketNotePostId(month.key);
  const draft = note && { id, name: note.title, channel: 'FB_PAGE', postType: 'TEXT', status: 'DRAFT', caption: marketNoteCaption(note) };
  const created = draft ? await createOnce(api, 'Post', 'Posts', [draft]) : 0;
  const summary = {
    month: month.key,
    postId: id,
    outcome: note ? (created ? 'drafted' : 'already drafted') : 'nothing to say',
    read: { wishes: wishes.length, areas: areas.length, prices: prices.length },
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  ...trackedFunction(posts, 'marketNote', handler),
  name: 'market-note',
  description: 'Monthly: the market note (most-asked areas and types, price per m² ranges) as a draft post on اليوم',
  timeoutSeconds: 60,
  // 09:41 worker local time on the 1st: the draft is waiting when Mohamed opens اليوم that morning.
  cronTriggerSettings: { pattern: '41 9 1 * *' },
});
