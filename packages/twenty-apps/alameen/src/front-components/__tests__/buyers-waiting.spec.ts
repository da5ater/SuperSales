import { describe, expect, it } from 'vitest';

import { headline } from 'src/front-components/buyers-waiting';

describe('headline', () => {
  it('should say nobody is waiting for zero', () => {
    expect(headline(0)).toBe('مفيش مشتري مستني حاجة زي دي دلوقتي');
  });

  it('should use the Arabic count forms for one, two, 3 to 10 and 11 up', () => {
    expect(headline(1)).toBe('مشتري واحد بيدوّر على حاجة زي دي بالظبط');
    expect(headline(2)).toBe('مشتريين بيدوّروا على حاجة زي دي بالظبط');
    expect(headline(3)).toBe('3 مشترين بيدوّروا على حاجة زي دي بالظبط');
    expect(headline(10)).toBe('10 مشترين بيدوّروا على حاجة زي دي بالظبط');
    expect(headline(11)).toBe('11 مشتري بيدوّروا على حاجة زي دي بالظبط');
  });
});
