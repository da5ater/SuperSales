import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useCallback, useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { type FacebookSetup } from 'src/connections/facebook-consent';
import { FacebookConnect } from 'src/front-components/facebook-connect';
import { type Health } from 'src/connections/trial';
import { TrialSession } from 'src/front-components/trial-session';
import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { type AccountKey, type Connection, type ConnectionState } from 'src/connections/connections';
import { type PageFeed } from 'src/connections/page-feed';
import { CONNECTIONS_FRONT_COMPONENT } from 'src/ids';

type Status = { now: string; canConnect: boolean; accounts: Connection[]; trial?: Health[] };
type AiForm = { baseUrl: string; apiKey: string; model: string };

const EMPTY_FORM: AiForm = { baseUrl: '', apiKey: '', model: '' };
const SAVED_STANDS_MS = 15_000;

const CHIP: Record<ConnectionState, { color: string; background: string }> = {
  connected: { color: '#166534', background: '#dcfce7' },
  expiring: { color: '#92400e', background: '#fef3c7' },
  reconnect: { color: '#991b1b', background: '#fee2e2' },
  missing: { color: '#374151', background: '#e5e7eb' },
  later: { color: '#6b7280', background: '#f3f4f6' },
};

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 10, boxSizing: 'border-box', width: '100%' },
  cards: { display: 'flex', gap: 10, flexWrap: 'wrap' },
  card: { display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 260px', minWidth: 0, maxWidth: 420, overflowWrap: 'anywhere', padding: 10, borderRadius: 8, border: '1px solid #e5e5e5', background: '#fff', textAlign: 'start' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontWeight: 600, fontSize: 14 },
  chip: { fontSize: 12, padding: '1px 8px', borderRadius: 10, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  field: { display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12 },
  input: { font: 'inherit', fontSize: 13, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db' },
  row: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  button: { font: 'inherit', fontSize: 12, padding: '3px 12px', borderRadius: 6, border: '1px solid #9ca3af', background: '#fff', cursor: 'pointer' },
  primary: { font: 'inherit', fontSize: 12, padding: '3px 12px', borderRadius: 6, border: '1px solid #2563eb', background: '#2563eb', color: '#fff', cursor: 'pointer' },
} as const;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const Connections = () => {
  const { dir, t, en } = useOfficeLanguage();
  const titles: Record<AccountKey, { title: string; what: string }> = {
    meta: { title: t('النشر على فيسبوك', 'Facebook publishing'), what: t('حالة النشر على الصفحة', 'Page publishing status') },
    vivia: { title: t('بروفايل فيفيا', 'Vivia profile'), what: t('الحساب الشخصي اللي بيتابع الجروبات', 'The personal account that follows groups') },
    ai: { title: t('الذكاء الاصطناعي', 'AI'), what: t('بيفرز بوستات الجروبات', 'Sorts posts from groups') },
  };

  const [status, setStatus] = useState<Status | null>(null);
  const chipText = (connection: Connection) =>
    ({
      connected: t('متوصل', 'Connected'),
      expiring: t(`بيخلص بعد ${connection.daysLeft} يوم`, `Expires in ${connection.daysLeft} ${connection.daysLeft === 1 ? 'day' : 'days'}`),
      reconnect: t('محتاج توصيل تاني', 'Reconnect required'),
      missing: t('مش متوصل', 'Disconnected'),
      later: t('لسه', 'Pending'),
    })[connection.state];

  const [feed, setFeed] = useState<PageFeed | null>(null);
  const [setup, setSetup] = useState<FacebookSetup | null>(null);
  const [checking, setChecking] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [form, setForm] = useState<AiForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const translate = useRef(t);
  translate.current = t;
  const latestLoad = useRef(0);
  const latestFeed = useRef(0);
  const subscribing = useRef(false);
  // The AI card's state from a save. Twenty serves the old variables for about 10 s after it, so a check in that
  // window would still read the old key; the saved state stands until then.
  const saved = useRef<{ at: number; account: Connection } | null>(null);

  const checkFeed = useCallback(async (body: Record<string, unknown>, loadId: number, refreshTrial = false) => {
    const request = ++latestFeed.current;
    const result = await callRoute<PageFeed>('/connections/page-feed', body)
      .catch((): PageFeed => ({ state: 'reconnect', retryOnly: true, detail: translate.current('مقدرتش أتأكد من اشتراك التعليقات، اتأكد تاني', 'Could not verify the comment subscription. Check again.') }));
    if (loadId !== latestLoad.current || request !== latestFeed.current) return;
    if (refreshTrial) {
      const page = await callRoute<{ health?: Health[] }>('/connections/page-feed', { action: 'health' })
        .then(({ health }) => health?.find((item) => item.account === 'page'))
        .catch(() => undefined);
      if (loadId !== latestLoad.current || request !== latestFeed.current) return;
      setStatus((current) => current && {
        ...current,
        trial: current.trial?.map((item) => item.account === 'page' ? page ?? {
          account: 'page', managed: true, lastAlive: null, warning: translate.current('تعذّر الفحص، اتأكد تاني من الاتصالات', 'Could not check. Try again in Connections.'),
        } : item),
      });
    }
    setFeed(result);
  }, []);

  const refreshFeed = useCallback(() => checkFeed({}, latestLoad.current, setup?.mode === 'local'), [checkFeed, setup]);

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current;
    const savedAtStart = saved.current;
    setChecking(true);
    setFeed(null);
    try {
      const answer = await callRoute<Status>('/connections', {});
      if (loadId !== latestLoad.current) return;
      if (answer.canConnect) {
        const [nextSetup] = await Promise.all([
          callRoute<FacebookSetup>('/connections/page-feed', { action: 'facebook-setup' })
            .catch(() => ({ mode: 'missing' as const, message: translate.current('مقدرتش أراجع إعدادات فيسبوك. اضغط «اتأكد تاني».', 'Could not check Facebook settings. Select “Check again”.') })),
          checkFeed({}, loadId),
        ]);
        if (loadId === latestLoad.current) setSetup(nextSetup.mode ? nextSetup : null);
      }
      if (loadId !== latestLoad.current) return;
      const fresh = saved.current && (saved.current !== savedAtStart || Date.now() - saved.current.at < SAVED_STANDS_MS) ? saved.current.account : null;
      setStatus(fresh ? { ...answer, accounts: answer.accounts.map((account) => (account.account === fresh.account ? fresh : account)) } : answer);
    } catch (error) {
      if (loadId !== latestLoad.current) return;
      enqueueSnackbar({ message: `${translate.current('مقدرتش أتأكد من الاتصالات', 'Could not check connections')}: ${errorText(error)}`, variant: 'error' });
    } finally {
      if (loadId === latestLoad.current) setChecking(false);
    }
  }, [checkFeed]);

  useEffect(() => {
    void load();
  }, [load]);

  const change = (field: keyof AiForm) => (event: unknown) => {
    const value = readSerializedValue(event);
    if (typeof value === 'string') setForm((current) => ({ ...current, [field]: value }));
  };

  const connectAi = async () => {
    setSaving(true);
    try {
      const answer = await callRoute<{ ok: true; account: Connection } | { ok: false; reason: string }>('/connections/ai', form);
      if (!answer.ok) {
        enqueueSnackbar({ message: reportText(answer.reason, en), variant: 'warning' });
        return;
      }
      saved.current = { at: Date.now(), account: answer.account };
      // The key leaves the page as soon as it is saved.
      setForm(EMPTY_FORM);
      setAiOpen(false);
      setStatus((current) => current && { ...current, accounts: current.accounts.map((account) => (account.account === 'ai' ? answer.account : account)) });
      enqueueSnackbar({ message: t('الذكاء الاصطناعي اتوصل', 'AI connected'), variant: 'success' });
    } catch (error) {
      enqueueSnackbar({ message: `${t('مقدرتش أوصّل', 'Could not connect')}: ${errorText(error)}`, variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const input = (field: keyof AiForm, label: string, placeholder: string, secret = false) => (
    <label style={styles.field}>
      <span>{label}</span>
      <input
        style={{ ...styles.input, direction: 'ltr' }}
        data-testid={`connections-ai-${field}`}
        type={secret ? 'password' : 'text'}
        dir="ltr"
        autoComplete="off"
        placeholder={placeholder}
        value={form[field]}
        onChange={change(field)}
        onInput={change(field)}
      />
    </label>
  );

  const action = (connection: Connection) => {
    if (connection.account === 'meta' && status?.canConnect && setup) {
      return (
        <div data-testid="connection-feed" style={{ ...styles.field, borderTop: '1px solid #e5e5e5', paddingTop: 8, gap: 6 }}>
          <strong>{t('تعليقات الصفحة', 'Page comments')}</strong>
          <FacebookConnect setup={setup} refresh={refreshFeed} key={setup.mode === 'missing' ? 'missing' : setup.mode + setup.pageId}>
            {!feed ? null : 'detail' in feed ? (
              <>
                <bdi style={{ overflowWrap: 'anywhere' }}>{reportText(feed.detail, en)}</bdi>
                {!feed.retryOnly && (
                  <span style={styles.muted}>
                    {t('لو الصلاحيات اتغيّرت، وصّل الصفحة تاني ووافق على قراءة التعليقات، واضغط «اتأكد تاني».', 'If permissions changed, reconnect the page, allow access to comments and select “Check again”.')}
                  </span>
                )}
              </>
            ) : (
              <>
                <span>{t('الصفحة', 'Page')} <bdi>{feed.pageId}</bdi> {t('· التطبيق', '· App')} <bdi>{feed.appId}</bdi></span>
                {feed.state === 'available' ? (
                  <button
                    type="button"
                    style={styles.primary}
                    data-testid="connections-feed-subscribe"
                    disabled={checking}
                    onClick={async () => {
                      if (subscribing.current) return;
                      subscribing.current = true;
                      setChecking(true);
                      const loadId = ++latestLoad.current;
                      await checkFeed({ action: 'subscribe', pageId: feed.pageId, appId: feed.appId }, loadId, setup.mode === 'local');
                      subscribing.current = false;
                      if (loadId === latestLoad.current) setChecking(false);
                    }}
                  >
                    {t('اشترك في تحديثات الصفحة', 'Subscribe to page updates')}
                  </button>
                ) : (
                  <strong data-testid="connections-feed-confirmed">{t('فيسبوك أكّد الاشتراك', 'Facebook confirmed the subscription')}</strong>
                )}
                {setup.mode === 'local' ? <span>{t('التجربة محلية فقط. مفيش ردود بتتبعت لفيسبوك.', 'Local test only. No replies go to Facebook.')}</span> :
                <span>{t('لسه ما اتأكدناش من وصول تعليق من حد برّه فريق التطبيق. مفيش ردود بتتبعت.', 'We have yet to receive a verified comment from outside the app team. No replies are being sent.')}</span>}
                {feed.replyMissing.length > 0 && (
                  <span style={{ overflowWrap: 'anywhere' }}>
                    {t('ناقص للرد العلني:', 'Required for public replies:')} <bdi>{feed.replyMissing.join(t('، ', ', '))}</bdi>.
                    {setup.mode === 'local' ? t(' جرّب توصيل الصفحة تاني واختار «موافق مع الرد المحلي».', ' Reconnect the page and select “Allow local replies”.') : <>
                    {feed.replyMissing.includes('MODERATE') && t(' اطلب من مسؤول الصفحة صلاحية الإشراف على التعليقات.', ' Ask the page admin for permission to moderate comments.')}
                    {feed.replyMissing.includes('pages_manage_engagement') && t(' فعّل صلاحية الرد للتطبيق في فيسبوك.', ' Allow the app to reply on Facebook.')}
                    </>}
                  </span>
                )}
              </>
            )}
          </FacebookConnect>
        </div>
      );
    }
    if (connection.account !== 'ai') return null;
    if (!status?.canConnect) return <span style={styles.muted}>{t('التوصيل لصاحب الحساب بس', 'Only the account owner can connect accounts')}</span>;
    if (!aiOpen) {
      return (
        <div style={styles.row}>
          <button type="button" style={styles.primary} data-testid="connections-ai-open" onClick={() => setAiOpen(true)}>
            {connection.state === 'missing' ? t('وصّل', 'Connect') : t('وصّل تاني', 'Reconnect')}
          </button>
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {input('baseUrl', t('العنوان', 'Base URL'), 'https://api.openai.com/v1')}
        {input('apiKey', t('المفتاح', 'API key'), 'sk-…', true)}
        {input('model', t('الموديل', 'Model'), 'gpt-4o-mini')}
        <div style={styles.row}>
          <button type="button" style={styles.primary} data-testid="connections-ai-save" disabled={saving} onClick={() => void connectAi()}>
            {saving ? t('بجرّب…', 'Testing…') : t('جرّب واحفظ', 'Test and save')}
          </button>
          <button
            type="button"
            style={styles.button}
            onClick={() => {
              setAiOpen(false);
              setForm(EMPTY_FORM);
            }}
          >
            {t('إلغاء', 'Cancel')}
          </button>
        </div>
        <span style={styles.muted}>{t('المفتاح بيتجرب الأول، ومبيتحفظش إلا لو اشتغل. بيتحفظ متشفر.', 'We test the key first and store it encrypted only if it works.')}</span>
      </div>
    );
  };

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="connections">
      <div style={styles.row}>
        <span style={styles.muted}>{checking ? t('بتأكد…', 'Checking…') : t('كل حساب بيتوصل مرة واحدة، والسيستم بيستخدمه من بعدها.', 'Connect each account once to keep using it here.')}</span>
        <button type="button" style={styles.button} data-testid="connections-recheck" disabled={checking} onClick={() => void load()}>
          {t('اتأكد تاني', 'Check again')}
        </button>
      </div>
      <div style={styles.cards}>
        {(status?.accounts ?? []).map((connection) => (
          <div key={connection.account} style={styles.card} data-testid={`connection-${connection.account}`}>
            <div style={styles.head}>
              <span style={styles.title}>{titles[connection.account].title}</span>
              <span style={{ ...styles.chip, ...CHIP[connection.state] }} data-testid={`connection-state-${connection.account}`}>
                {chipText(connection)}
              </span>
            </div>
            <span style={styles.muted}>{titles[connection.account].what}</span>
            {connection.detail ? (
              <span style={{ fontSize: 12 }} data-testid={`connection-detail-${connection.account}`}>
                <bdi>{reportText(connection.detail, en)}</bdi>
              </span>
            ) : null}
            {action(connection)}
            {status?.canConnect && status.trial?.filter(({ account }) => connection.account === (account === 'page' ? 'meta' : 'vivia')).map((item) =>
              <div key={item.account} style={{ ...styles.field, borderTop: '1px dashed #9ca3af', paddingTop: 8 }}>
                <strong>{t('تجربة محلية فقط', 'Local test only')}</strong>
                <TrialSession account={item.account} health={item} />
              </div>)}
          </div>
        ))}
      </div>
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: CONNECTIONS_FRONT_COMPONENT,
  name: 'connections-front-component',
  description: 'الاتصالات: one card per outside account, with its state and its Connect',
  component: Connections,
});
