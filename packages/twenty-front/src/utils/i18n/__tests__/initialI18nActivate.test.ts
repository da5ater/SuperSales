import { dynamicActivate } from '~/utils/i18n/dynamicActivate';
import { initialI18nActivate } from '~/utils/i18n/initialI18nActivate';

jest.mock('~/utils/i18n/dynamicActivate', () => ({
  dynamicActivate: jest.fn(),
}));

const setUrl = (search: string) =>
  window.history.replaceState({}, '', `/welcome${search}`);

describe('initialI18nActivate', () => {
  beforeEach(() => {
    localStorage.clear();
    setUrl('');
    jest.mocked(dynamicActivate).mockClear();
    jest.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  });

  it('opens in Arabic for a fresh visitor whatever the browser language', () => {
    initialI18nActivate();

    expect(dynamicActivate).toHaveBeenCalledWith('ar-SA');
  });

  it('keeps a language the visitor picked before', () => {
    localStorage.setItem('locale', 'en');

    initialI18nActivate();

    expect(dynamicActivate).toHaveBeenCalledWith('en');
  });

  it('lets the url choose, and remembers it', () => {
    setUrl('?locale=fr-FR');

    initialI18nActivate();

    expect(dynamicActivate).toHaveBeenCalledWith('fr-FR');
    expect(localStorage.getItem('locale')).toBe('fr-FR');
  });
});
