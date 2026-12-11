import { isDefined } from 'twenty-shared/utils';

type FileItem = { fileId?: string | null };

const fileIdsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? (value as FileItem[])
        .map((fileItem) => fileItem?.fileId)
        .filter((fileId): fileId is string => isDefined(fileId))
    : [];

// The file ids an update took off a record's FILES fields: held before, gone after. A field the update
// did not return (undefined after) is left out, so a partial record never reads as "every file removed".
export const getRemovedFilesFieldFileIds = ({
  before,
  after,
  filesFieldNames,
}: {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  filesFieldNames: string[];
}): string[] => {
  const removed: string[] = [];

  for (const fieldName of filesFieldNames) {
    if (after[fieldName] === undefined) {
      continue;
    }

    const kept = new Set(fileIdsOf(after[fieldName]));

    for (const fileId of fileIdsOf(before[fieldName])) {
      if (!kept.has(fileId)) {
        removed.push(fileId);
      }
    }
  }

  return removed;
};
