import { describe, expect, it } from 'vitest';

import { isolate } from 'src/command-center/emit';
import { afterHash, beforeHash, DUPLICATE_TASK_TITLE, duplicateTask, SENT_DUPLICATE_TASK_TITLE, type StoredMedia, type Twin } from 'src/media/media-file';

const photo = (overrides: Partial<StoredMedia> = {}): StoredMedia => ({
  id: 'self',
  name: 'مطبخ',
  kind: 'PHOTO',
  deletedAt: null,
  listingId: 'L1',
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
    expect(afterHash(photo(), 'h', null, false)).toEqual({ step: 'keep', writeChecksum: true, thumbnail: true });
    expect(afterHash(photo({ kind: 'VIDEO' }), 'h', null, false)).toEqual({ step: 'keep', writeChecksum: true, thumbnail: false });
  });

  it('writes nothing on a rerun', () => {
    expect(afterHash(photo({ checksum: 'h', thumbnail: [{ fileId: 't' }] }), 'h', null, false)).toEqual({ step: 'unchanged' });
    expect(afterHash(photo({ kind: 'DOCUMENT', checksum: 'h' }), 'h', null, false)).toEqual({ step: 'unchanged' });
  });

  it('makes a missing thumbnail without rewriting the checksum', () => {
    expect(afterHash(photo({ checksum: 'h' }), 'h', null, false)).toEqual({ step: 'keep', writeChecksum: false, thumbnail: true });
  });

  it('rewrites the checksum and remakes the thumbnail when a photo file was replaced', () => {
    expect(afterHash(photo({ checksum: 'old', thumbnail: [{ fileId: 't' }] }), 'new', null, false)).toEqual({
      step: 'keep',
      writeChecksum: true,
      thumbnail: true,
    });
  });

  it('marks a later copy of the same bytes as the duplicate, restoring a trashed original', () => {
    expect(afterHash(photo(), 'h', { id: 'first', deletedAt: null }, false)).toEqual({
      step: 'duplicate',
      twinId: 'first',
      restoreTwin: false,
      destroy: true,
    });
    expect(afterHash(photo(), 'h', { id: 'first', deletedAt: '2026-12-01T00:00:00Z' }, false)).toEqual({
      step: 'duplicate',
      twinId: 'first',
      restoreTwin: true,
      destroy: true,
    });
  });

  it('never destroys a duplicate that was sent', () => {
    expect(afterHash(photo(), 'h', { id: 'first', deletedAt: null }, true)).toEqual({ step: 'duplicate', twinId: 'first', restoreTwin: false, destroy: false });
  });
});

describe('duplicateTask', () => {
  const twin = (overrides: Partial<Twin> = {}): Twin => ({ id: 'first', deletedAt: null, name: 'مطبخ قديم', listingId: 'L1', listing: { name: 'شقة وسط البلد' }, ...overrides });

  it('names the kept media, and nothing about listings when both are on the same one', () => {
    const task = duplicateTask(photo(), twin(), true);
    expect(task.title).toBe(`${DUPLICATE_TASK_TITLE}: ${isolate('مطبخ')}`);
    expect(task.markdown).toContain('مطبخ قديم');
    expect(task.markdown).not.toContain('عرض');
    expect(task.listingId).toBeNull();
  });

  it('says where the kept photo is when it is on another listing, or on none', () => {
    const other = duplicateTask(photo({ listingId: 'L2' }), twin(), true);
    expect(other.markdown).toContain(`الصورة دي موجودة على عرض ${isolate('شقة وسط البلد')}، غيّر العرض بتاعها لو عايزها هنا`);
    expect(other.listingId).toBe('L2');

    const none = duplicateTask(photo({ listingId: 'L2' }), twin({ listingId: null, listing: null }), true);
    expect(none.markdown).toContain('مش متحطة على أي عرض');
    expect(none.listingId).toBe('L2');

    expect(duplicateTask(photo({ listingId: null }), twin(), true).listingId).toBeNull();
  });

  it('says a sent duplicate stayed and that Vivia sends the kept one instead', () => {
    const task = duplicateTask(photo(), twin(), false);
    expect(task.title).toBe(`${SENT_DUPLICATE_TASK_TITLE}: ${isolate('مطبخ')}`);
    expect(task.markdown).toContain('متشالش عشان اتبعت');
  });

  // A Latin name keeps its own direction inside the Arabic line, and Markdown in a name stays text.
  it('isolates names and escapes Markdown in them', () => {
    const task = duplicateTask(photo({ name: 'Kitchen *new*' }), twin({ name: '[old](x)' }), true);
    expect(task.title).toBe(`${DUPLICATE_TASK_TITLE}: ${isolate('Kitchen *new*')}`);
    expect(task.markdown).toContain(isolate(String.raw`\[old\]\(x\)`));
  });
});
