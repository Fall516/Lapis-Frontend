import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { readRoamGroupChatSettings, saveRoamGroupChatEnabled } from '../utils/roamGroupSettings';
import { syncAutonomousRooms } from '../utils/roamGroupRuntimeSync';
import { roamGroupIssueText, roamGroupWaitingText, type RoamGroupIssue } from '../utils/roamGroupErrorText';

type Issues = { read: RoamGroupIssue | null; sync: RoamGroupIssue | null; save: RoamGroupIssue | null };
const noIssues: Issues = { read: null, sync: null, save: null };

/** key 绑定角色，迟到的上一角色回包不会覆盖当前开关。 */
export function RoamGroupChatSettings({ aiId }: { aiId: string }) {
  const [enabled, setEnabled] = useState(() => useAppStore.getState().roles.find((role) => role.id === aiId)?.roamGroupChatEnabled === true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [issues, setIssues] = useState<Issues>(noIssues);
  const [ready, setReady] = useState(false);
  const [waiting, setWaiting] = useState<RoamGroupIssue | null>(null);
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  const busy = useRef(false);
  useEffect(() => {
    const retry = () => { if (!busy.current) setReload((value) => value + 1); };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, []);
  // B18-1017：按服务端 code / 原因翻译成用户能懂的中文，不再只显示“连接失败”四字。
  const message = (reason: unknown): RoamGroupIssue => roamGroupIssueText(reason && typeof reason === 'object' ? reason as any : null);
  useEffect(() => {
    let alive = true;
    const revision = ++generation.current;
    const current = () => alive && revision === generation.current;
    setLoading(true);
    setIssues(noIssues);
    let readSequence = 0;
    const read = async () => {
      const sequence = ++readSequence;
      const latest = () => current() && sequence === readSequence;
      try {
        const settings = await readRoamGroupChatSettings(aiId);
        if (!latest()) return;
        setEnabled(settings.enabled);
        setReady(settings.ready);
        setIssues((value) => ({ ...value, read: settings.ready ? null : message({ code: settings.code, reason: settings.reason }) }));
        setWaiting(settings.enabled ? roamGroupWaitingText(settings.autonomousWaiting) : null);
        useAppStore.getState().updateRole(aiId, { roamGroupChatEnabled: settings.enabled });
      } catch (reason) {
        if (latest()) setIssues((value) => ({ ...value, read: message(reason) }));
      } finally { if (latest()) setLoading(false); }
    };
    // Reading the off switch must not depend on a successful full-roster upload.
    void read();
    void syncAutonomousRooms().then(() => { if (current()) return read(); })
      .catch((reason) => { if (current()) setIssues((value) => ({ ...value, sync: message(reason) })); });
    return () => { alive = false; };
  }, [aiId, reload]);
  const toggle = async () => {
    if (busy.current) return;
    busy.current = true;
    const revision = ++generation.current;
    const targetEnabled = !enabled;
    setSaving(true);
    setLoading(false);
    setIssues(noIssues);
    try {
      if (targetEnabled) {
        const confirmation = await syncAutonomousRooms(undefined, { requireConfirmed: true });
        if (!confirmation) throw Error('群聊设置尚未确认，请重试');
        confirmation.assertCurrent();
      }
      const value = await saveRoamGroupChatEnabled(aiId, !enabled);
      if (revision !== generation.current) return;
      setEnabled(value);
      useAppStore.getState().updateRole(aiId, { roamGroupChatEnabled: value });
    } catch (reason) {
      if (revision === generation.current) setIssues((value) => ({ ...value, save: targetEnabled ? message(reason) : { short: '关闭未确认', full: '关闭尚未确认，请重试' } }));
    } finally {
      busy.current = false;
      if (revision === generation.current) setSaving(false);
    }
  };
  const connectionPending = !ready && !enabled;
  const error = issues.save || issues.read || issues.sync;
  const warning = error?.full || '';
  const detail = error?.short || (enabled && !saving ? waiting?.short || '' : '');
  const hint = warning || (enabled ? waiting?.full || '' : '');
  return <>
    <button data-roam-group-chat-settings type="button" role="switch" aria-checked={enabled} disabled={saving}
      aria-label="自主参与群聊" aria-busy={saving}
      title={`${hint ? `${hint}；` : ''}${enabled ? '关闭自主参与群聊' : connectionPending ? '连接并开启自主参与群聊' : '开启自主参与群聊'}；遵守预留额度`}
      onClick={() => void toggle()}
      className={`min-w-0 rounded-full border px-2 py-1.5 text-[10px] transition active:scale-[0.98] disabled:opacity-60 ${enabled
        ? 'border-accent/35 bg-accent/10 text-accent-dim dark:text-accent'
        : 'border-brown-light/15 bg-cream/20 text-brown-light/38'}`}>
      <span className="inline-flex max-w-full items-center justify-center gap-1 leading-tight">
        {warning ? <AlertCircle size={9} className="shrink-0" /> : enabled && <Check size={9} strokeWidth={2.2} className="shrink-0" />}
        <span>自主参与群聊</span>
      </span>
      <span data-roam-group-connection={warning ? '' : undefined} role={warning ? 'status' : undefined} className="mt-0.5 block text-[8px] text-current/60">
        {saving ? '保存中…' : warning ? '连接失败' : enabled ? '已开启' : loading ? '连接中…' : '已关闭'}
      </span>
      {detail && !saving && <span data-roam-group-detail className="mt-0.5 block break-words text-[8px] leading-tight text-current/70">{detail}</span>}
    </button>
  </>;
}
