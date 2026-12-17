// A broker's group post and its Office (B15 slice 5, #77), pure. The office is Twenty's Company, found by its
// Facebook page: the poster's link, one spelling per person. The watcher sends a group member's link
// (facebook.com/groups/<group>/user/<id>/), which differs per group, so the person's numeric id is the key.
import { uid } from 'src/ids';

export type OfficeRelationship = 'NONE' | 'PARTNER' | 'BLOCKED';

// One office per key: a live one wins over one in the trash. `pending` is one a broker post in the batch being
// sorted is about to make: the poster's other posts link to it, and its broker posts still make it (once).
export type KnownOffice = { id: string; relationship: OfficeRelationship; trashed: boolean; pending?: true };

const FACEBOOK = /(^|\.)facebook\.com$/i;

// The poster's page as one https link, or null for a link that is not a Facebook person or page.
export const profileKey = (link: string | null | undefined): string | null => {
  if (!link?.trim()) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`);
  } catch {
    return null;
  }
  if (!FACEBOOK.test(url.hostname)) return null;
  const path = url.pathname.replace(/\/+$/, '');
  const profile = path.toLowerCase() === '/profile.php';
  const id = /^\/groups\/[^/]+\/user\/(\d+)$/i.exec(path)?.[1] ?? (profile ? url.searchParams.get('id') : null);
  if (id || profile) return id && /^\d+$/.test(id) ? `https://www.facebook.com/profile.php?id=${id}` : null;
  // A group's own page, a post or a search is no one's page.
  if (!path || /^\/(groups|share|permalink\.php|story\.php|photo|watch|search|hashtag|events|marketplace)(\/|$)/i.test(path)) return null;
  return `https://www.facebook.com${path.toLowerCase()}`;
};

export const officeIdOfProfile = (key: string) => uid(`company.fromGroupAuthor.${key}`);

// "مكتب البيت السعيد للتسويق العقاري" from the post when it names its office; a bare "مكتب عقارات" names none.
const NAMED = /مكتب\s+([^،,.:;!؟?\n()]{2,60})/;
const GENERIC = /^(عقار|عقارات|عقاري|للعقارات|العقارات|عقارى|للتسويق العقاري|سمسرة)$/;

export const officeName = (text: string, key: string): string => {
  const words = NAMED.exec(text)?.[1]?.trim().split(/\s+/).slice(0, 5) ?? [];
  const named = words.join(' ');
  if (named && !GENERIC.test(named)) return `مكتب ${named}`;
  const handle = key.includes('profile.php?id=') ? key.split('id=')[1] : key.split('/').pop();
  return `سمسار من الجروبات · ${handle}`;
};

// Each office we know by its Facebook page. A live office wins over a trashed one with the same page.
export const officesByProfile = (
  companies: readonly { id: string; deletedAt: string | null; relationship: OfficeRelationship | null; facebookPage: { primaryLinkUrl: string | null } | null }[],
): Map<string, KnownOffice> => {
  const known = new Map<string, KnownOffice>();
  for (const company of companies) {
    const key = profileKey(company.facebookPage?.primaryLinkUrl);
    if (!key) continue;
    const office = { id: company.id, relationship: company.relationship ?? 'NONE', trashed: company.deletedAt !== null };
    const seen = known.get(key);
    if (!seen || (seen.trashed && !office.trashed)) known.set(key, office);
  }
  return known;
};

// The offices the broker posts of one batch will make, so the batch's other posts by those posters link to them.
export const pendingOffices = (posts: readonly { label: string; authorLink: string | null | undefined }[], offices: ReadonlyMap<string, KnownOffice>) =>
  posts.flatMap(({ label, authorLink }) => {
    const key = label === 'BROKER' ? profileKey(authorLink) : null;
    return key && !offices.has(key) ? [[key, { id: officeIdOfProfile(key), relationship: 'NONE', trashed: false, pending: true }] as [string, KnownOffice]] : [];
  });

export type OfficePlan = {
  // The post's office, when its poster has a live one (or this post makes it).
  officeId: string | null;
  // A broker post whose poster has no office yet makes one; a rerun finds it by its id.
  create: { id: string; name: string; officeType: 'OFFICE'; facebookPage: { primaryLinkUrl: string } } | null;
  // A request from a blocked office gets no reply.
  blocked: boolean;
};

// What a sorted post means for offices. Only a broker post makes an office: a request or a listing by a person
// we do not know as an office stays theirs alone (#49). An office Mohamed put in the trash stays there.
export const planOffice = (label: string, authorLink: string | null | undefined, text: string, offices: ReadonlyMap<string, KnownOffice>): OfficePlan => {
  const key = profileKey(authorLink);
  const none = { officeId: null, create: null, blocked: false };
  if (!key) return none;
  const known = offices.get(key);
  if (known && !(known.pending && label === 'BROKER')) return known.trashed ? none : { officeId: known.id, create: null, blocked: known.relationship === 'BLOCKED' };
  if (label !== 'BROKER') return none;
  const id = officeIdOfProfile(key);
  return { officeId: id, create: { id, name: officeName(text, key), officeType: 'OFFICE', facebookPage: { primaryLinkUrl: key } }, blocked: false };
};
