import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useEffect, useRef, useState } from 'react';

import { permissionMethods as methods, permissionScopes as scopes, type PermissionAnswer, type PermissionCommand, type PermissionRow } from 'src/decisions/contact-permission';
import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';

const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBlock: 8 } as const;
const field = { font: 'inherit', color: 'inherit', background: 'transparent', border: '1px solid #94a3b888', borderRadius: 6, padding: '4px 8px', maxWidth: '100%', minHeight: 40, minWidth: 0 } as const;
const button = { ...field, cursor: 'pointer', whiteSpace: 'normal' } as const;

export const ContactPermission = ({ recordId }: { recordId: string }) => {
  const { en: english, dir: direction } = useOfficeLanguage();
  const [answer, setAnswer] = useState<PermissionAnswer | null>(null);
  const [scope, setScope] = useState('');
  const [method, setMethod] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const reset = () => {
    setScope('');
    setMethod('');
  };
  const send = async (command: PermissionCommand) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await callRoute<PermissionAnswer>('/contact-permission', command);
      setAnswer(result);
      if (result.ok && command.action !== 'prepare') reset();
    } catch {
      setAnswer({ ok: false, reason: 'unavailable', locale: english ? 'en' : 'ar' });
    } finally {
      setBusy(false);
      pending.current = false;
    }
  };
  const read = () => void send({ action: 'read', personId: recordId });
  useEffect(read, [recordId]);

  const text = (en: string, ar: string) => english ? en : ar;
  const reasons = {
    eligible: text('Agreed to similar listings', 'وافق على عروض مشابهة'),
    withdrawn: text('Permission withdrawn', 'سحب الموافقة'),
    missing: text('Missing proof of permission', 'إثبات الموافقة ناقص'),
    differentScope: text('Permission covers a different purpose', 'الموافقة لغرض تاني'),
    requestOnly: text('This request only', 'الطلب ده بس'),
    invalid: text('Invalid proof of permission', 'بيانات الموافقة مش صحيحة'),
  };
  const labels: Record<string, string> = {
    HOME_VALUE: text('Home value only', 'تقييم البيت بس'),
    REQUEST_ONLY: reasons.requestOnly,
    SIMILAR_LISTINGS: text('Similar listings', 'عروض مشابهة'),
    WHATSAPP: text('WhatsApp', 'واتساب'),
    CALL: text('Phone call', 'مكالمة'),
    IN_PERSON: text('In person', 'وش لوش'),
    OTHER: text('Other', 'طريقة تانية'),
  };
  const proof = (person: PermissionRow) => (
    <span>
      <strong>{reasons[person.reason]}</strong>
      {person.whatsappWithdrawnAt && <> · <bdi>{person.whatsappWithdrawnAt}</bdi></>}
      {person.whatsappConsentAt && <> · {text('Agreed on', 'وافق يوم')} <bdi>{person.whatsappConsentAt}</bdi></>}
      {person.whatsappConsentScope && person.reason !== 'requestOnly' && <> · {labels[person.whatsappConsentScope] ?? text('Unknown scope', 'نوع مش معروف')}</>}
      {person.whatsappConsentHow && <> · {labels[person.whatsappConsentHow] ?? text('Unknown method', 'طريقة مش معروفة')}</>}
    </span>
  );
  const person = answer?.ok ? answer.person : null;
  const rows = answer?.ok && !busy ? answer.rows : undefined;
  const selectedScope = scopes.find((value) => value === scope);
  const selectedMethod = methods.find((value) => value === method);
  const member = (yes: boolean) => yes ? text('Yes', 'أيوه') : text('No', 'لأ');

  return (
    <div data-testid="contact-permission" dir={direction} style={{ direction, borderTop: '1px solid #94a3b866', paddingBlock: 10, overflowWrap: 'anywhere' }}>
      <div style={row}>
        <strong>{text('WhatsApp permission', 'موافقة واتساب')}</strong>
        <button style={button} type="button" data-testid="permission-refresh" disabled={busy} onClick={read}>
          {text('Refresh permission', 'حدّث الموافقة')}
        </button>
      </div>
      {busy && <div role="status">{text('Checking…', 'بنراجع…')}</div>}
      {answer && !answer.ok && !busy && <div role="alert">
        {answer.reason === 'restricted' ? text('You cannot view this list.', 'مش مسموحلك تشوف القائمة دي.')
          : text('Permission unavailable. Refresh to check the saved record.', 'الموافقة مش متاحة دلوقتي. حدّث عشان تراجع السجل المحفوظ.')}
      </div>}
      {answer?.ok && person && <>
        <div role="status" data-testid="permission-result">{!busy && proof(person)}</div>
        <div>
          {text('Leads group', 'جروب العملاء')} · {member(person.inLeadsGroup)} · {text('Broadcast membership', 'عضوية قائمة البث')} · {member(person.onBroadcastList)}
        </div>
        <div>{text('Membership does not prove permission. Saving replaces the previous scope and records today’s Cairo date without enrolling anyone or sending messages.', 'العضوية مش دليل موافقة. الحفظ بيغيّر النطاق السابق وبيسجّل تاريخ النهارده بتوقيت القاهرة من غير ما يضيف حد أو يبعت رسايل.')}</div>
        {!answer.canWrite && <div>{text('View only', 'للعرض بس')}</div>}
        {answer.canWrite && person.reason !== 'withdrawn' && (
          <div style={row} onKeyDown={(event) => { if (event.key === 'Escape') reset(); }}>
            <label style={{ minWidth: 0 }}>{text('Scope', 'نوع العروض')} {' '}
              <select style={field} data-testid="permission-scope" disabled={busy} value={scope}
                onChange={(event) => setScope(readSerializedValue(event) ?? '')}>
                <option value="">{text('Choose scope', 'اختار النوع')}</option>
                {scopes.map((value) => <option key={value} value={value}>{labels[value]}</option>)}
              </select>
            </label>
            <label style={{ minWidth: 0 }}>{text('Method', 'طريقة الموافقة')} {' '}
              <select style={field} data-testid="permission-method" disabled={busy} value={method}
                onChange={(event) => setMethod(readSerializedValue(event) ?? '')}>
                <option value="">{text('Choose method', 'اختار الطريقة')}</option>
                {methods.map((value) => <option key={value} value={value}>{labels[value]}</option>)}
              </select>
            </label>
            <button style={button} type="button" data-testid="permission-record" disabled={busy || !selectedScope || !selectedMethod}
              onClick={() => {
                if (selectedScope && selectedMethod) void send({ action: 'record', personId: recordId, scope: selectedScope, method: selectedMethod });
              }}>
              {text('Record permission', 'سجّل الموافقة')}
            </button>
            <button style={button} type="button" data-testid="permission-withdraw" disabled={busy}
              onClick={() => void send({ action: 'withdraw', personId: recordId })}>
              {text('Withdraw permission', 'سجّل سحب الموافقة')}
            </button>
          </div>
        )}
        <button style={button} type="button" data-testid="permission-prepare" disabled={busy}
          onClick={() => void send({ action: 'prepare', personId: recordId })}>
          {text('Preview similar listings', 'راجع قائمة العروض المشابهة')}
        </button>
        {rows && <>
          <div>{text('Snapshot only. Preview again to check for changes.', 'دي نتيجة آخر مراجعة. راجع القائمة تاني عشان تشوف أي تغيير.')}</div>
          {(['eligible', 'excluded'] as const).map((group) => {
            const eligible = group === 'eligible';
            const people = rows.filter((entry) => (entry.reason === 'eligible') === eligible);
            return (
              <div key={group} data-testid={'permission-' + group} style={{ marginBlock: 8 }}>
                <strong>{eligible ? text('Eligible', 'مسموح') : text('Excluded', 'مستبعد')}</strong> · {people.length}
                {!people.length && <div>{text('No people', 'مفيش حد')}</div>}
                {people.map((entry) => (
                  <div key={entry.id}>
                    <a href={'/object/person/' + entry.id} target="_blank" rel="noopener noreferrer"><bdi>{entry.name || text('Unnamed', 'بدون اسم')}</bdi> ↗</a> · {proof(entry)}
                  </div>
                ))}
              </div>
            );
          })}
        </>}
      </>}
    </div>
  );
};
