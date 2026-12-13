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

  it('keeps no real-looking phone in the set: only the +2010999900xx samples', () => {
    const phones = posts.flatMap((post) => post.text.match(/\d{10,}/g) ?? []);
    for (const phone of phones) expect(phone).toMatch(/^010999900\d\d$/);
  });
});
