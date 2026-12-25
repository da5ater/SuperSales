import { usePageLayoutContentContext } from '@/page-layout/contexts/PageLayoutContentContext';

export const useIsInPinnedTab = () => {
  const { isInPinnedTab = false } = usePageLayoutContentContext();

  return { isInPinnedTab };
};
