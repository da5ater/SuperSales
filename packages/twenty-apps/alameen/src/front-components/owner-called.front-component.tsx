import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, closeSidePanel, enqueueSnackbar, navigate, unmountFrontComponent } from 'twenty-sdk/front-component';

import { PROPERTY_TYPES } from 'src/fields/property-types';
import { callRoute } from 'src/front-components/app-route';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { OWNER_CALLED_FRONT_COMPONENT } from 'src/ids';
import { offersFloor } from 'src/quick-add/owner-called';

// مالك كلمنا: one form from the command menu (Ctrl K) that makes the owner, the property and the listing.

type Area = { id: string; name: string };
type Saved = { ok: true; listingId: string; reusedPerson: boolean } | { ok: false; reason: string };

const styles = {
  root: { fontFamily: 'inherit', padding: 16, display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box', width: '100%' },
  title: { fontSize: 18, fontWeight: 600, margin: 0 },
  muted: { fontSize: 12, color: '#6b7280' },
  field: { display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 },
  row: { display: 'flex', gap: 12 },
  label: { fontSize: 12, color: '#374151' },
  input: { padding: '6px 8px', borderRadius: 6, border: '1px solid #d4d4d8', background: '#fff', font: 'inherit', width: '100%', boxSizing: 'border-box' },
  button: { padding: '8px 12px', borderRadius: 6, border: '1px solid #2563eb', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: 14 },
} as const;

const EMPTY = { ownerName: '', phone: '', propertyType: 'APARTMENT', areaId: '', street: '', sizeM2: '', floor: '', dealType: 'SALE', askingPrice: '' };
type Form = typeof EMPTY;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const OwnerCalled = () => {
  const { en, t, dir } = useOfficeLanguage();
  const [form, setForm] = useState<Form>(EMPTY);
  const [areas, setAreas] = useState<Area[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    callRoute<{ areas: Area[] }>('/owner-called', { action: 'form' })
      .then((answer) => setAreas(answer.areas))
      .catch((error) => enqueueSnackbar({ message: t('مقدرتش أحمل المناطق: ', 'Could not load areas. ') + errorText(error), variant: 'error' }));
  }, []);

  const change = (field: keyof Form) => (event: unknown) => {
    const value = readSerializedValue(event);
    if (typeof value === 'string') setForm((current) => ({ ...current, [field]: value }));
  };

  const onSave = async () => {
    setSaving(true);
    let listingId: string;
    try {
      const answer = await callRoute<Saved>('/owner-called', { action: 'save', ...form });
      if (!answer.ok) {
        const message = answer.reason.endsWith(' بس العرض ماتسجلش')
          ? answer.reason.split('. ').map((part) => widgetLabel(part, en)).join('. ')
          : widgetLabel(answer.reason, en);
        enqueueSnackbar({ message, variant: 'warning' });
        return;
      }
      // Saved: the form empties at once, so a failed move to the listing never invites a second save.
      listingId = answer.listingId;
      setForm(EMPTY);
      enqueueSnackbar({ message: answer.reusedPerson ? t('اتسجل على المالك اللي عندنا بنفس الرقم', 'Saved under the existing owner with this number') : t('اتسجل', 'Saved'), variant: 'success' });
    } catch (error) {
      enqueueSnackbar({ message: t('مقدرتش أسجّل: ', 'Could not save. ') + errorText(error), variant: 'error' });
      return;
    } finally {
      setSaving(false);
    }
    try {
      await navigate(AppPath.RecordShowPage, { objectNameSingular: 'listing', objectRecordId: listingId });
      unmountFrontComponent();
      closeSidePanel();
    } catch (error) {
      enqueueSnackbar({ message: t('اتسجل، بس مقدرتش أفتح العرض: ', 'Saved, but could not open the listing. ') + errorText(error), variant: 'warning' });
    }
  };

  const text = (field: keyof Form, label: string, extra: { ltr?: boolean; inputMode?: 'numeric' | 'decimal' | 'tel' } = {}) => (
    <label style={styles.field}>
      <span style={styles.label}>{label}</span>
      <input
        style={{ ...styles.input, direction: extra.ltr ? 'ltr' : dir }}
        data-testid={`owner-called-${field}`}
        value={form[field]}
        dir={extra.ltr ? 'ltr' : 'auto'}
        inputMode={extra.inputMode}
        onChange={change(field)}
        onInput={change(field)}
      />
    </label>
  );

  const select = (field: keyof Form, label: string, options: readonly (readonly [string, string])[]) => (
    <label style={styles.field}>
      <span style={styles.label}>{label}</span>
      <select style={styles.input} data-testid={`owner-called-${field}`} value={form[field]} onChange={change(field)}>
        {options.map(([value, optionLabel]) => (
          <option dir="auto" key={value} value={value}>{optionLabel}</option>
        ))}
      </select>
    </label>
  );

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="owner-called">
      <h2 style={styles.title}>{t('مالك كلمنا', 'Owner called')}</h2>
      <span style={styles.muted}>{t('فورم واحد. بيعمل العقار والعرض والمالك مرة واحدة.', 'Create the property, listing and owner in one form.')}</span>
      {text('ownerName', t('اسم المالك', 'Owner name'))}
      {text('phone', t('التليفون', 'Phone'), { ltr: true, inputMode: 'tel' })}
      <div style={styles.row}>
        {select('propertyType', t('النوع', 'Type'), PROPERTY_TYPES.map(([key, label]) => [key, widgetLabel(label, en)] as const))}
        {select('areaId', t('المنطقة', 'Area'), [['', ''] as const, ...areas.map(({ id, name }) => [id, name] as const)])}
      </div>
      {text('street', t('الشارع', 'Street'))}
      <div style={styles.row}>
        {text('sizeM2', t('المساحة (م²)', 'Size (m²)'), { inputMode: 'numeric' })}
        {offersFloor(form.propertyType) && text('floor', t('الدور', 'Floor'), { inputMode: 'numeric' })}
      </div>
      <div style={styles.row}>
        {select('dealType', t('البيع ولا الإيجار', 'Sale or rent'), [['SALE', t('بيع', 'Sale')], ['RENT', t('إيجار', 'Rent')]])}
        {text('askingPrice', t('السعر المطلوب', 'Asking price'), { inputMode: 'decimal' })}
      </div>
      <span style={styles.muted}>{t('للبيع السعر كله، وللإيجار في الشهر', 'Enter the full sale price or the monthly rent.')}</span>
      <button type="button" style={styles.button} data-testid="owner-called-save" disabled={saving} onClick={() => void onSave()}>{t('سجّل', 'Save')}</button>
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: OWNER_CALLED_FRONT_COMPONENT,
  name: 'owner-called-front-component',
  description: 'مالك كلمنا: فورم بيسجّل المالك والعقار والعرض مرة واحدة',
  component: OwnerCalled,
});
