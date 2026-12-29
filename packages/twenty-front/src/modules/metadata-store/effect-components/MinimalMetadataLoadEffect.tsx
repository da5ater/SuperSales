import { currentWorkspaceMemberState } from '@/auth/states/currentWorkspaceMemberState';
import { SOURCE_LOCALE } from 'twenty-shared/translations';
import { isValidLocale } from 'twenty-shared/utils';
import { dynamicActivate } from '~/utils/i18n/dynamicActivate';
import { useLoadMinimalMetadata } from '@/metadata-store/hooks/useLoadMinimalMetadata';
import { useLoadStaleMetadataEntities } from '@/metadata-store/hooks/useLoadStaleMetadataEntities';
import { resetMetadataStore } from '@/metadata-store/hooks/useUpdateMetadataStoreDraft';
import { isMinimalMetadataReadyState } from '@/metadata-store/states/isMinimalMetadataReadyState';
import { metadataLoadedVersionState } from '@/metadata-store/states/metadataLoadedVersionState';
import {
  loadedMetadataScopeState,
  metadataScopeSelector,
} from '@/metadata-store/states/metadataScopeSelector';
import { metadataStoreState } from '@/metadata-store/states/metadataStoreState';
import {
  restoreMetadataSession,
  saveMetadataSession,
} from '@/metadata-store/utils/metadataSessionCache';
import { useAtomStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomStateValue';
import { useStore } from 'jotai';
import { useEffect } from 'react';
import { useErrorBoundary } from 'react-error-boundary';

export const MinimalMetadataLoadEffect = () => {
  const store = useStore();
  const metadataScope = useAtomStateValue(metadataScopeSelector);
  const metadataLoadedVersion = useAtomStateValue(metadataLoadedVersionState);
  const { loadMinimalMetadata } = useLoadMinimalMetadata();
  const { loadStaleMetadataEntities } = useLoadStaleMetadataEntities();
  const { showBoundary } = useErrorBoundary();

  useEffect(() => {
    if (store.get(loadedMetadataScopeState.atom) !== metadataScope) {
      resetMetadataStore(store);
      store.set(loadedMetadataScopeState.atom, null);
      if (metadataScope) restoreMetadataSession(store, metadataScope);
    }

    if (!metadataScope) {
      store.set(isMinimalMetadataReadyState.atom, metadataScope === null);
      return;
    }

    let cancelled = false;
    const isCurrent = () =>
      !cancelled &&
      store.get(metadataScopeSelector.atom) === metadataScope &&
      store.get(metadataLoadedVersionState.atom) === metadataLoadedVersion;

    const performLoad = async () => {
      const locale =
        store.get(currentWorkspaceMemberState.atom)?.locale ?? null;
      const language = isValidLocale(locale) ? locale : SOURCE_LOCALE;
      const [result] = await Promise.all([
        loadMinimalMetadata(isCurrent),
        dynamicActivate(language),
      ]);
      if (!result || !isCurrent()) return;

      await loadStaleMetadataEntities(result.staleEntityKeys, isCurrent);
      if (!isCurrent()) return;

      for (const key of [
        'objectMetadataItems',
        'fieldMetadataItems',
        'views',
        'navigationMenuItems',
        'pageLayouts',
      ] as const) {
        if (
          store.get(metadataStoreState.atomFamily(key)).status !== 'up-to-date'
        ) {
          throw new Error('Incomplete workspace metadata: ' + key);
        }
      }

      saveMetadataSession(store, metadataScope);
      store.set(loadedMetadataScopeState.atom, metadataScope);
      store.set(isMinimalMetadataReadyState.atom, true);
    };

    void performLoad().catch((error) => {
      if (isCurrent()) showBoundary(error);
    });

    return () => {
      cancelled = true;
    };
  }, [
    metadataScope,
    metadataLoadedVersion,
    loadMinimalMetadata,
    loadStaleMetadataEntities,
    store,
    showBoundary,
  ]);

  return null;
};
