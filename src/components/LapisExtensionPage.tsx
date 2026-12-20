import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import {
  getLapisExtensionOrFallback,
  type LapisExtensionBlock,
  type LapisExtensionControlField,
  type LapisExtensionDefinition,
} from '../extensions/registry';

export interface LapisExtensionPageProps {
  route: string;
  schemaOverride?: LapisExtensionDefinition;
}

export function LapisExtensionPage({ route, schemaOverride }: LapisExtensionPageProps) {
  const uiShellMode = useAppStore((s) => s.uiShellMode);
  const setPage = useAppStore((s) => s.setPage);
  const schema = useMemo(() => schemaOverride || getLapisExtensionOrFallback(route), [route, schemaOverride]);
  const storageKey = `fall-ext-state:${schema.id}`;

  const [tabIdx, setTabIdx] = useState(0);
  const [toast, setToast] = useState('');
  const [extState, setExtState] = useState<Record<string, any>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) || {} : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    setTabIdx(0);
    try {
      const raw = localStorage.getItem(storageKey);
      setExtState(raw ? JSON.parse(raw) || {} : {});
    } catch {
      setExtState({});
    }
  }, [storageKey]);

  const commitState = (next: Record<string, any>) => {
    setExtState(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch { /* ignore */ }
  };

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2200);
  };

  const isLapis = uiShellMode === 'abyssal_v2';
  const tabs = schema.tabs.length > 0 ? schema.tabs : [];
  const activeTab = tabs[tabIdx] || tabs[0];

  const renderField = (f: LapisExtensionControlField) => {
    const val = extState[f.key] !== undefined ? extState[f.key] : f.defaultValue;
    if (f.kind === 'input') {
      return (
        <label key={f.key} className="block">
          <span className="block text-[10.5px] tracking-[0.15em] uppercase opacity-60 mb-1.5">{f.label}</span>
          <input
            type="text"
            value={String(val ?? '')}
            placeholder={f.placeholder}
            onChange={(e) => commitState({ ...extState, [f.key]: e.target.value })}
            className="w-full bg-transparent border-0 border-b border-current/25 py-2 text-[16px] font-light outline-none focus:border-[#4558d8]"
          />
        </label>
      );
    }
    if (f.kind === 'textarea') {
      return (
        <label key={f.key} className="block">
          <span className="block text-[10.5px] tracking-[0.15em] uppercase opacity-60 mb-1.5">{f.label}</span>
          <textarea
            rows={3}
            value={String(val ?? '')}
            placeholder={f.placeholder}
            onChange={(e) => commitState({ ...extState, [f.key]: e.target.value })}
            className="w-full bg-transparent border-0 border-b border-current/25 py-2 text-[16px] font-light leading-relaxed outline-none resize-none focus:border-[#4558d8]"
          />
        </label>
      );
    }
    if (f.kind === 'slider') {
      const numVal = Number(val ?? f.min);
      return (
        <div key={f.key} className="py-1">
          <div className="flex items-baseline justify-between mb-1.5">
            <span className="text-[13.5px] tracking-wide">{f.label}</span>
            <span className="text-[12.5px] font-mono tabular-nums opacity-80">{numVal}{f.unit || ''}</span>
          </div>
          <input
            type="range"
            min={f.min}
            max={f.max}
            step={f.step ?? 1}
            value={numVal}
            onChange={(e) => commitState({ ...extState, [f.key]: Number(e.target.value) })}
            className="w-full accent-[#4558d8]"
          />
        </div>
      );
    }
    if (f.kind === 'toggle') {
      const isOn = Boolean(val);
      return (
        <button
          key={f.key}
          type="button"
          onClick={() => commitState({ ...extState, [f.key]: !isOn })}
          className="w-full flex items-center justify-between gap-4 py-3 border-b border-current/15 text-left"
        >
          <div>
            <div className="text-[13.8px] tracking-wide">{f.label}</div>
            {f.sub && <div className="text-[11.5px] opacity-55 mt-0.5">{f.sub}</div>}
          </div>
          <span className={`text-xs font-mono tracking-[0.14em] ${isOn ? 'text-[#4558d8] dark:text-[#9ab8ff]' : 'opacity-45'}`}>
            {isOn ? '✦ ON' : '· OFF'}
          </span>
        </button>
      );
    }
    return null;
  };

  const renderBlock = (blk: LapisExtensionBlock, idx: number) => {
    if (blk.type === 'callout') {
      return (
        <div key={idx} className="border-l-[1.5px] border-[#4558d8] pl-4 py-0.5">
          <p className="text-[14px] font-light leading-[1.8] tracking-[0.03em]">{blk.text}</p>
          {blk.cite && <div className="text-[10px] tracking-[0.16em] uppercase opacity-55 mt-1.5">{blk.cite}</div>}
        </div>
      );
    }
    if (blk.type === 'prose') {
      return (
        <section key={idx} className="space-y-3.5">
          {blk.heading && (
            <h2 className="text-[15.5px] font-normal tracking-[0.06em]">
              {blk.kicker && <span className="text-[10px] tracking-[0.18em] uppercase opacity-55 mr-2">{blk.kicker}</span>}
              {blk.heading}
            </h2>
          )}
          {blk.paragraphs.map((p, pIdx) => (
            <p key={pIdx} className="text-[14.5px] font-light leading-[1.84] tracking-[0.03em] opacity-90">
              {p}
            </p>
          ))}
          {blk.meta && <div className="text-[11px] tracking-[0.1em] opacity-55 pt-1">{blk.meta}</div>}
        </section>
      );
    }
    if (blk.type === 'accordion') {
      return (
        <div key={idx} className="pl-4 border-l border-[#4558d8]/35 space-y-1">
          {blk.items.map((it) => {
            const k = `__acc_${it.id}`;
            const open = extState[k] !== undefined ? Boolean(extState[k]) : Boolean(it.defaultOpen);
            return (
              <div key={it.id} className="border-b border-current/15 py-2.5">
                <button
                  type="button"
                  onClick={() => commitState({ ...extState, [k]: !open })}
                  className="w-full flex items-baseline justify-between gap-3 text-left py-1"
                >
                  <span className="text-[14.5px] tracking-wide">{it.title}</span>
                  <span className="text-[11px] tracking-[0.1em] opacity-55 shrink-0">{open ? '收起' : (it.status || '展开 ›')}</span>
                </button>
                {open && (
                  <div className="pt-2.5 pb-1 space-y-2.5">
                    {it.paragraphs.map((p, pIdx) => (
                      <p key={pIdx} className="text-[14px] font-light leading-[1.82] tracking-[0.03em] opacity-85">{p}</p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }
    if (blk.type === 'table') {
      return (
        <table key={idx} className="w-full border-collapse text-left tabular-nums">
          <thead>
            <tr className="border-b border-current/25">
              {blk.columns.map((c, cIdx) => (
                <th key={cIdx} className={`pb-2 text-[10.5px] font-normal tracking-[0.15em] uppercase opacity-55 ${cIdx === blk.columns.length - 1 ? 'text-right' : ''}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {blk.rows.map((r, rIdx) => (
              <tr key={rIdx} className="border-b border-current/10">
                {r.map((cell, cIdx) => (
                  <td key={cIdx} className={`py-2.5 text-[13.2px] font-light ${cIdx === r.length - 1 ? 'text-right opacity-80' : ''}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    if (blk.type === 'kvList') {
      return (
        <div key={idx} className="divide-y divide-current/15">
          {blk.items.map((it, iIdx) => (
            <div key={iIdx} className="flex items-baseline justify-between gap-3 py-2.5">
              <div>
                <span className="text-[13.6px]">{it.label}</span>
                {it.sub && <span className="block text-[11px] opacity-55 mt-0.5">{it.sub}</span>}
              </div>
              <span className="text-[12.8px] font-mono tabular-nums opacity-75">{it.value}</span>
            </div>
          ))}
        </div>
      );
    }
    if (blk.type === 'controls') {
      return (
        <div key={idx} className="space-y-5">
          {blk.fields.map(renderField)}
          {blk.actions && blk.actions.length > 0 && (
            <div className="pt-2 space-y-2">
              {blk.actions.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    if (a.id === 'reset') commitState({});
                    else commitState({ ...extState });
                    flashToast(a.toast || '已保存 ✓');
                  }}
                  className="flex items-center gap-2 py-1.5 text-[13.2px] tracking-[0.08em] text-[#4558d8] dark:text-[#a8c2ff] active:opacity-70"
                >
                  <span>└── +</span>
                  <span>{a.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <div
      className={`h-full overflow-y-auto px-6 pt-3 pb-16 ${
        isLapis ? 'bg-[#03050a] text-[#ecf3ff]' : 'text-brown dark:text-[#f2ead9]'
      }`}
    >
      {!isLapis && (
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-current/10">
          <button
            type="button"
            onClick={() => setPage('space')}
            className="inline-flex items-center gap-1.5 py-1.5 text-xs tracking-[0.12em] opacity-75 hover:opacity-100"
          >
            <ArrowLeft size={15} />
            <span>返回空间</span>
          </button>
          <span className="text-[10px] font-mono tracking-[0.18em] uppercase opacity-45">{schema.telemetry || 'FALL · TPL'}</span>
        </div>
      )}

      <header className="pb-4">
        <div className="text-[10px] tracking-[0.22em] uppercase opacity-55 mb-1">{schema.code}</div>
        <h1 className="font-serif italic font-light text-[30px] leading-tight">{schema.titleEn}</h1>
        <div className="text-[12.5px] tracking-[0.14em] opacity-65 mt-1">{schema.titleCn}</div>
      </header>

      {tabs.length > 1 && (
        <nav className="flex items-center gap-6 border-b border-current/15 mb-6 overflow-x-auto">
          {tabs.map((t, idx) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTabIdx(idx)}
              className={`py-2.5 text-[12.5px] tracking-[0.1em] whitespace-nowrap border-b-[1.5px] transition ${
                idx === tabIdx ? 'border-[#4558d8] opacity-100' : 'border-transparent opacity-50 hover:opacity-80'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      )}

      {activeTab && <div className="space-y-7">{activeTab.blocks.map(renderBlock)}</div>}

      {toast && (
        <div className="fixed left-6 bottom-6 z-50 border-l-2 border-[#4558d8] pl-3 py-1 bg-black/80 text-white text-xs tracking-wider">
          {toast}
        </div>
      )}
    </div>
  );
}
