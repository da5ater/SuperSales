import { describe, expect, it } from 'vitest';

import { officeIdOfProfile, officeName, officesByProfile, planOffice, profileKey } from 'src/groups/office';

const KEY = 'https://www.facebook.com/profile.php?id=100012345';

describe('profileKey', () => {
  it('gives one link per person, whichever group the watcher saw them in', () => {
    for (const link of [
      'https://www.facebook.com/groups/desouk-akarat/user/100012345/',
      'https://m.facebook.com/groups/other/user/100012345',
      'facebook.com/profile.php?id=100012345&ref=share',
      'https://web.facebook.com/profile.php?id=100012345',
    ])
      expect(profileKey(link)).toBe(KEY);
  });

  it('keeps a page\'s own name, lower case and without a trailing slash', () => {
    expect(profileKey('https://www.facebook.com/Maktab.AlNoor/')).toBe('https://www.facebook.com/maktab.alnoor');
  });

  it('is null for no link, a non-Facebook link, a group or a post', () => {
    for (const link of [null, '', 'https://example.com/maktab', 'https://www.facebook.com/groups/desouk-akarat', 'https://www.facebook.com/profile.php', 'https://www.facebook.com/permalink.php?story_fbid=1'])
      expect(profileKey(link)).toBeNull();
  });
});

describe('officeName', () => {
  it('takes the office the post names', () => {
    expect(officeName('لدينا جميع المساحات شقق ومحلات للبيع والإيجار في دسوق، مكتب البيت السعيد للتسويق العقاري', KEY)).toBe('مكتب البيت السعيد للتسويق العقاري');
  });

  it('falls back to the poster\'s id when the post names no office, or only "مكتب عقارات"', () => {
    expect(officeName('مكتب عقارات: عندنا أراضي زراعية', KEY)).toBe('سمسار من الجروبات · 100012345');
    expect(officeName('تشكيلة شقق للإيجار', 'https://www.facebook.com/maktab.alnoor')).toBe('سمسار من الجروبات · maktab.alnoor');
  });
});

describe('planOffice', () => {
  const offices = officesByProfile([
    { id: 'blocked', deletedAt: null, relationship: 'BLOCKED', facebookPage: { primaryLinkUrl: 'facebook.com/profile.php?id=7' } },
    { id: 'gone', deletedAt: '2026-12-01T00:00:00Z', relationship: 'NONE', facebookPage: { primaryLinkUrl: 'https://www.facebook.com/profile.php?id=8' } },
    { id: 'partner-old', deletedAt: '2026-12-01T00:00:00Z', relationship: 'NONE', facebookPage: { primaryLinkUrl: 'https://www.facebook.com/profile.php?id=9' } },
    { id: 'partner', deletedAt: null, relationship: 'PARTNER', facebookPage: { primaryLinkUrl: 'https://www.facebook.com/groups/x/user/9/' } },
    { id: 'no-page', deletedAt: null, relationship: null, facebookPage: { primaryLinkUrl: '' } },
  ]);
  const user = (id: number) => `https://www.facebook.com/groups/desouk/user/${id}/`;

  it('makes an office of a broker post\'s poster, its id from the page', () => {
    expect(planOffice('BROKER', user(100012345), 'مكتب البيت السعيد للتسويق', offices)).toEqual({
      officeId: officeIdOfProfile(KEY),
      create: { id: officeIdOfProfile(KEY), name: 'مكتب البيت السعيد للتسويق', officeType: 'OFFICE', facebookPage: { primaryLinkUrl: KEY } },
      blocked: false,
      rename: null,
    });
  });

  it('makes no office of a request or a listing by someone we do not know, nor of a post with no poster', () => {
    for (const label of ['REQUEST', 'LISTING', 'NOISE']) expect(planOffice(label, user(100012345), 'x', offices)).toEqual({ officeId: null, create: null, blocked: false, rename: null });
    expect(planOffice('BROKER', null, 'x', offices)).toEqual({ officeId: null, create: null, blocked: false, rename: null });
  });

  it('links any post by a known office, and says when the office is blocked', () => {
    expect(planOffice('REQUEST', user(7), 'x', offices)).toEqual({ officeId: 'blocked', create: null, blocked: true, rename: null });
    expect(planOffice('BROKER', user(9), 'x', offices)).toEqual({ officeId: 'partner', create: null, blocked: false, rename: null });
  });

  it('names an office we named for its poster\'s id from a later broker post that names it, and never one named by hand', () => {
    const named = officesByProfile([
      { id: 'ours', name: 'سمسار من الجروبات · 100012345', deletedAt: null, relationship: 'NONE', facebookPage: { primaryLinkUrl: KEY } },
      { id: 'hand', name: 'مكتب أبو علي', deletedAt: null, relationship: 'NONE', facebookPage: { primaryLinkUrl: 'https://www.facebook.com/profile.php?id=5' } },
    ]);
    expect(planOffice('BROKER', user(100012345), 'مكتب البيت السعيد للتسويق', named)).toMatchObject({ officeId: 'ours', rename: 'مكتب البيت السعيد للتسويق' });
    expect(planOffice('BROKER', user(100012345), 'عندنا شقق', named)).toMatchObject({ officeId: 'ours', rename: null });
    expect(planOffice('REQUEST', user(100012345), 'مكتب البيت السعيد', named)).toMatchObject({ rename: null });
    expect(planOffice('BROKER', user(5), 'مكتب البيت السعيد', named)).toMatchObject({ officeId: 'hand', rename: null });
  });

  it('leaves an office Mohamed put in the trash there', () => {
    expect(planOffice('BROKER', user(8), 'x', offices)).toEqual({ officeId: null, create: null, blocked: false, rename: null });
  });
});
