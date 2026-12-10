import { getRemovedFilesFieldFileIds } from 'src/engine/core-modules/file/files-field/utils/get-removed-files-field-file-ids.util';

const files = (...fileIds: string[]) =>
  fileIds.map((fileId) => ({ fileId, label: `${fileId}.png` }));

describe('getRemovedFilesFieldFileIds', () => {
  it('should return the old file when a file is replaced', () => {
    expect(
      getRemovedFilesFieldFileIds({
        before: { file: files('old'), thumbnail: files('old-thumb') },
        after: { file: files('new'), thumbnail: files('old-thumb') },
        filesFieldNames: ['file', 'thumbnail'],
      }),
    ).toEqual(['old']);
  });

  it('should return every file of a field that was emptied or set to null', () => {
    expect(
      getRemovedFilesFieldFileIds({
        before: { file: files('a', 'b'), thumbnail: files('t') },
        after: { file: [], thumbnail: null },
        filesFieldNames: ['file', 'thumbnail'],
      }),
    ).toEqual(['a', 'b', 't']);
  });

  it('should return nothing when files were only added or relabelled', () => {
    expect(
      getRemovedFilesFieldFileIds({
        before: { file: files('a') },
        after: { file: [{ fileId: 'a', label: 'renamed.png' }, ...files('b')] },
        filesFieldNames: ['file'],
      }),
    ).toEqual([]);
  });

  it('should skip a field missing from the record after the update', () => {
    expect(
      getRemovedFilesFieldFileIds({
        before: { file: files('a') },
        after: { name: 'x' },
        filesFieldNames: ['file'],
      }),
    ).toEqual([]);
  });

  it('should ignore fields that are not FILES fields', () => {
    expect(
      getRemovedFilesFieldFileIds({
        before: { file: files('a'), avatar: files('b') },
        after: { file: files('a'), avatar: [] },
        filesFieldNames: ['file'],
      }),
    ).toEqual([]);
  });
});
