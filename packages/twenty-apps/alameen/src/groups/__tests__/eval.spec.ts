import { describe, expect, it } from 'vitest';

import { evaluate, formatEvaluation, loadTestPosts, TEST_AREAS } from 'src/groups/eval';
import { sorterFromEnv } from 'src/groups/llm';

// `yarn groups:eval`: the test set through whichever sorter the AI_* settings in the environment select (the
// rules without them), printed as the same table as the accuracy test. Off in `yarn test`, so no test calls a
// model.
describe.skipIf(!process.env.GROUPS_EVAL)('groups:eval', () => {
  it('prints the sorter\'s table over the test set', async () => {
    const result = await evaluate(sorterFromEnv(process.env, TEST_AREAS), loadTestPosts());
    console.log(formatEvaluation(result));
    expect(result.accuracy).toBeGreaterThan(0);
  });
});
