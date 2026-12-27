import { type ReactNode } from 'react';

import { useOfficeLanguage } from 'src/front-components/use-office-language';

export const kinds = ['all', 'incoming', 'partner', 'referral'] as const;
export const statuses = ['all', 'expected', 'partial', 'collected', 'owed', 'paid', 'unapproved', 'review', 'notDue'] as const;
export type CollectionStatus = Exclude<typeof statuses[number], 'all'>;
export type CollectionView = {
  mode: 'board' | 'list';
  kind: typeof kinds[number];
  status: typeof statuses[number];
  query: string;
};

export const useStatusLabels = () => {
  const { t } = useOfficeLanguage();
  return {
    all: t('كل الحالات', 'All statuses'),
    expected: t('متوقع', 'Expected'),
    partial: t('اتحصّل جزء', 'Partially collected'),
    collected: t('اتحصّل كله', 'Collected'),
    owed: t('مستحق للدفع', 'Owed'),
    paid: t('مدفوع', 'Paid'),
    unapproved: t('في انتظار الاعتماد', 'Awaiting approval'),
    review: t('محتاج مراجعة', 'Needs review'),
    notDue: t('مش مستحق', 'Not due'),
  };
};

export const matches = (view: CollectionView, name: string, status: CollectionStatus) =>
  (view.status === 'all' || view.status === status) && name.toLowerCase().includes(view.query.trim().toLowerCase());

export const Outstanding = ({ amounts, testId, money }: {
  amounts: (number | null)[]; testId: string; money: (amount: number | null) => string;
}) => {
  const { t } = useOfficeLanguage();
  const known = amounts.filter((amount): amount is number => amount !== null);
  const missing = amounts.length - known.length;
  const total = known.reduce((sum, amount) => sum + amount, 0);
  return (
    <span>
      <strong data-testid={testId}>{money(missing && !total ? null : total)}</strong>
      {missing > 0 && <> · {t('مبالغ غير محددة', 'Unknown amounts')} <bdi>{missing}</bdi></>}
    </span>
  );
};

export const collectionLayout = (view: CollectionView) => ({
  display: 'flex', gap: 8, flexWrap: 'wrap', flexDirection: view.mode === 'list' ? 'column' : 'row',
} as const);

export const CollectionRows = <T,>({ view, section, rows, columns, render }: {
  view: CollectionView;
  section: 'commission' | 'partner';
  rows: { item: T; status: CollectionStatus }[];
  columns: readonly CollectionStatus[];
  render: (item: T, status: string) => ReactNode;
}) => {
  const labels = useStatusLabels();
  return (
    <div style={collectionLayout(view)} data-testid={`${section}-${view.mode}`}>
      {view.mode === 'list' ? rows.map(({ item, status }) => render(item, labels[status])) : columns.map((key) => {
        const cards = rows.filter(({ status }) => status === key);
        if (!cards.length && key !== 'expected' && key !== 'partial' && key !== 'collected') return null;
        return (
          <section key={key} style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, flex: '1 1 220px' }}
            data-testid={`${section}-column-${key}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, paddingBlock: 6, borderBottom: '1px solid #94a3b877' }}>
              <strong>{labels[key]}</strong>{cards.length}
            </div>
            {cards.map(({ item }) => render(item, labels[key]))}
          </section>
        );
      })}
    </div>
  );
};
