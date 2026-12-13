import { describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { handleUpload, uploadedMediaId } from 'src/posts/upload-run';
import { type Run } from 'src/running/track';

const LISTING = '00000000-0000-4000-8000-000000000001';
const FILES = ['f1', 'f2', 'f3'].map((fileId) => ({ fileId, label: `${fileId}.jpg`, extension: 'jpg', url: null }));

// Three staged files, each already made into a media (so no file is downloaded), and every gql call the run makes.
const fakeApi = () => {
  const queries: string[] = [];
  const api = {
    readWhereIn: vi.fn(async (plural: string, _fields: string, _by: string, ids: string[]) =>
      plural === 'listings' ? [{ id: LISTING, postUpload: FILES }] : ids.map((id) => ({ id })),
    ),
    readAll: vi.fn(async () => []),
    gql: vi.fn(async (query: string) => {
      queries.push(query);
      return {};
    }),
    updateByValue: vi.fn(async () => 0),
    createMany: vi.fn(async () => []),
  } as unknown as Api;
  return { api, queries };
};

// A run on which أوقف was pressed after the job's first step.
const stoppedAfterFirstFile = () => {
  let steps = 0;
  const run: Run = {
    step: () => {
      steps++;
    },
    get stopRequested() {
      return steps >= 1;
    },
    throwIfStopped: () => {},
  };
  return run;
};

describe('handleUpload', () => {
  it('writes nothing back to the field after a stop, so no new run starts, and still drafts what it made', async () => {
    const { api, queries } = fakeApi();

    const summary = await handleUpload(api, LISTING, stoppedAfterFirstFile());

    expect(summary.files).toEqual([{ fileId: 'f1', outcome: 'existed', mediaId: uploadedMediaId(LISTING, 'f1') }]);
    expect(queries.filter((query) => query.includes('updateListing'))).toEqual([]);
    expect(summary.drafts).toEqual({ created: 0, extended: 0 });
    expect(api.readAll).toHaveBeenCalled();
  });

  it('takes the handled files out of the field when it runs to the end', async () => {
    const { api, queries } = fakeApi();

    await handleUpload(api, LISTING);

    expect(queries.filter((query) => query.includes('updateListing'))).toHaveLength(1);
  });
});
