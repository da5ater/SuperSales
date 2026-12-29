import { currentUserState } from '@/auth/states/currentUserState';
import { currentWorkspaceMemberState } from '@/auth/states/currentWorkspaceMemberState';
import { currentWorkspaceState } from '@/auth/states/currentWorkspaceState';
import { isCurrentUserLoadedState } from '@/auth/states/isCurrentUserLoadedState';
import { tokenPairState } from '@/auth/states/tokenPairState';
import { createAtomSelector } from '@/ui/utilities/state/jotai/utils/createAtomSelector';
import { createAtomState } from '@/ui/utilities/state/jotai/utils/createAtomState';
import { isWorkspaceActiveOrSuspended } from 'twenty-shared/workspace';

// Anonymous and onboarding routes need no metadata. An unresolved login must wait.
export const metadataScopeSelector = createAtomSelector<
  string | null | undefined
>({
  key: 'metadataScopeSelector',
  get: ({ get }) => {
    if (!get(tokenPairState)) return null;
    const user = get(currentUserState);
    if (!get(isCurrentUserLoadedState) || !user) return undefined;

    const workspace = get(currentWorkspaceState);
    if (!workspace || !isWorkspaceActiveOrSuspended(workspace)) return null;

    const member = get(currentWorkspaceMemberState);
    if (!member) return undefined;

    return JSON.stringify([workspace.id, user.id, member.id, member.locale]);
  },
});

export const loadedMetadataScopeState = createAtomState<string | null>({
  key: 'loadedMetadataScopeState',
  defaultValue: null,
});
