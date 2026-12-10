import { describe, expect, it, vi } from 'vitest';

import { readGallery } from 'src/logic-functions/listing-gallery.logic-function';

const LISTING = 'a1a00000-0000-4000-8000-000003000001';

describe('readGallery', () => {
  it('should ask only for the public photos of the listing', async () => {
    const readAll = vi.fn().mockResolvedValue([]);
    await readGallery({ readAll } as never, LISTING);
    const [plural, , filter] = readAll.mock.calls[0];
    expect(plural).toBe('medias');
    expect(filter).toContain(`listingId: { eq: "${LISTING}" }`);
    expect(filter).toContain('kind: { eq: PHOTO }');
    expect(filter).toContain('visibility: { eq: PUBLIC }');
    expect(filter).toContain('checksum: { is: NOT_NULL }');
  });

  it.each([undefined, 7, '', 'x" }) { id } #'])('should send no request for the listingId %j', async (listingId) => {
    const readAll = vi.fn();
    expect(await readGallery({ readAll } as never, listingId)).toEqual({ photos: [], error: 'listingId' });
    expect(readAll).not.toHaveBeenCalled();
  });
});
