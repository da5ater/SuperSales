import { createHmac, randomUUID } from 'node:crypto';

import { type ReleaseReceipt, type ReleaseRequest, type Slot, validPostLink } from 'src/marketing/release-contract';

type Receipt = Pick<ReleaseReceipt, 'id' | 'link' | 'acceptedAt'>;
type Source = Omit<ReleaseReceipt, keyof Receipt>;
type Outcome =
  | { status: 'MANUAL' | 'DISCONNECTED' | 'SCHEDULED' | 'UNCERTAIN' | 'FAILED' | 'CANCELLED' }
  | { status: 'CONFIRMED'; receipt: Receipt };
export type Delivery = { source: Source; outcome: Outcome; seal: string };
export type Acceptance = ReleaseReceipt & { seal: string };
export type Entry = {
  id: string;
  generation: number;
  slot: Slot;
  approval: null | 'STALE' | { seal: string; reservation: string | null } | Delivery;
};

const seal = (data: unknown[]) => {
  const key = process.env.MEDIA_APPROVAL_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) return null;
  // RAW_JSON can reorder object keys on a round trip through Postgres.
  const payload = JSON.stringify(data, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value);
  return createHmac('sha256', Buffer.from(key, 'hex')).update(payload).digest('hex');
};

export const reservationSeal = (version: string, reservation: string | null) => seal(['release', version, reservation]);

const sign = ({ id, generation, slot }: Entry, source: Source, outcome: Outcome) =>
  seal(['delivery', process.env.APPLICATION_ID, id, generation, slot, source, outcome]);

export const trusted = (item: Entry, approval: Delivery, campaignId: string) =>
  approval.source.campaignId === campaignId && !!approval.seal && sign(item, approval.source, approval.outcome) === approval.seal;

export const frozen = ({ outcome }: Delivery) =>
  outcome.status === 'UNCERTAIN' || outcome.status === 'CONFIRMED' || outcome.status === 'CANCELLED';

const recovery = ({ channel, account }: Slot) =>
  process.env.RELEASE_TEST_SINK === 'recovery' &&
  ((channel === 'FACEBOOK_PAGE' && account === 'test-page-268') || (channel === 'INSTAGRAM' && account === 'test-instagram-268'));

const record = (item: Entry, source: Source, outcome: Outcome) => {
  const seal = sign(item, source, outcome);
  if (!seal) return 'setup';
  item.approval = { source, outcome, seal };
};

export const approveDelivery = (item: Entry, preview: Omit<Source, 'publisher'>, legacy = false) => {
  const { channel, account, version } = preview;
  if (!legacy && process.env.RELEASE_TEST_SINK === 'pending' && channel === 'FACEBOOK_PAGE' && account === 'test-page-267') {
    const reservation = randomUUID();
    const seal = reservationSeal(version, reservation);
    if (!seal) return 'setup';
    item.approval = { reservation, seal };
    return;
  }
  if (!legacy && recovery(item.slot)) return record(item, { ...preview, publisher: 'postiz-test' }, { status: 'SCHEDULED' });
  const status = channel === 'FACEBOOK_PAGE' || channel === 'INSTAGRAM' ? 'DISCONNECTED' : 'MANUAL';
  return record(item, { ...preview, publisher: 'manual' }, { status });
};

export const cancelDelivery = (item: Entry, approval: Delivery) => record(item, approval.source, { status: 'CANCELLED' });

export const deliver = (request: Extract<ReleaseRequest, { version: string }>, item: Entry, approval: Delivery,
  plan: { acceptances?: Acceptance[] }, due: Date | null) => {
  const { source, outcome: { status } } = approval;
  if (request.version !== source.version) return 'conflict';
  if (request.action === 'confirm') {
    if (source.publisher !== 'manual' || (status !== 'MANUAL' && status !== 'DISCONNECTED')) return 'conflict';
    if (request.link !== undefined && typeof request.link !== 'string') return 'invalid';
    const link = request.link?.trim() || null;
    if (link && !validPostLink(link)) return 'invalid';
    const receipt = { id: randomUUID(), link, acceptedAt: new Date().toISOString() };
    return record(item, source, { status: 'CONFIRMED', receipt });
  }

  if (source.publisher !== 'postiz-test' || !recovery(item.slot)) return 'conflict';
  const matches = plan.acceptances?.filter(({ version }) => version === source.version) ?? [];
  if (request.action === 'reconcile') {
    if (status !== 'UNCERTAIN' || matches.length !== 1) return 'conflict';
    const { seal: proof, ...accepted } = matches[0];
    if (!proof || seal(['postiz-test', source, accepted]) !== proof) return 'conflict';
    const { id, link, acceptedAt } = accepted;
    return record(item, source, { status: 'CONFIRMED', receipt: { id, link, acceptedAt } });
  }
  if (!due || matches.length) return 'conflict';
  if (request.action === 'simulate' && status === 'SCHEDULED') {
    if (source.channel === 'INSTAGRAM') return record(item, source, { status: 'FAILED' });
  } else if (request.action !== 'retry' || status !== 'FAILED' || source.channel !== 'INSTAGRAM') return 'conflict';

  // Advance the local double to the due time. Facebook accepts but loses its acknowledgement.
  const id = randomUUID();
  const receipt = { id, link: 'https://postiz.invalid/posts/' + id, acceptedAt: new Date(Math.max(Date.now(), due.getTime())).toISOString() };
  const accepted = { ...source, ...receipt };
  const proof = seal(['postiz-test', source, accepted]);
  if (!proof) return 'setup';
  (plan.acceptances ??= []).push({ ...accepted, seal: proof });
  return record(item, source, source.channel === 'FACEBOOK_PAGE' ? { status: 'UNCERTAIN' } : { status: 'CONFIRMED', receipt });
};
