import { useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, navigate, useRecordId } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { checkStatus, personRole } from 'src/front-components/office-activity';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { OFFICE_EVIDENCE_FRONT_COMPONENT } from 'src/ids';
import { type OfficeEvidence, type OfficeEvidenceReply } from 'src/jobs/office-evidence';

const button = {
  cursor: 'pointer', padding: '6px 10px', border: '1px solid #99c2bd', borderRadius: 6, background: '#edf8f7',
  color: '#124942', maxWidth: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.6,
} as const;
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 } as const;
const useActivityLabels = () => {
  const { t, locale } = useOfficeLanguage();
  const sources: Record<string, string> = { FACEBOOK_GROUP: t('جروب فيسبوك', 'Facebook group'), OWNER: t('المالك', 'Owner'), OTHER_OFFICE: t('مكتب تاني', 'Another office'), SIGN: t('يافطة', 'Sign') };
  const date = (value: string) => new Date(value).toLocaleDateString(locale, { timeZone: 'Africa/Cairo' });
  return { t, date, sources };
};

const open = (objectNameSingular: string, objectRecordId: string) =>
  navigate(AppPath.RecordShowPage, { objectNameSingular, objectRecordId });

type Item = OfficeEvidence['items'][number];

const Contribution = ({ item }: { item: Item }) => {
  const { t, date, sources } = useActivityLabels();
  const direct = item.kind === 'direct';
  const { author } = item;
  return (
    <div data-testid={`office-item-${item.kind}-${item.id}`} style={{ paddingBlock: 8, borderTop: '1px solid #94a3b866' }}>
      <strong>{direct ? t('من المكتب مباشرة', 'Directly from the office') : t('عن طريق شخص مرتبط بالمكتب', 'Via a person linked to the office')}</strong>
      <div>{sources[item.source] ?? t('مصدر غير معروف', 'Unknown source')} · {direct ? t('تاريخ النشر', 'Published') : t('تاريخ الرصد', 'Observed')} <bdi>{date(item.date)}</bdi></div>
      <div style={row}>
        {item.originals.length ? t('صاحب المنشور حسب الرصد', 'Author according to the sighting') : t('صاحب المنشور', 'Post author')}
        {author ? (
          <button type="button" style={button} onClick={() => void open('person', author.id)}>
            <bdi>{author.name || t('من غير اسم', 'Unnamed')}</bdi>
          </button>
        ) : t(' غير معروف', ' Unknown')}
      </div>
      <div>{t('سجّله', 'Recorded by')} <bdi>{item.enteredBy || t('غير معروف', 'Unknown')}</bdi></div>
      <button type="button" style={button} data-testid={`office-source-${item.id}`}
        onClick={() => void open(direct ? 'groupPost' : 'sighting', item.id)}>
        {direct ? t('افتح بوست الجروب', 'Open group post') : t('افتح الرصد', 'Open sighting')}
      </button>
      {item.originals.length > 0 && <div>{t('الرصد والبوست الأصلي لنفس المنشور، فحسبناه مرة واحدة.', 'The sighting and the original post refer to the same post, so we counted it once.')}</div>}
      {item.originals.map((post) => (
        <div key={post.id}>
          <div>{t('تاريخ النشر', 'Published')} <bdi>{date(post.postedAt)}</bdi> · {t('ناشر البوست الأصلي غير معروف', 'Original author unknown')}</div>
          <div>{t('سجّل البوست', 'Post recorded by')} <bdi>{post.enteredBy || t('غير معروف', 'Unknown')}</bdi></div>
          <button type="button" style={button} data-testid={`office-source-${post.id}`} onClick={() => void open('groupPost', post.id)}>
            {t('افتح بوست الجروب', 'Open group post')}
          </button>
        </div>
      ))}
    </div>
  );
};

const Activity = ({ office }: { office: OfficeEvidence }) => {
  const { t, date, sources } = useActivityLabels();
  const relationship: Record<string, string> = { NONE: t('عادي', 'Regular'), PARTNER: t('شريك', 'Partner'), BLOCKED: t('محظور', 'Blocked') };
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const latest = office.items[0];
  return (
    <div onKeyDown={(event) => {
      if (!expanded || event.key !== 'Escape' || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
      toggle.current?.focus?.();
    }}>
      <strong>{t('علاقتنا بالمكتب', 'Office relationship')} · {relationship[office.relationship ?? ''] ?? t('غير معروفة', 'Unknown')}</strong>
      {latest && <div>{t('آخر نشاط', 'Latest activity')} · {sources[latest.source]} · <bdi>{date(latest.date)}</bdi> · <bdi>{latest.author?.name || t('صاحب المنشور غير معروف', 'Unknown author')}</bdi></div>}
      {office.people.length > 0 && (
        <div style={{ maxHeight: '25vh', overflowY: 'auto', marginBlock: 8 }}>
          {office.people.map((person) => (
            <div key={person.id} style={row}>
              <button type="button" style={button} data-testid={`office-person-${person.id}`} onClick={() => void open('person', person.id)}>
                <bdi>{person.name || t('من غير اسم', 'Unnamed')}</bdi>
              </button>
              <span>{personRole(person, t)}</span>
            </div>
          ))}
          <div>{t('الاحتمال تقدير من عدد العقارات المختلفة. منشور واحد ما يحدّدش مهنة صاحبه.', 'The estimate is based on the number of distinct properties. One post does not establish a person’s occupation.')}</div>
        </div>
      )}
      <button type="button" ref={toggle} style={button} data-testid="office-count" aria-expanded={expanded}
        disabled={!latest} onClick={() => setExpanded(!expanded)}>
        {t('منشورات رصدناها للمكتب · آخر ٣٦٥ يوم', 'Posts observed for this office · Last 365 days')}
        {office.count !== null && <strong> · {office.state === 'checked' ? '' : t('آخر عدد محفوظ ', 'Last saved count ')}{office.count}</strong>}
        {latest && (expanded ? t(' · إخفاء التفاصيل', ' · Hide details') : t(' · شوف التفاصيل', ' · Show details'))}
      </button>
      <div role="status">{checkStatus(office, t)}{office.checkedAt && <> · {t('آخر حساب ناجح', 'Last successful count')} <bdi>{date(office.checkedAt)}</bdi></>}</div>
      {expanded && latest && (
        <div style={{ maxHeight: '45vh', overflowY: 'auto' }} tabIndex={0} data-testid="office-items">
          {office.state !== 'checked' && <strong>{t('دي المنشورات الموجودة دلوقتي. العدد المحفوظ ممكن يختلف.', 'These are the current posts. The saved count may differ.')}</strong>}
          <div>{t('بنحسب منشورات المكتب ورصد منشورات الأشخاص المرتبطين بيه، حتى لو مفيش بوست جروب مسجّل باسم المكتب.', 'We count office posts and sightings of posts by linked people, even when there is no group post in the office’s name.')}</div>
          {office.items.map((item) => <Contribution key={`${item.kind}-${item.id}`} item={item} />)}
        </div>
      )}
    </div>
  );
};

const LoadOffice = ({ id }: { id: string }) => {
  const { t, dir } = useOfficeLanguage();
  const errors = {
    forbidden: t('نشاط المكتب مش متاح بصلاحياتك', 'You do not have permission to see office activity'),
    missing: t('المكتب مش موجود', 'Office not found'),
    conflict: t('حالة الحساب اتغيّرت. اضغط تحديث عشان تشوف النتيجة.', 'The count has changed. Refresh to see the result.'),
    error: t('ما قدرناش نجيب نشاط المكتب. اضغط تحديث.', 'Could not load office activity. Refresh to try again.'),
  };
  const [reply, setReply] = useState<OfficeEvidenceReply>();
  const [loading, setLoading] = useState<'read' | 'retry' | null>('read');
  const busy = useRef(false);
  const office = reply?.status === 'ok' ? reply.office : null;
  const load = async (runId?: string | null) => {
    const retry = runId !== undefined;
    if (busy.current) return;
    busy.current = true;
    setLoading(retry ? 'retry' : 'read');
    try {
      setReply(await callRoute<OfficeEvidenceReply>('/office-evidence', retry ? { officeId: id, retry, runId } : { officeId: id }));
    } catch {
      setReply({ status: 'error' });
    } finally {
      busy.current = false;
      setLoading(null);
    }
  };
  useEffect(() => { void load(); }, [id]);
  return (
    <div dir={dir} style={{ direction: dir, padding: 12, overflowWrap: 'anywhere', lineHeight: 1.65 }} data-testid="office-evidence">
      {office && <Activity office={office} />}
      {reply && reply.status !== 'ok' && <div role="alert">{errors[reply.status]}</div>}
      <div style={{ ...row, marginTop: 8 }}>
        <button type="button" style={button} data-testid="office-refresh" disabled={!!loading} onClick={() => void load()}>{t('تحديث', 'Refresh')}</button>
        {office?.canRetry && (
          <button type="button" style={button} data-testid="office-retry" disabled={!!loading} onClick={() => void load(office.runId)}>{t('إعادة الحساب', 'Recalculate')}</button>
        )}
        {loading && <span role="status">{loading === 'retry' ? t('بنحسب المنشورات دلوقتي…', 'Counting posts…') : t('بنحمّل نشاط المكتب…', 'Loading office activity…')}</span>}
      </div>
    </div>
  );
};

const OfficeActivity = () => {
  const id = useRecordId();
  return id ? <LoadOffice key={id} id={id} /> : null;
};

export default defineFrontComponent({
  universalIdentifier: OFFICE_EVIDENCE_FRONT_COMPONENT,
  name: 'office-evidence-front-component',
  description: 'نشاط المكتب ومصادر المنشورات المرصودة',
  component: OfficeActivity,
});
