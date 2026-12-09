import { describe, expect, it } from 'vitest';

import { afterHash, beforeHash, type StoredMedia } from 'src/media/media-file';

const photo = (overrides: Partial<StoredMedia> = {}): StoredMedia => ({
  id: 'self',
  name: 'مطبخ',
  kind: 'PHOTO',
  deletedAt: null,
  file: [{ fileId: 'f', url: 'http://x/file' }],
  checksum: null,
  thumbnail: null,
  ...overrides,
});

describe('beforeHash', () => {
  it('leaves a destroyed or trashed media alone: a trashed one keeps its checksum', () => {
    expect(beforeHash(null)).toBe('skip');
    expect(beforeHash(photo({ deletedAt: '2026-12-01T00:00:00Z', checksum: 'h' }))).toBe('skip');
  });

  it('clears the derived fields of a live media whose file was removed, once', () => {
    expect(beforeHash(photo({ file: [], checksum: 'h' }))).toBe('clear');
    expect(beforeHash(photo({ file: [], thumbnail: [{ fileId: 't' }] }))).toBe('clear');
    expect(beforeHash(photo({ file: [] }))).toBe('nothing');
  });

  it('hashes a live media with a file', () => {
    expect(beforeHash(photo())).toBe('hash');
  });
});

describe('afterHash', () => {
  it('keeps the first copy: writes its checksum and makes a photo thumbnail', () => {
    expect(afterHash(photo(), 'h', null)).toEqual({ step: 'keep', writeChecksum: true, thumbnail: true });
    expect(afterHash(photo({ kind: 'VIDEO' }), 'h', null)).toEqual({ step: 'keep', writeChecksum: true, thumbnail: false });
  });

  it('writes nothing on a rerun', () => {
    expect(afterHash(photo({ checksum: 'h', thumbnail: [{ fileId: 't' }] }), 'h', null)).toEqual({ step: 'unchanged' });
    expect(afterHash(photo({ kind: 'DOCUMENT', checksum: 'h' }), 'h', null)).toEqual({ step: 'unchanged' });
  });

  it('makes a missing thumbnail without rewriting the checksum', () => {
    expect(afterHash(photo({ checksum: 'h' }), 'h', null)).toEqual({ step: 'keep', writeChecksum: false, thumbnail: true });
  });

  it('rewrites the checksum when the file was replaced', () => {
    expect(afterHash(photo({ checksum: 'old', thumbnail: [{ fileId: 't' }] }), 'new', null)).toEqual({
      step: 'keep',
      writeChecksum: true,
      thumbnail: false,
    });
  });

  it('marks a later copy of the same bytes as the duplicate, restoring a trashed original', () => {
    expect(afterHash(photo(), 'h', { id: 'first', deletedAt: null })).toEqual({ step: 'duplicate', twinId: 'first', restoreTwin: false });
    expect(afterHash(photo(), 'h', { id: 'first', deletedAt: '2026-12-01T00:00:00Z' })).toEqual({
      step: 'duplicate',
      twinId: 'first',
      restoreTwin: true,
    });
  });
});
