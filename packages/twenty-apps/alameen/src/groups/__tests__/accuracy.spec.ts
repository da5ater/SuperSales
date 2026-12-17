import { describe, expect, it } from 'vitest';

import { evaluate, formatEvaluation, loadTestPosts, TEST_AREAS } from 'src/groups/eval';
import { rulesSorter } from 'src/groups/rules';

const posts = loadTestPosts();

describe('the rules sorter on the test set', () => {
  it('labels at least 90% of the posts right, and reads the requests\' fields', async () => {
    const result = await evaluate(rulesSorter(TEST_AREAS), posts);
    console.log(formatEvaluation(result));

    expect(posts.length).toBeGreaterThanOrEqual(50);
    expect(result.failed).toBe(0);
    expect(result.accuracy).toBeGreaterThanOrEqual(0.9);
    expect(result.wantsBroker.right / result.wantsBroker.of).toBeGreaterThanOrEqual(0.9);
    for (const [field, { right, of }] of Object.entries(result.fields)) expect(right / of, field).toBeGreaterThanOrEqual(0.8);
  });

  // A listing's type and area decide which buyers it reaches; its size and price only rank it.
  it('reads the listings\' offers: type and area at least 90%, size and price at least 80%', async () => {
    const { offerFields } = await evaluate(rulesSorter(TEST_AREAS), posts);
    const share = (field: keyof typeof offerFields) => offerFields[field].right / offerFields[field].of;

    expect(offerFields.propertyType.of).toBeGreaterThanOrEqual(14);
    expect(share('propertyType')).toBeGreaterThanOrEqual(0.9);
    expect(share('areaName')).toBeGreaterThanOrEqual(0.9);
    expect(share('sizeM2')).toBeGreaterThanOrEqual(0.8);
    expect(share('price')).toBeGreaterThanOrEqual(0.8);
    expect(share('dealType')).toBeGreaterThanOrEqual(0.9);
  });

  it('keeps no real-looking phone in the set: only the +2010999900xx samples', () => {
    const phones = posts.flatMap((post) => post.text.match(/\d{10,}/g) ?? []);
    for (const phone of phones) expect(phone).toMatch(/^010999900\d\d$/);
  });
});
