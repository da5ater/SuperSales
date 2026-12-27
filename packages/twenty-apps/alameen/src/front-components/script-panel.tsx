import { useEffect, useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { ViewingStudy } from 'src/front-components/viewing-study';
import {
  type Action, dayField, type Details, type Draft, editFields, type Reply, type Source, sourceFields, validDetails, validKey, validSelection,
} from 'src/scripts/draft';

const labels: Record<keyof Details | keyof Source, [string, string]> = {
  type: ['النوع', 'Type'], area: ['المجال', 'Area'], status: ['الحالة', 'Status'], effort: ['المجهود', 'Effort'],
  idea_from: ['مصدر الفكرة', 'Idea from'], tested_on: ['تاريخ التجربة', 'Tested on'], result: ['النتيجة', 'Result'],
  keep_rule: ['نثبته لو', 'Keep if'], drop_rule: ['نلغيه لو', 'Drop if'], check_after: ['تاريخ المراجعة', 'Review date'],
  evidence_channels: ['قنوات الدليل', 'Evidence channels'], rules_status: ['حالة القواعد', 'Rules status'],
  owner: ['المسؤول', 'Owner'], sourceChannel: ['قناة المصدر', 'Source channel'], hypothesis: ['الفرضية', 'Hypothesis'],
  eligibility: ['مين يناسبه الكلام', 'Eligible buyers'], guardrails: ['الضوابط', 'Guardrails'],
  startsOn: ['من تاريخ', 'Start date'], endsOn: ['لحد تاريخ', 'End date'], script: ['نص المكالمة فقط', 'Spoken script only'],
};
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBlock: 8 } as const;
const input = (id: string, label: string, value: string, change: (text: string) => void, date = false) => {
  const update = (event: unknown) => change(readSerializedValue(event) ?? '');
  return <label style={{ display: 'block', minWidth: 0, flex: '1 1 200px' }}>
    {label}
    <input data-testid={id} type={date ? 'date' : 'text'} value={value} onChange={update} onInput={update}
      style={{ display: 'block', width: '100%', boxSizing: 'border-box', padding: 6 }} />
  </label>;
};

export const ScriptPanel = () => {
  const { t } = useOfficeLanguage();
  const [drafts, setDrafts] = useState<Draft[]>();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [selected, setSelected] = useState<Source>({});
  const [preview, setPreview] = useState(false);
  const [details, edit] = useState<Details>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    callRoute<Reply>('/scripts', { action: 'list' }).then((reply) => {
      if (reply.ok) setDrafts(reply.drafts);
    }).catch(() => setFailed(true));
  }, []);
  const error = <div role="alert">{t('تعذّر حفظ أو تحميل التجربة. حدّث الصفحة وراجع التغييرات.', 'Could not save or load the experiment. Reload and check for changes.')}</div>;
  if (!drafts) return failed ? error : null;

  const draft = drafts.find((item) => item.key === key);
  const load = (item?: Draft) => {
    setKey(item?.key ?? '');
    setSelected(item?.selected ?? {});
    edit(item?.fields);
    setPreview(false);
    setFailed(false);
  };
  const submit = async (command: Action) => {
    setBusy(true);
    try {
      const reply = await callRoute<Reply>('/scripts', command);
      if (!reply.ok) return setFailed(true);
      setDrafts(reply.drafts);
      load(reply.drafts.find((item) => item.key === key));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const dirty = details && JSON.stringify(details) !== JSON.stringify(draft?.fields);
  const changedSource = !!draft && sourceFields.some((field) => selected[field] !== draft.selected[field]);
  const current = draft?.approved && !draft.paused && draft.approved.sourceRevision === draft.sourceRevision
    && JSON.stringify(draft.approved.fields) === JSON.stringify(details);
  return <div data-testid="script-panel" style={{ overflowWrap: 'anywhere' }}>
    <button data-testid="script-open" disabled={busy} aria-expanded={open} onClick={() => setOpen(!open)}>
      {t('نصوص المكالمات الخاصة', 'Private call scripts')}
    </button>
    {open && <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <div style={row}>
        <button onClick={() => load()}>{t('فكرة جديدة', 'New idea')}</button>
        {drafts.map((item) => <button key={item.variableId} data-testid={'script-load-' + item.variableId}
          onClick={() => load(item)}><bdi>{item.key}</bdi></button>)}
      </div>
      <p>{t('اختار رمز ثابت من حروف إنجليزية وأرقام من غير اسم الملف. انقل بس القيم اللي اخترتها. بلاش أي نص خاص في نص المكالمة.',
        'Use a stable code of letters or digits, without a file name. Copy only selected values. Keep private notes out of the spoken script.')}</p>
      {input('script-key', t('رمز المصدر المحلي', 'Local source code'), key, (value) => {
        if (value !== key) { load(); setKey(value); }
      })}
      <fieldset disabled={dirty} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <div style={row}>
          {sourceFields.map((field) => <button key={field} data-testid={'script-pick-' + field} aria-pressed={selected[field] !== undefined}
            onClick={() => {
              const next = { ...selected };
              if (next[field] === undefined) next[field] = '';
              else delete next[field];
              setSelected(next);
              setPreview(false);
            }}>{selected[field] !== undefined ? '✓ ' : ''}{t(...labels[field])}</button>)}
        </div>
        <div style={row}>
          {sourceFields.map((field) => selected[field] !== undefined && <div key={field} style={{ flex: '1 1 200px', minWidth: 0 }}>
            {input('script-input-' + field, t(...labels[field]), selected[field], (value) => {
              setSelected((values) => ({ ...values, [field]: value })); setPreview(false);
            }, dayField(field))}
          </div>)}
        </div>
      </fieldset>
      <button data-testid="script-preview" disabled={!validKey(key) || !validSelection(selected) || dirty} onClick={() => setPreview(true)}>
        {t('عاين الحقول المختارة', 'Preview selected fields')}
      </button>
      {preview && <div data-testid="script-preview-values">
        <strong><bdi>{key}</bdi></strong>
        {sourceFields.map((field) => selected[field] !== undefined && <div key={field}>{t(...labels[field])} · <bdi>{selected[field]}</bdi></div>)}
        <button data-testid="script-confirm" disabled={dirty} onClick={() => submit({ action: 'import', key, selected, revision: draft?.revision ?? null })}>
          {t('احفظ الحقول المختارة', 'Import selected fields')}
        </button>
      </div>}
      {changedSource && <p>{t('عاين واحفظ الحقول الجديدة قبل التعديل أو الاعتماد.', 'Preview and import the changed fields before editing or approving.')}</p>}
      {draft && details && <fieldset disabled={changedSource} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <details>
          <summary>{t('مراجعات المصدر', 'Source revisions')}</summary>
          {draft.sources?.map((source) => <div key={source.sourceRevision}>
            <bdi>{source.sourceRevision}</bdi>
            {sourceFields.map((field) => source.selected[field] !== undefined && <div key={field}>{t(...labels[field])} · <bdi>{source.selected[field]}</bdi></div>)}
          </div>)}
        </details>
        <h4>{t('راجع النسخة قبل الاعتماد', 'Review before approval')}</h4>
        {draft.conflicts.length > 0 && <div role="alert" data-testid="script-conflict">
          {t('احتفظنا بتعديلاتك. راجع القيم الجديدة قبل الحفظ.', 'Kept your edits. Check the incoming values before saving.')}
          {draft.conflicts.map((field) => <div key={field}>{t(...labels[field])} · <bdi>{draft.selected[field]}</bdi></div>)}
        </div>}
        <div style={row}>{editFields.map((field) => <div key={field} style={{ flex: field === 'script' ? '1 1 100%' : '1 1 200px', minWidth: 0 }}>
          {input('script-edit-' + field, t(...labels[field]), details[field], (value) => {
            setPreview(false);
            edit((values) => values && ({ ...values, [field]: value }));
          }, dayField(field))}
        </div>)}</div>
        {!validDetails(details) && <div>{t('كمّل كل الحقول. تاريخ النهاية والمراجعة لازم يكونوا من تاريخ البداية أو بعده.',
          'Complete all fields. End and review dates must be on or after the start date.')}</div>}
        <div style={row}>
          <button data-testid="script-save" disabled={!validDetails(details)}
            onClick={() => submit({ action: 'save', key, fields: details, revision: draft.revision })}>{t('احفظ التعديلات', 'Save edits')}</button>
          <button data-testid="script-approve" disabled={changedSource || Boolean(current) || dirty || !validDetails(details) || draft.conflicts.length > 0}
            onClick={() => submit({ action: 'approve', key, revision: draft.revision })}>{t('اعتمد النسخة', 'Approve version')}</button>
          {draft.approved && !draft.paused && <button data-testid="script-pause" disabled={dirty}
            onClick={() => submit({ action: 'pause', key, revision: draft.revision })}>{t('وقّف الاقتراحات', 'Pause suggestions')}</button>}
        </div>
        {draft.approved && <div role="status">
          {draft.paused ? <strong data-testid="script-paused">{t('الاقتراحات متوقفة', 'Suggestions paused')}</strong> : t('النسخة المعتمدة', 'Approved version')}
          {' · '}<bdi data-testid="script-version">{draft.approved.versionId}</bdi>
          <div><bdi>{draft.approved.fields.script}</bdi></div>
        </div>}
        {draft.approved && !dirty && <ViewingStudy key={draft.approved.versionId} draft={draft} approved={draft.approved}
          setBusy={setBusy} onRevision={(revision) => setDrafts((all) => all?.map((item) =>
            item.variableId === draft.variableId ? { ...item, revision } : item))} />}
      </fieldset>}
      {failed && error}
    </fieldset>}
  </div>;
};
