// "تمام" on a realtor's summary card (B18 slice 2, #90): the owner, the Property and the Listing, each under an id
// made from the draft, so a retry after a crash at any point creates nothing twice. The line's only record writes.
import { uid } from 'src/ids';
import { createOnce, type createApi, egpMoney } from 'src/jobs/api';
import { keySuffixes, phoneKeys, type Phones } from 'src/jobs/phone';
import { type AreaRef } from 'src/realtor-line/ask';
import { type DraftFacts } from 'src/realtor-line/facts';
import { listingName } from 'src/realtor-line/intake';
import { type DraftMedia } from 'src/realtor-line/media';

export type PublishApi = Pick<ReturnType<typeof createApi>, 'readAll' | 'readWhereIn' | 'createMany' | 'updateByValue'>;

export type Published =
  | { live: true; listingId: string; propertyId: string; ownerId: string; ownerReused: boolean }
  // The listing's fixed id is in the trash: createOnce counts it as done, so nothing was published.
  | { live: false };

export const draftRecordIds = (draftId: string) => ({
  owner: uid(`realtorDraft.${draftId}.owner`),
  property: uid(`realtorDraft.${draftId}.property`),
  listing: uid(`realtorDraft.${draftId}.listing`),
});

const PEOPLE_FIELDS = 'id phones { primaryPhoneNumber primaryPhoneCountryCode primaryPhoneCallingCode additionalPhones }';

// The one live Person with this phone key; none, or two or more, is no one (a new owner is made instead).
export const findOwner = async (api: PublishApi, key: string): Promise<string | null> => {
  const or = keySuffixes(key).flatMap((digits) => [
    `{ phones: { primaryPhoneNumber: { like: ${JSON.stringify(`%${digits}`)} } } }`,
    `{ phones: { additionalPhones: { like: ${JSON.stringify(`%${digits}%`)} } } }`,
  ]);
  const people = await api.readAll<{ id: string; phones: Phones }>('people', PEOPLE_FIELDS, `{ or: [${or.join(', ')}] }`);
  const found = people.filter((person) => phoneKeys(person.phones).includes(key));
  return found.length === 1 ? found[0].id : null;
};

const ownerRow = (id: string, facts: DraftFacts) => {
  const key = facts.ownerPhone!;
  const egyptian = key.startsWith('+20');
  const [firstName, ...rest] = (facts.ownerName ?? 'مالك').split(' ');
  return {
    id,
    name: { firstName, lastName: rest.join(' ') },
    phones: {
      primaryPhoneNumber: egyptian ? key.slice(3) : key,
      primaryPhoneCallingCode: egyptian ? '+20' : '',
      primaryPhoneCountryCode: egyptian ? 'EG' : '',
    },
  };
};

export type PublishInput = { draftId: string; facts: DraftFacts; media: readonly DraftMedia[]; realtorId: string; areas: readonly AreaRef[]; now: Date };

export const publishDraft = async (api: PublishApi, { draftId, facts, media, realtorId, areas, now }: PublishInput): Promise<Published> => {
  const ids = draftRecordIds(draftId);
  // A person found is only linked: none of their fields, brokerStatus included, is written.
  const found = await findOwner(api, facts.ownerPhone!);
  const ownerId = found ?? ids.owner;
  if (!found) await createOnce(api, 'Person', 'People', [ownerRow(ids.owner, facts)]);

  const name = listingName(facts, areas);
  const property = {
      id: ids.property,
      name,
      propertyType: facts.propertyType,
      areaId: facts.areaId ?? null,
      street: facts.street ?? null,
      sizeM2: facts.sizeM2 ?? null,
      rooms: facts.rooms ?? null,
      floor: facts.floor ?? null,
      finishing: facts.finishing ?? null,
      licenceStatus: facts.papers ?? null,
      latitude: facts.latitude ?? null,
      longitude: facts.longitude ?? null,
  };
  await createOnce(api, 'Property', 'Properties', [property]);
  // One write, so the listing.created trigger sees it whole.
  const listing = {
      id: ids.listing,
      name,
      propertyId: ids.property,
      ownerId,
      sourcedById: realtorId,
      dealType: facts.dealType ?? 'SALE',
      askingPrice: egpMoney(facts.price ?? null),
      status: 'AVAILABLE',
      listedAt: now.toISOString(),
      lastConfirmedAt: now.toISOString(),
  };
  await createOnce(api, 'Listing', 'Listings', [listing]);

  // Read back what is live: a retry reports the owner the first attempt linked.
  const [live] = await api.readAll<{ id: string; propertyId: string | null; ownerId: string | null }>(
    'listings',
    'id propertyId ownerId',
    `{ id: { eq: ${JSON.stringify(ids.listing)} } }`,
  );
  if (!live) return { live: false };
  // The draft's photos and videos go on the listing and its property, still internal. A file someone already put on
  // a listing is left where they put it, and a retry finds them all linked.
  await api.updateByValue(
    'Media',
    'Medias',
    media.map((file) => ({ id: file.id, value: true })),
    () => ({ listingId: live.id, propertyId: live.propertyId ?? ids.property }),
    ', listingId: { is: NULL }',
  );
  const linked = live.ownerId ?? ownerId;
  return { live: true, listingId: live.id, propertyId: live.propertyId ?? ids.property, ownerId: linked, ownerReused: linked !== ids.owner };
};
