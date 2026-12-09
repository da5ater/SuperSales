import { STANDARD_OBJECT } from 'twenty-sdk/define';
import { describe, expect, it } from 'vitest';

import { STANDARD } from 'src/make-it-ours/state';

describe('make-it-ours state', () => {
  it("names Twenty's own objects and fields by the SDK's universal identifiers", () => {
    for (const [name, { object, fields }] of Object.entries(STANDARD)) {
      const sdk = STANDARD_OBJECT[name as keyof typeof STANDARD_OBJECT];
      expect(object, name).toBe(sdk.universalIdentifier);
      for (const [field, id] of Object.entries(fields)) {
        expect(id, `${name}.${field}`).toBe((sdk.fields as Record<string, { universalIdentifier: string }>)[field].universalIdentifier);
      }
    }
  });
});
