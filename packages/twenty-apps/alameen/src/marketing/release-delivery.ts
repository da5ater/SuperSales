import { createHmac, randomUUID } from 'node:crypto';

import { type ReleaseReceipt, type ReleaseRequest, type Slot, validPostLink } from 'src/marketing/release-contract';

type Receipt = Pick<ReleaseReceipt, 'id' | 'link' | 'acceptedAt' | 'postId' | 'integrationId'>;
type Source = Omit<ReleaseReceipt, keyof Receipt>;
type Outcome =
  | { status: 'MANUAL' | 'DISCONNECTED' | 'CANCELLED' }
  | { status: 'SCHEDULED' | 'UNCERTAIN' | 'FAILED'; schedule: ReturnType<typeof testSchedule> }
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
  const payload = JSON.stringify(data, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value);
  return createHmac('sha256', Buffer.from(key, 'hex')).update(payload).digest('hex');
};

export const inboxSeal = (campaignId: string, threads: unknown) => seal(['marketing-inbox', process.env.APPLICATION_ID, campaignId, threads]);
export const metricsSeal = (campaignId: string, observation: unknown) => seal(['marketing-metrics', process.env.APPLICATION_ID, campaignId, observation]);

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

const testSchedule = (slot: Slot, source: Omit<Source, 'publisher'>, due: Date) => {
  const path = 'https://postiz.invalid/uploads/' + source.sha256 + (slot.format === 'REEL' ? '.mp4' : '');
  const request = {
    type: 'schedule', date: due.toISOString(), shortLink: false, tags: [],
    posts: [{
      integration: { id: source.account },
      value: [{ content: slot.copy, image: [{ id: source.exportId, path }] }],
      settings: { __type: slot.channel === 'FACEBOOK_PAGE' ? 'facebook' : 'instagram', post_type: 'post' },
    }],
  };
  const reservation = { postId: randomUUID(), integration: request.posts[0].integration.id };
  return { request, reservation };
};

const testPost = ({ request, reservation }: ReturnType<typeof testSchedule>, expired: boolean) => {
  const [post] = request.posts;
  const [{ content, image }] = post.value;
  const releaseId = expired ? null : randomUUID();
  return {
    id: reservation.postId, integration: { ...post.integration, providerIdentifier: post.settings.__type },
    content, attachments: image, publishDate: request.date, state: expired ? 'ERROR' : 'PUBLISHED',
    releaseId, releaseURL: releaseId && 'https://postiz.invalid/posts/' + releaseId,
  };
};

const record = (item: Entry, source: Source, outcome: Outcome) => {
  const seal = sign(item, source, outcome);
  if (!seal) return 'setup';
  item.approval = { source, outcome, seal };
};

export const approveDelivery = (item: Entry, preview: Omit<Source, 'publisher'>, due: Date | null) => {
  const { channel, account, version } = preview;
  if (due && process.env.RELEASE_TEST_SINK === 'pending' && channel === 'FACEBOOK_PAGE' && account === 'test-page-267') {
    const reservation = randomUUID();
    const seal = reservationSeal(version, reservation);
    if (!seal) return 'setup';
    item.approval = { reservation, seal };
    return;
  }
  if (due && recovery(item.slot)) {
    const schedule = testSchedule(item.slot, preview, due);
    return record(item, { ...preview, publisher: 'postiz-test' }, { status: 'SCHEDULED', schedule });
  }
  const status = channel === 'FACEBOOK_PAGE' || channel === 'INSTAGRAM' ? 'DISCONNECTED' : 'MANUAL';
  return record(item, { ...preview, publisher: 'manual' }, { status });
};

export const cancelDelivery = (item: Entry, approval: Delivery) => record(item, approval.source, { status: 'CANCELLED' });

export const deliver = (request: Extract<ReleaseRequest, { version: string }>, item: Entry, approval: Delivery,
  plan: { acceptances?: Acceptance[] }) => {
  const { source, outcome } = approval;
  const { status } = outcome;
  if (request.version !== source.version) return 'conflict';
  if (request.action === 'confirm') {
    if (source.publisher !== 'manual' || (status !== 'MANUAL' && status !== 'DISCONNECTED')) return 'conflict';
    if (request.link !== undefined && typeof request.link !== 'string') return 'invalid';
    const link = request.link?.trim() || null;
    if (link && !validPostLink(link)) return 'invalid';
    const receipt = { id: randomUUID(), link, acceptedAt: new Date().toISOString() };
    return record(item, source, { status: 'CONFIRMED', receipt });
  }

  if (source.publisher !== 'postiz-test' || !recovery(item.slot) || !('schedule' in outcome)) return 'conflict';
  const { schedule } = outcome;
  const { reservation } = schedule;
  const matches = plan.acceptances?.filter(({ version }) => version === source.version) ?? [];
  if (request.action === 'reconcile') {
    if (status !== 'UNCERTAIN' || matches.length !== 1) return 'conflict';
    const { seal: proof, ...accepted } = matches[0];
    if (!proof || seal(['postiz-test', source, accepted]) !== proof) return 'conflict';
    const { id, link, acceptedAt, postId, integrationId } = accepted;
    if (postId !== reservation.postId || integrationId !== reservation.integration) return 'conflict';
    return record(item, source, { status: 'CONFIRMED', receipt: { id, link, acceptedAt, postId, integrationId } });
  }
  const first = request.action === 'simulate' && status === 'SCHEDULED';
  const reconnect = request.action === 'retry' && status === 'FAILED' && source.channel === 'INSTAGRAM';
  if (matches.length || (!first && !reconnect)) return 'conflict';
  const post = testPost(schedule, first && source.channel === 'INSTAGRAM');
  if (post.state === 'ERROR') return record(item, source, { status: 'FAILED', schedule });
  if (post.state !== 'PUBLISHED' || !post.releaseId || post.integration.id !== source.account || post.content !== item.slot.copy ||
    post.attachments[0].id !== source.exportId) return 'conflict';
  const receipt = {
    id: post.releaseId, link: post.releaseURL, postId: post.id, integrationId: post.integration.id,
    acceptedAt: new Date(Math.max(Date.now(), Date.parse(post.publishDate))).toISOString(),
  };
  const accepted = { ...source, ...receipt };
  const proof = seal(['postiz-test', source, accepted]);
  if (!proof) return 'setup';
  (plan.acceptances ??= []).push({ ...accepted, seal: proof });
  const lostAcknowledgement = source.channel === 'FACEBOOK_PAGE';
  return record(item, source, lostAcknowledgement ? { status: 'UNCERTAIN', schedule } : { status: 'CONFIRMED', receipt });
};
