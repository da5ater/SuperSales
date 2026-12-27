import { createAtomFamilyState } from '@/ui/utilities/state/jotai/utils/createAtomFamilyState';

export const sellerSaveStatusFamilyState = createAtomFamilyState<
  'idle' | 'saving' | 'failed',
  string
>({
  key: 'sellerSaveStatusFamilyState',
  defaultValue: 'idle',
});
