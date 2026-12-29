import { currentWorkspaceMemberState } from '@/auth/states/currentWorkspaceMemberState';
import { i18n } from '@lingui/core';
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
  const scope = useAtomStateValue(metadataScopeSelector);
  const metadataLoadedVersion = useAtomStateValue(metadataLoadedVersionState);
  const { loadMinimalMetadata } = useLoadMinimalMetadata();
  const { loadStaleMetadataEntities } = useLoadStaleMetadataEntities();
  const { showBoundary } = useErrorBoundary();

  useEffect(() => {
    if (store.get(loadedMetadataScopeState.atom) !== scope) {
      resetMetadataStore(store);
      store.set(loadedMetadataScopeState.atom, null);
      if (scope) restoreMetadataSession(store, scope);
    }

    if (!scope) {
      store.set(isMinimalMetadataReadyState.atom, scope === null);
      return;
    }

    let cancelled = false;
    const isCurrent = () =>
      !cancelled &&
      store.get(metadataScopeSelector.atom) === scope &&
      store.get(metadataLoadedVersionState.atom) === metadataLoadedVersion;

    const performLoad = async () => {
      const locale =
        store.get(currentWorkspaceMemberState.atom)?.locale ?? null;
      const language = isValidLocale(locale) ? locale : SOURCE_LOCALE;
      const [result] = await Promise.all([
        loadMinimalMetadata(isCurrent),
        i18n.locale !== language && dynamicActivate(language),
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

      saveMetadataSession(store, scope);
      store.set(loadedMetadataScopeState.atom, scope);
      store.set(isMinimalMetadataReadyState.atom, true);
    };

    void performLoad().catch((error) => {
      if (isCurrent()) showBoundary(error);
    });

    return () => {
      cancelled = true;
    };
  }, [
    scope,
    metadataLoadedVersion,
    loadMinimalMetadata,
    loadStaleMetadataEntities,
    store,
    showBoundary,
  ]);

  return null;
};
