import { useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, navigate, useRecordId } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { checkStatus, personRole } from 'src/front-components/office-activity';
import { OFFICE_EVIDENCE_FRONT_COMPONENT } from 'src/ids';
import { type OfficeEvidence, type OfficeEvidenceReply } from 'src/jobs/office-evidence';

const relationship: Record<string, string> = { NONE: 'عادي', PARTNER: 'شريك', BLOCKED: 'محظور' };
const sources: Record<string, string> = { FACEBOOK_GROUP: 'جروب فيسبوك', OWNER: 'المالك', OTHER_OFFICE: 'مكتب تاني', SIGN: 'يافطة' };
const button = {
  cursor: 'pointer', padding: '6px 10px', border: '1px solid #99c2bd', borderRadius: 6, background: '#edf8f7',
  color: '#124942', maxWidth: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.6,
} as const;
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 } as const;
const date = (value: string) => new Date(value).toLocaleDateString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' });
const open = (objectNameSingular: string, objectRecordId: string) =>
  navigate(AppPath.RecordShowPage, { objectNameSingular, objectRecordId });

type Item = OfficeEvidence['items'][number];

const Contribution = ({ item }: { item: Item }) => {
  const direct = item.kind === 'direct';
  const { author } = item;
  return (
    <div data-testid={`office-item-${item.kind}-${item.id}`} style={{ paddingBlock: 8, borderTop: '1px solid #94a3b866' }}>
      <strong>{direct ? 'من المكتب مباشرة' : 'عن طريق شخص مرتبط بالمكتب'}</strong>
      <div>{sources[item.source] ?? 'مصدر غير معروف'} · {direct ? 'تاريخ النشر' : 'تاريخ الرصد'} <bdi>{date(item.date)}</bdi></div>
      <div style={row}>
        {item.originals.length ? 'صاحب المنشور حسب الرصد' : 'صاحب المنشور'}
        {author ? (
          <button type="button" style={button} onClick={() => void open('person', author.id)}>
            <bdi>{author.name || 'من غير اسم'}</bdi>
          </button>
        ) : ' غير معروف'}
      </div>
      <div>سجّله <bdi>{item.enteredBy || 'غير معروف'}</bdi></div>
      <button type="button" style={button} data-testid={`office-source-${item.id}`}
        onClick={() => void open(direct ? 'groupPost' : 'sighting', item.id)}>
        {direct ? 'افتح بوست الجروب' : 'افتح الرصد'}
      </button>
      {item.originals.length > 0 && <div>الرصد والبوست الأصلي لنفس المنشور، فحسبناه مرة واحدة.</div>}
      {item.originals.map((post) => (
        <div key={post.id}>
          <div>تاريخ النشر <bdi>{date(post.postedAt)}</bdi> · ناشر البوست الأصلي غير معروف</div>
          <div>سجّل البوست <bdi>{post.enteredBy || 'غير معروف'}</bdi></div>
          <button type="button" style={button} data-testid={`office-source-${post.id}`} onClick={() => void open('groupPost', post.id)}>
            افتح بوست الجروب
          </button>
        </div>
      ))}
    </div>
  );
};

const Activity = ({ office }: { office: OfficeEvidence }) => {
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
      <strong>علاقتنا بالمكتب · {relationship[office.relationship ?? ''] ?? 'غير معروفة'}</strong>
      {latest && <div>آخر نشاط · {sources[latest.source]} · <bdi>{date(latest.date)}</bdi> · <bdi>{latest.author?.name || 'صاحب المنشور غير معروف'}</bdi></div>}
      {office.people.length > 0 && (
        <div style={{ maxHeight: '25vh', overflowY: 'auto', marginBlock: 8 }}>
          {office.people.map((person) => (
            <div key={person.id} style={row}>
              <button type="button" style={button} data-testid={`office-person-${person.id}`} onClick={() => void open('person', person.id)}>
                <bdi>{person.name || 'من غير اسم'}</bdi>
              </button>
              <span>{personRole(person)}</span>
            </div>
          ))}
          <div>الاحتمال تقدير من عدد العقارات المختلفة. منشور واحد ما يحدّدش مهنة صاحبه.</div>
        </div>
      )}
      <button type="button" ref={toggle} style={button} data-testid="office-count" aria-expanded={expanded}
        disabled={!latest} onClick={() => setExpanded(!expanded)}>
        منشورات رصدناها للمكتب · آخر ٣٦٥ يوم
        {office.count !== null && <strong> · {office.state === 'checked' ? '' : 'آخر عدد محفوظ '}{office.count}</strong>}
        {latest && (expanded ? ' · إخفاء التفاصيل' : ' · شوف التفاصيل')}
      </button>
      <div role="status">{checkStatus(office)}{office.checkedAt && <> · آخر حساب ناجح <bdi>{date(office.checkedAt)}</bdi></>}</div>
      {expanded && latest && (
        <div style={{ maxHeight: '45vh', overflowY: 'auto' }} tabIndex={0} data-testid="office-items">
          {office.state !== 'checked' && <strong>دي المنشورات الموجودة دلوقتي. العدد المحفوظ ممكن يختلف.</strong>}
          <div>بنحسب منشورات المكتب ورصد منشورات الأشخاص المرتبطين بيه، حتى لو مفيش بوست جروب مسجّل باسم المكتب.</div>
          {office.items.map((item) => <Contribution key={`${item.kind}-${item.id}`} item={item} />)}
        </div>
      )}
    </div>
  );
};

const errors = {
  forbidden: 'نشاط المكتب مش متاح بصلاحياتك',
  missing: 'المكتب مش موجود',
  conflict: 'حالة الحساب اتغيّرت. اضغط تحديث عشان تشوف النتيجة.',
  error: 'ما قدرناش نجيب نشاط المكتب. اضغط تحديث.',
};

const LoadOffice = ({ id }: { id: string }) => {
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
    <div dir="rtl" style={{ direction: 'rtl', padding: 12, overflowWrap: 'anywhere', lineHeight: 1.65 }} data-testid="office-evidence">
      {office && <Activity office={office} />}
      {reply && reply.status !== 'ok' && <div role="alert">{errors[reply.status]}</div>}
      <div style={{ ...row, marginTop: 8 }}>
        <button type="button" style={button} data-testid="office-refresh" disabled={!!loading} onClick={() => void load()}>تحديث</button>
        {office?.canRetry && (
          <button type="button" style={button} data-testid="office-retry" disabled={!!loading} onClick={() => void load(office.runId)}>إعادة الحساب</button>
        )}
        {loading && <span role="status">{loading === 'retry' ? 'بنحسب المنشورات دلوقتي…' : 'بنحمّل نشاط المكتب…'}</span>}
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
