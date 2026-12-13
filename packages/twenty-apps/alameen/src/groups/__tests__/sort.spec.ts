import { describe, expect, it, vi } from 'vitest';

import { chooseTemplate, draftReply, NO_WHATSAPP_NOTE, sourceCode, whatsappDigits, wishLine } from 'src/groups/draft';
import { type AiProvider, llmSorter, openAiCompatible, sorterFromEnv } from 'src/groups/llm';
import { budget, normalize, size } from 'src/groups/rules';
import { parseSorted, type WishFields } from 'src/groups/sort';

describe('budget', () => {
  it.each([
    ['٥ مليون', 5_000_000],
    ['في حدود 5م', 5_000_000],
    ['مليون ونص', 1_500_000],
    ['٣ مليون ونص', 3_500_000],
    ['مليونين', 2_000_000],
    ['نص مليون', 500_000],
    ['500 ألف', 500_000],
    ['مليون و٢٠٠ ألف', 1_200_000],
    ['٣٠٠٠ في الشهر', 3_000],
    ['الميزانية ١٬٢٠٠٬٠٠٠', 1_200_000],
  ])('reads %s as %d', (text, want) => {
    expect(budget(text)).toEqual({ budgetMin: null, budgetMax: want });
  });

  it('reads a range, and never a phone, a size or a floor', () => {
    expect(budget('من ٢ ل ٣ مليون')).toEqual({ budgetMin: 2_000_000, budgetMax: 3_000_000 });
    expect(budget('شقة ١٥٠م الدور 3 كلمني 01099990012')).toEqual({ budgetMin: null, budgetMax: null });
  });
});

describe('size and normalising', () => {
  it('reads meters, قيراط and فدان', () => {
    expect(size('١٢٠ متر')).toBe(120);
    expect(size('3 قيراط')).toBe(525);
    expect(size('فدان')).toBe(4200);
  });

  it('turns Arabic-Indic digits and letter variants into one spelling', () => {
    expect(normalize('أرضـــ إيجار مدرسة ٣٤')).toBe('ارض ايجار مدرسه 34');
  });
});

describe('parseSorted', () => {
  it('takes a model\'s JSON, keeping only known types and our own areas', () => {
    const sorted = parseSorted(
      '{"label":"REQUEST","wantsBroker":false,"wish":{"dealType":"SALE","propertyTypes":["APARTMENT","CASTLE"],"areaNames":["المنشية","باريس"],"budgetMax":"1500000"}}',
      ['المنشية'],
    );
    expect(sorted).toEqual({
      label: 'REQUEST',
      wantsBroker: false,
      wish: { dealType: 'SALE', propertyTypes: ['APARTMENT'], areaNames: ['المنشية'], budgetMax: 1_500_000, budgetMin: null, paymentMode: 'EITHER', sizeM2: null },
    });
  });

  it('refuses bad JSON, an unknown label and a field of the wrong kind', () => {
    expect(() => parseSorted('not json')).toThrow(/not JSON/);
    expect(() => parseSorted({ label: 'SPAM' })).toThrow(/unknown label/);
    expect(() => parseSorted({ label: 'REQUEST', wish: { budgetMax: 'كتير' } })).toThrow(/budgetMax/);
    expect(() => parseSorted({ label: 'REQUEST', wantsBroker: 'yes' })).toThrow(/wantsBroker/);
  });

  it('drops a wish on anything but a request', () => {
    expect(parseSorted({ label: 'LISTING', wish: { dealType: 'SALE' } }).wish).toBeNull();
  });
});

describe('the AI provider', () => {
  const provider = (answer: string): AiProvider => ({ id: 'llm:test', complete: vi.fn(async () => answer) });

  it('sorts with the provider\'s JSON and names the model', async () => {
    const sorter = llmSorter(provider('{"label":"BROKER","wantsBroker":false,"wish":null}'), []);
    expect(sorter.id).toBe('llm:test');
    expect(await sorter.sort('لدينا جميع المساحات')).toEqual({ label: 'BROKER', wantsBroker: false, wish: null });
  });

  it('fails on bad JSON or a wrong label, so the post stays unsorted', async () => {
    await expect(llmSorter(provider('اهلا'), []).sort('x')).rejects.toThrow(/not JSON/);
    await expect(llmSorter(provider('{"label":"MAYBE"}'), []).sort('x')).rejects.toThrow(/unknown label/);
  });

  it('calls chat completions on the gateway with a JSON answer asked for', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"label":"NOISE"}' } }] }), text: async () => '' }));
    const answer = await openAiCompatible({ baseUrl: 'https://gateway.test/v1/', apiKey: 'k', model: 'm1', fetch }).complete({ system: 's', user: 'u' });

    expect(answer).toBe('{"label":"NOISE"}');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe('https://gateway.test/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer k');
    expect(JSON.parse(init.body)).toMatchObject({ model: 'm1', response_format: { type: 'json_object' } });
  });

  it('uses the rules unless all three settings are filled', () => {
    expect(sorterFromEnv({}, []).id).toBe('rules');
    expect(sorterFromEnv({ AI_BASE_URL: 'https://g', AI_API_KEY: ' ', AI_MODEL: 'm' }, []).id).toBe('rules');
    expect(sorterFromEnv({ AI_BASE_URL: 'https://g', AI_API_KEY: 'k', AI_MODEL: 'm' }, []).id).toBe('llm:m');
  });
});

describe('the drafted reply', () => {
  const wish: WishFields = { dealType: 'SALE', propertyTypes: ['BUILDING_LAND', 'AGRICULTURAL_LAND'], areaNames: ['شارع الجيش - دسوق (عينة)'], budgetMin: null, budgetMax: 5_000_000, paymentMode: 'CASH', sizeM2: null };
  const code = sourceCode('1a2b3c4d-0000-4000-8000-000000000000');

  it('picks broker, match or no match', () => {
    expect(chooseTemplate({ wantsBroker: true }, 3)).toBe('BROKER');
    expect(chooseTemplate({ wantsBroker: false }, 2)).toBe('MATCH');
    expect(chooseTemplate({ wantsBroker: false }, 0)).toBe('NO_MATCH');
  });

  it('says the wish in one line and codes the post', () => {
    expect(wishLine(wish)).toBe('أرض في شارع الجيش لحد 5 مليون');
    expect(code).toBe('G-1A2B3C');
    expect(whatsappDigits('010 9999 0012')).toBe('201099990012');
  });

  it('carries the WhatsApp link with the code in every template', () => {
    for (const template of ['MATCH', 'BROKER', 'NO_MATCH'] as const) {
      const draft = draftReply({ template, code, whatsapp: '+201099990012', wish, matches: 2 });
      expect(draft).toContain(`https://wa.me/201099990012?text=${encodeURIComponent('كود G-1A2B3C')}`);
    }
    expect(draftReply({ template: 'NO_MATCH', code, whatsapp: '+201099990012', wish, matches: 0 })).toContain('هسأل الناس اللي معايا');
    expect(draftReply({ template: 'MATCH', code, whatsapp: '+201099990012', wish, matches: 2 })).toContain('2 عروض مناسبة');
  });

  it('says the number is missing instead of a link when WHATSAPP_NUMBER is empty', () => {
    const draft = draftReply({ template: 'BROKER', code, whatsapp: '', wish: null, matches: 0 });
    expect(draft).not.toContain('wa.me');
    expect(draft.endsWith(`\n${NO_WHATSAPP_NOTE}`)).toBe(true);
  });
});
