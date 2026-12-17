import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { POST_REPORT_FRONT_COMPONENT } from 'src/ids';
import { type PostReport, type PostReportRow } from 'src/jobs/post-report';

// الإعلانات والبوستات on القمع: per post or ad, the leads it brought and how far they went. Loads once; the
// numbers are as fresh as the page.

const styles = {
  root: { direction: 'rtl', fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 6, boxSizing: 'border-box', width: '100%' },
  muted: { fontSize: 12, color: '#6b7280' },
  row: { display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) repeat(4, minmax(48px, 1fr))', gap: 8, fontSize: 13, alignItems: 'baseline' },
  name: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  tag: { fontSize: 11, color: '#1d4ed8', marginInlineStart: 6 },
  number: { textAlign: 'center' },
} as const;

const COLUMNS = ['جم', 'رديّنا', 'عاينوا', 'صفقات'] as const;

const Numbers = ({ row }: { row: Pick<PostReportRow, 'leads' | 'replied' | 'viewings' | 'deals'> }) => (
  <>
    {[row.leads, row.replied, row.viewings, row.deals].map((value, index) => (
      <span key={COLUMNS[index]} style={styles.number}>{value}</span>
    ))}
  </>
);

const PostReportWidget = () => {
  // undefined while loading; null when the caller's role may not read what is counted; 'failed' when the load broke
  const [report, setReport] = useState<PostReport | null | undefined | 'failed'>(undefined);

  useEffect(() => {
    callRoute<{ report: PostReport | null }>('/post-report', {})
      .then((answer) => setReport(answer.report))
      .catch((error: unknown) => {
        setReport('failed');
        enqueueSnackbar({ message: `مقدرتش أحمل تقرير البوستات: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, []);

  const loaded = typeof report === 'object' && report !== null ? report : null;

  return (
    <div style={styles.root} dir="rtl" data-testid="post-report">
      {report === undefined ? <span style={styles.muted}>بحمّل...</span> : null}
      {report === null ? <span style={styles.muted}>التقرير ده مش متاح ليك</span> : null}
      {report === 'failed' ? <span style={styles.muted}>مقدرتش أحمل التقرير، جرب تعمل refresh</span> : null}
      {loaded && loaded.rows.length === 0 ? (
        <span style={styles.muted} data-testid="post-report-empty">
          لسه مفيش عميل متسجل جه من بوست. اختار البوست في خانة «جه من بوست» على العميل.
        </span>
      ) : null}
      {loaded && loaded.rows.length > 0 ? (
        <>
          <div style={{ ...styles.row, ...styles.muted }}>
            <span>البوست</span>
            {COLUMNS.map((title) => (
              <span key={title} style={styles.number}>{title}</span>
            ))}
          </div>
          {loaded.rows.map((row) => (
            <div key={row.postId} style={styles.row} data-testid={`post-report-${row.postId}`}>
              <span style={styles.name} title={row.name}>
                <bdi>{row.name}</bdi>
                <span style={styles.tag}>{row.ad ? `إعلان · ${row.channelLabel}` : row.channelLabel}</span>
              </span>
              <Numbers row={row} />
            </div>
          ))}
          {loaded.hidden > 0 ? <span style={styles.muted}>و {loaded.hidden} بوست تاني أقل</span> : null}
          <div style={{ ...styles.row, fontWeight: 600 }} data-testid="post-report-total">
            <span>الكل</span>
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
