import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { POST_REPORT_FRONT_COMPONENT } from 'src/ids';
import { type PostReport, type PostReportRow } from 'src/jobs/post-report';

// الإعلانات والبوستات on القمع: per post or ad, the leads it brought and how far they went. Loads once; the
// numbers are as fresh as the page.

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 6, boxSizing: 'border-box', width: '100%' },
  muted: { fontSize: 12, color: '#6b7280' },
  row: { display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) repeat(4, minmax(54px, 1fr))', gap: 8, fontSize: 13, alignItems: 'baseline' },
  name: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  tag: { fontSize: 11, color: '#1d4ed8', marginInlineStart: 6 },
  number: { textAlign: 'center' },
} as const;

const COLUMNS = ['leads', 'replied', 'viewings', 'deals'] as const;

const Numbers = ({ row }: { row: Pick<PostReportRow, 'leads' | 'replied' | 'viewings' | 'deals'> }) => (
  <>
    {COLUMNS.map((key) => (
      <span key={key} style={styles.number}>{row[key]}</span>
    ))}
  </>
);

const PostReportWidget = () => {
  const { dir, t, en } = useOfficeLanguage();
  // undefined while loading; null when the caller's role may not read what is counted; 'failed' when the load broke
  const [report, setReport] = useState<PostReport | null | undefined | 'failed'>(undefined);

  useEffect(() => {
    callRoute<{ report: PostReport | null }>('/post-report', {})
      .then((answer) => setReport(answer.report))
      .catch((error: unknown) => {
        setReport('failed');
        enqueueSnackbar({ message: `${t('مقدرتش أحمل تقرير البوستات', 'Could not load the post report')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, [t]);

  const loaded = typeof report === 'object' && report !== null ? report : null;

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="post-report">
      {report === undefined ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {report === null ? <span style={styles.muted}>{t('التقرير ده مش متاح ليك', 'You do not have access to this report')}</span> : null}
      {report === 'failed' ? <span style={styles.muted}>{t('مقدرتش أحمل التقرير، جرب تعمل refresh', 'Could not load the report. Refresh the page.')}</span> : null}
      {loaded && loaded.rows.length === 0 ? (
        <span style={styles.muted} data-testid="post-report-empty">
          {t('لسه مفيش عميل متسجل جه من بوست. اختار البوست في خانة «جه من بوست» على العميل.', 'No leads have been linked to a post yet. Choose a post in the lead’s “Source post” field.')}
        </span>
      ) : null}
      {loaded && loaded.rows.length > 0 ? (
        <>
          <div style={{ ...styles.row, ...styles.muted }}>
            <span>{t('البوست', 'Post')}</span>
            {[t('جم', 'Leads'), t('رديّنا', 'Replied'), t('عاينوا', 'Viewed'), t('صفقات', 'Deals')].map((title) => (
              <span key={title} style={styles.number}>{title}</span>
            ))}
          </div>
          {loaded.rows.map((row) => {
            const name = row.unnamed ? t('منشور من غير اسم', 'Unnamed post') : row.name;
            return (
              <div key={row.postId} style={styles.row} data-testid={`post-report-${row.postId}`}>
                <span style={styles.name} title={name}>
                  <bdi>{name}</bdi>
                  <span style={styles.tag}>{row.ad && t('إعلان · ', 'Ad · ')}{reportText(row.channelLabel, en)}</span>
                </span>
                <Numbers row={row} />
              </div>
            );
          })}
          {loaded.hidden > 0 ? <span style={styles.muted}>{t('و ' + loaded.hidden + ' بوست تاني أقل', loaded.hidden === 1 ? 'And 1 more post' : 'And ' + loaded.hidden + ' more posts')}</span> : null}
          <div style={{ ...styles.row, fontWeight: 600 }} data-testid="post-report-total">
            <span>{t('الكل', 'Total')}</span>
            <Numbers row={loaded.total} />
          </div>
        </>
      ) : null}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: POST_REPORT_FRONT_COMPONENT,
  name: 'post-report-front-component',
  description: 'الإعلانات والبوستات: leads, replies, viewings and deals per post or ad, on القمع',
  component: PostReportWidget,
});
