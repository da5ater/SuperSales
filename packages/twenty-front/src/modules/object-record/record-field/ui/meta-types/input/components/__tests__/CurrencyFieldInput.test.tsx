import { render } from '@testing-library/react';

import { FieldInputEventContext } from '@/object-record/record-field/ui/contexts/FieldInputEventContext';
import { CurrencyFieldInput } from '@/object-record/record-field/ui/meta-types/input/components/CurrencyFieldInput';
import { CurrencyInput } from '@/ui/field/input/components/CurrencyInput';

jest.mock('@/ui/field/input/components/CurrencyInput', () => ({
  CurrencyInput: jest.fn(() => null),
}));

jest.mock(
  '@/object-record/record-field/ui/meta-types/hooks/useCurrencyField',
  () => ({
    useCurrencyField: () => ({
      draftValue: { amount: '876543', currencyCode: 'EGP' },
    }),
  }),
);

jest.mock(
  '@/ui/utilities/state/component-state/hooks/useAvailableComponentInstanceIdOrThrow',
  () => ({
    useAvailableComponentInstanceIdOrThrow: () => 'askingPrice',
  }),
);

describe('CurrencyFieldInput', () => {
  beforeEach(() => {
    jest.mocked(CurrencyInput).mockClear();
  });

  it('closes on Escape without passing the edited amount for persistence', () => {
    const onEscape = jest.fn();

    render(
      <FieldInputEventContext.Provider value={{ onEscape }}>
        <CurrencyFieldInput />
      </FieldInputEventContext.Provider>,
    );

    const [input] = jest.mocked(CurrencyInput).mock.calls[0];
    input.onEscape(input.value);

    expect(onEscape).toHaveBeenCalledWith({ skipPersist: true });
  });

  it('still submits the edited amount and currency on Enter and Tab', () => {
    const onEnter = jest.fn();
    const onTab = jest.fn();

    render(
      <FieldInputEventContext.Provider value={{ onEnter, onTab }}>
        <CurrencyFieldInput />
      </FieldInputEventContext.Provider>,
    );

    const [input] = jest.mocked(CurrencyInput).mock.calls[0];
    input.onEnter(input.value);
    input.onTab?.(input.value);

    const expected = {
      newValue: { amountMicros: 876543000000, currencyCode: 'EGP' },
    };
    expect(onEnter).toHaveBeenCalledWith(expected);
    expect(onTab).toHaveBeenCalledWith(expected);
  });
});
