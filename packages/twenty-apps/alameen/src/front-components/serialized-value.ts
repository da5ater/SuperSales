// The front component sandbox dispatches input events with a non-standard shape: the value may live on
// e.detail.value, e.value or e.target.value (same helper as twenty-linear's create-issue form).
export const readSerializedValue = (event: unknown): string | undefined => {
  const shaped = event as { detail?: { value?: unknown }; value?: unknown; target?: { value?: unknown } };
  if (typeof shaped.detail?.value === 'string') return shaped.detail.value;
  if (typeof shaped.value === 'string') return shaped.value;
  if (typeof shaped.target?.value === 'string') return shaped.target.value;
  return undefined;
};
