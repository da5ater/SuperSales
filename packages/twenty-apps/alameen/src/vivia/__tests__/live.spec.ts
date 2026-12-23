import { describe, expect, it } from 'vitest';

import { createApi } from 'src/jobs/api';
import { limitedReplyFacts } from 'src/vivia/limited-replies';
import { buildViviaContext, viviaInput, viviaQuery } from 'src/vivia/context';
import {
  LISTING_QUESTION_SAYABILITY,
  LISTING_SAYABILITY,
  MEDIA_SAYABILITY,
  POST_SAYABILITY,
  PROPERTY_SAYABILITY,
  type Sayability,
} from 'src/vivia/sayable';

// The privacy boundary against a running stack: the verify step `vivia-context-boundary` runs this with
// VIVIA_LIVE_LISTING (the sample flat listing), TWENTY_API_URL and TWENTY_APP_ACCESS_TOKEN (a workspace key).
// Skipped in `yarn test`.
const LISTING_ID = process.env.VIVIA_LIVE_LISTING;

const privateKeys = (registry: Readonly<Record<string, Sayability>>) =>
  Object.entries(registry)
    .filter(([, rule]) => rule === 'PRIVATE')
    .map(([field]) => field);
const keysOf = (rows: readonly object[]) => [...new Set(rows.flatMap((row) => Object.keys(row)))];

describe.skipIf(!LISTING_ID)('viviaQuery on the dev stack', () => {
  if (process.env.VIVIA_PROBE_PERMISSION) {
    it('applies the limited permission saved on the disposable checklist', async () => {
      const facts = await limitedReplyFacts(createApi(), LISTING_ID!, async () => ({
        direction: 'inbound', audience: 'direct', channelAllowed: true, consent: true, optedOut: false, paused: false, humanTakeover: false,
      }));
      if (process.env.VIVIA_PROBE_PERMISSION === 'on') {
        expect(facts).toMatchObject({ sizeM2: 110, floor: null, rooms: null, videoIds: [], askingPrice: { amountMicros: 1500000000000 } });
      } else expect(facts).toBeNull();
    });
  }

  it('reads no private field and builds a context with only approved answers', async () => {
    const response = await fetch(`${process.env.TWENTY_API_URL}/graphql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.TWENTY_APP_ACCESS_TOKEN}` },
      body: JSON.stringify({ query: viviaQuery, variables: { id: LISTING_ID } }),
    });
    const body = await response.json();
    expect(body.errors).toBeUndefined();
    const input = viviaInput(body.data);

    expect(keysOf([input.listing]).filter((k) => privateKeys(LISTING_SAYABILITY).includes(k))).toEqual([]);
    expect(keysOf(input.property ? [input.property] : []).filter((k) => privateKeys(PROPERTY_SAYABILITY).includes(k))).toEqual([]);
    expect(keysOf(input.media).filter((k) => privateKeys(MEDIA_SAYABILITY).includes(k))).toEqual([]);
    expect(keysOf(input.posts).filter((k) => privateKeys(POST_SAYABILITY).includes(k))).toEqual([]);
    expect(keysOf(input.questions).filter((k) => privateKeys(LISTING_QUESTION_SAYABILITY).includes(k))).toEqual([]);

    const context = buildViviaContext(input, new Date());
    console.log(JSON.stringify({ media: context.media.map((m) => m.name), posts: context.posts.length, questions: context.questions.map((q) => q.question), readiness: context.readiness }));
    expect(context.questions.every((q) => typeof q.answer === 'string' && q.answer.trim() !== '')).toBe(true);
    expect(context.media.filter((m) => m.shot === 'PAPERS' || m.kind === 'DOCUMENT')).toEqual([]);
  });
});
