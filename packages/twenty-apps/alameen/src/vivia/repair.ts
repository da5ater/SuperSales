import { switchesCovering } from 'src/command-center/jobs';
import { vivia } from 'src/command-center/modules/vivia.module';
import { LISTING, LISTING_B9, MEDIA, OPS_SWITCH, PROPERTY } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { runReadiness } from 'src/jobs/readiness-run';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';
import { offSwitch } from 'src/running/track';
import { type ReadinessItem } from 'src/vivia/readiness';

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'updateByValue'>;
export type Fact = 'floor' | 'rooms';
type Property = { id: string; floor: number | null; rooms: number | null };
type Listing = { id: string; propertyId: string | null; viviaReady: boolean; viviaMissing: ReadinessItem[]; viviaProgress: number | null };
export type Checklist = Listing & { property: Property | null; editable: Fact[] };
export type RepairRequest = { listingId?: unknown; action?: unknown; propertyId?: unknown; field?: unknown; prior?: unknown; value?: unknown };
export type RepairResult =
  | { ok: false; reason: 'invalid' | 'access' | 'changed' | 'paused' }
  | { ok: true; checklist: Checklist; saved: boolean; checked: boolean }
  | { ok: false; reason: 'savedUnchecked' };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const facts: Fact[] = ['floor', 'rooms'];

const read = async (api: Api, listingId: string, viewer: ViewerAccess): Promise<Checklist | null> => {
  const [listing] = await api.readAll<Listing>('listings', 'id propertyId viviaReady viviaMissing viviaProgress', `{ id: { eq: "${listingId}" } }`);
  if (!listing) return null;
  const [property] = listing.propertyId
    ? await api.readAll<Property>('properties', 'id floor rooms', `{ id: { eq: "${listing.propertyId}" } }`)
    : [];
  const editable = facts.filter((field) => viewer.canUpdateField(PROPERTY.object, PROPERTY.field[field]));
  return { ...listing, property: property ?? null, editable };
};

export const repairListing = async (api: Api, viewer: ViewerAccess, request: RepairRequest, now: Date): Promise<RepairResult> => {
  const { listingId, action, field, value, prior } = request;
  if (typeof listingId !== 'string' || !uuid.test(listingId) || (action !== 'read' && action !== 'check' && action !== 'save')) {
    return { ok: false, reason: 'invalid' };
  }
  if (!mayRead(viewer, [LISTING.object, PROPERTY.object, MEDIA.object, OPS_SWITCH.object]) ||
      !viewer.canReadField(LISTING.object, LISTING.field.property) ||
      !facts.every((key) => viewer.canReadField(PROPERTY.object, PROPERTY.field[key]))) return { ok: false, reason: 'access' };

  const before = await read(api, listingId, viewer);
  if (!before) return { ok: false, reason: 'changed' };
  if (action === 'read') return { ok: true, checklist: before, saved: false, checked: false };
  if (![LISTING_B9.viviaReady, LISTING_B9.viviaMissing, LISTING_B9.viviaProgress].every((id) => viewer.canUpdateField(LISTING.object, id))) {
    return { ok: false, reason: 'access' };
  }
  if (await offSwitch(api, switchesCovering(vivia, 'listingReadiness'))) return { ok: false, reason: 'paused' };

  if (action === 'save') {
    if ((field !== 'floor' && field !== 'rooms') ||
        (value !== null && (typeof value !== 'number' || !Number.isInteger(value) || value < (field === 'floor' ? 0 : 1) || value > 2147483647))) {
      return { ok: false, reason: 'invalid' };
    }
    if (!before.editable.includes(field)) return { ok: false, reason: 'access' };
    const property = before.property;
    if (!property || property.id !== request.propertyId || prior !== property[field]) return { ok: false, reason: 'changed' };
    const guard = `${field}: { ${prior === null ? 'is: NULL' : `eq: ${prior}`} }`;
    const count = await api.updateByValue('Property', 'Properties', [{ id: property.id, value }], (next) => ({ [field]: next }), guard);
    if (count !== 1) return { ok: false, reason: 'changed' };
  }

  try {
    const result = await runReadiness(api, [listingId], now);
    const checklist = await read(api, listingId, viewer);
    if (!checklist || (action === 'save' && (checklist.property?.id !== request.propertyId ||
        (field !== 'floor' && field !== 'rooms') || checklist.property?.[field] !== value))) {
      return { ok: false, reason: 'changed' };
    }
    return { ok: true, checklist, saved: action === 'save', checked: result.passes < 3 };
  } catch (error) {
    if (action === 'save') return { ok: false, reason: 'savedUnchecked' };
    throw error;
  }
};
