import { DEAL } from 'src/ids';
import { guardOn, type createApi } from 'src/jobs/api';
import { collectionDate, type CollectionPeriod } from 'src/jobs/collection-gap';
import { cairoDayKey } from 'src/jobs/monthly-target';
import { type ViewerAccess } from 'src/roles/viewer';

export type CollectionChange = {
  change: { id: string; updatedAt: string; field: 'due' | 'followUp'; date: string | null };
};

export const saveCollectionDate = async (
  api: Pick<ReturnType<typeof createApi>, 'updateByValueIds'>,
  viewer: ViewerAccess,
  { change }: CollectionChange,
  periods: CollectionPeriod[] | null,
) => {
  const { id, updatedAt, field, date } = change;
  const row = periods?.flatMap((period) => period.rows).find((deal) => deal.id === id);
  if (!row || !updatedAt || row.updatedAt !== updatedAt || (field !== 'due' && field !== 'followUp')) return false;
  if (date !== null && (typeof date !== 'string' || !collectionDate(date))) return false;

  const key = field === 'due' ? 'collectionDueDate' : 'collectionFollowUpDate';
  if (!viewer.canUpdateField(DEAL.object, DEAL.field[key])) return false;
  if (field === 'followUp' && date !== null) {
    const today = cairoDayKey(new Date().toISOString());
    if (row.uncertain || row.status !== 'overdue' || !today || date < today) return false;
  }
  const written = await api.updateByValueIds('Deal', 'Deals', [{ id, value: date }], (value) => ({ [key]: value }), guardOn(updatedAt));
  return written.includes(id);
};
