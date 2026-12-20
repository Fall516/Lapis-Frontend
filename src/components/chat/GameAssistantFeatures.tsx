import { useMemo, useState, type ReactNode } from 'react';
import { useAppStore, type GameAssistantScript, type Role, type RoleGameAssistant } from '../../stores/appStore';
import { collectGameAssistantInitialVariables, readGameAssistantVariables, writeGameAssistantVariables } from '../../utils/gameAssistant';
import { gameAssistantScriptCode, gameAssistantScriptIssue, normalizeGameAssistantScripts, prepareGameAssistantScriptImport, updateGameAssistantScript } from '../../utils/gameAssistantSettings';
import { ToggleSwitch } from '../ToggleSwitch';

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return <details className="group rounded-xl border border-cream-dark/20 p-2.5 dark:border-white/10">
    <summary className="cursor-pointer text-[12px] text-brown">{title}<span className="mt-1 block text-[10px] font-normal leading-relaxed text-brown-light/65">{hint}</span></summary>
    <div className="mt-2 space-y-2 border-t border-cream-dark/15 pt-2 dark:border-white/10">{children}</div>
  </details>;
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <div className="flex items-center justify-between gap-2 text-[11px] text-brown"><span>{label}</span><ToggleSwitch label={label} checked={checked} onCheckedChange={onChange} /></div>;
}

export function GameAssistantFeatures({ role, cfg, patch }: { role: Role; cfg: RoleGameAssistant; patch: (next: Partial<RoleGameAssistant>) => void }) {
  const worldbooks = useAppStore((s) => s.worldbooks);
  const [notice, setNotice] = useState('');
  const [variableDraft, setVariableDraft] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ path: number[]; name: string; code: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{ roleId: string; rows: GameAssistantScript[] } | null>(null);
  const pendingRows = pendingImport?.roleId === role.id ? pendingImport.rows : null;
  const scripts = useMemo(() => {
    try { return normalizeGameAssistantScripts(cfg.scripts || []); } catch { return cfg.scripts || []; }
  }, [cfg.scripts]);
  const toggle = (key: 'templates' | 'variables' | 'contentInjection' | 'promptInjection' | 'helperScripts', label: string) =>
    <Switch label={label} checked={cfg[key]} onChange={(value) => patch({ [key]: value })} />;
  const renderSwitch = (key: 'html' | 'actions' | 'worldbookWrites', label: string) =>
    <Switch label={label} checked={cfg.rendering?.[key] !== false} onChange={(value) => patch({ rendering: { ...cfg.rendering, [key]: value } })} />;
  const scriptRows = (rows: GameAssistantScript[], parent: number[] = [], parentEnabled = true): ReactNode => rows.map((row, i) => {
    const path = [...parent, i];
    const code = gameAssistantScriptCode(row);
    const issue = gameAssistantScriptIssue(code);
    return <div key={path.join('.')} className="space-y-1 rounded-lg border border-cream-dark/15 p-2 dark:border-white/10">
      <Switch label={row.name || `脚本 ${i + 1}`} checked={row.enabled !== false} onChange={(enabled) => patch({ scripts: updateGameAssistantScript(scripts, path, { enabled }) })} />
      <div className="text-[10px] leading-relaxed text-brown-light/65">{!parentEnabled ? '上级文件夹已关闭 · ' : ''}{issue || (code ? `${code.length} 字符 · 本地隔离运行` : '脚本文件夹')}</div>
      {code && <button type="button" className="text-[10px] text-accent" onClick={() => setEditing({ path, name: row.name || '', code })}>查看 / 编辑代码</button>}
      {row.children && <div className="ml-2 space-y-1">{scriptRows(row.children, path, parentEnabled && row.enabled !== false)}</div>}
    </div>;
  });
  const boundBooks = worldbooks.filter((book) => role.worldbookIds?.includes(book.id));
  const importRows = (rows: GameAssistantScript[], parent = ''): ReactNode => rows.map((row, index) => {
    const name = `${parent}${row.name || `脚本 ${index + 1}`}`;
    const code = gameAssistantScriptCode(row);
    return <li key={`${index}:${name}`} className="space-y-1 break-words">
      <span>{name}{row.children ? ' · 文件夹' : ` · ${code.length} 字符`}</span>
      {code && <p>{gameAssistantScriptIssue(code) || '未检出常见外部依赖；不代表完整兼容。'}</p>}
      {!!row.button && <p>原生脚本按钮配置已保留，尚未映射到Fall界面。</p>}
      {code && <details><summary className="cursor-pointer text-accent">查看待导入代码</summary><pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono">{code}</pre></details>}
      {row.children && <ul className="ml-2 space-y-2">{importRows(row.children, `${name} / `)}</ul>}
    </li>;
  });
  return <div className="space-y-2" data-game-assistant-features>
    <Section title="提示词模板" hint="展开设置 EJS 条件、循环、变量宏和执行范围。">
      {toggle('templates', '执行提示词模板')}
      {([['character', '角色卡定义'], ['messages', '发送前的消息内容'], ['injections', '世界书注入条目']] as const).map(([key, label]) => <Switch key={key} label={label} checked={cfg.templateScopes?.[key] !== false} onChange={(value) => patch({ templateScopes: { ...cfg.templateScopes, [key]: value } })} />)}
      <Switch label="显示回复中的 EJS 模板" checked={cfg.renderTemplates !== false} onChange={(value) => patch({ renderTemplates: value })} />
      <p className="text-[10px] leading-relaxed text-brown-light/65">支持 &lt;% if / for / switch %&gt;、&lt;%= 输出 %&gt;、getvar / setvar、variables。显示模板使用变量副本，反复打开消息不会重复修改存档；存档更新仍使用 MVU 或卡片操作。</p>
      <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-accent/5 p-2 text-[10px]">{'<% if (getvar("好感度", 0) >= 10) { %>\n亲密剧情已开启\n<% } %>'}</pre>
    </Section>
    <Section title="世界书与内容注入" hint={`${boundBooks.length} 本已绑定世界书 · 沿用现有素材和勾选关系。`}>
      {toggle('contentInjection', 'GENERATE 内容注入')}
      {toggle('promptInjection', '@INJECT 消息注入')}
      <Switch label="RENDER 显示前后注入" checked={cfg.renderContentInjection !== false} onChange={(value) => patch({ renderContentInjection: value })} />
      {renderSwitch('worldbookWrites', '允许卡片按钮更新已绑定世界书')}
      <p className="text-[10px] leading-relaxed text-brown-light/65">GENERATE 支持前后、楼层和正则；@INJECT 保留原角色标签进入本轮活动资料；RENDER 只改变显示。预设、世界书、正则的导入和绑定继续在原素材页管理。</p>
      {boundBooks.map((book) => <div key={book.id} className="text-[10px] text-brown-light/65">{book.name} · {book.entries.length} 条</div>)}
    </Section>
    <Section title="变量与 MVU" hint="查看当前角色变量、JSON / YAML 初始值和增量更新。">
      {toggle('variables', '保存变量与 MVU 更新')}
      <button type="button" className="text-[11px] text-accent" onClick={() => setVariableDraft(JSON.stringify(readGameAssistantVariables(role.id, collectGameAssistantInitialVariables(role, worldbooks)), null, 2))}>打开当前变量</button>
      {variableDraft !== null && <><textarea aria-label="当前角色变量 JSON" className="min-h-40 w-full rounded-lg border border-cream-dark/20 bg-transparent p-2 font-mono text-[11px]" value={variableDraft} onChange={(e) => setVariableDraft(e.target.value)} /><button type="button" className="text-[11px] text-accent" onClick={() => {
        try {
          const value = JSON.parse(variableDraft);
          if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('变量必须是 JSON 对象');
          if (!writeGameAssistantVariables(role.id, value)) throw new Error('变量未保存，请检查格式或存储空间');
          setNotice('变量已保存'); setVariableDraft(null);
        } catch (error) { setNotice(error instanceof Error ? error.message : '变量格式无效'); }
      }}>保存变量</button></>}
      <p className="text-[10px] leading-relaxed text-brown-light/65">这里只编辑游戏变量；角色的记忆、人格和聊天历史由原系统连续保存。</p>
    </Section>
    <Section title="酒馆助手脚本" hint="逐个展开、开关、导入和编辑卡内脚本，保留作者的文件夹。">
      {toggle('helperScripts', '生成前运行已开启的角色脚本')}
      {scriptRows(scripts)}
      {!scripts.length && <p className="text-[10px] text-brown-light/65">这张卡还没有脚本，可导入酒馆助手 JSON 或本地 JavaScript。</p>}
      <label className="inline-block cursor-pointer text-[11px] text-accent">导入脚本
        <input aria-label="导入游戏助手脚本" type="file" accept=".json,.js,.txt" className="sr-only" onChange={async (e) => {
          const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
          setPendingImport(null);
          try {
            if (file.size > 1024 * 1024) throw new Error('请导入 1 MB 以内的脚本文件');
            const text = await file.text();
            setPendingImport({ roleId: role.id, rows: prepareGameAssistantScriptImport(text, file.name) }); setNotice('已读取文件，请查看导入预览');
          } catch (error) { setNotice(error instanceof Error ? error.message : '导入失败'); }
        }} />
      </label>
      {pendingRows && <div className="space-y-2 rounded-lg border border-cream-dark/20 p-2 text-[10px] text-brown-light/80" data-game-script-import-preview>
        <p className="text-[11px] text-brown">导入预览 · {pendingRows.length} 项</p>
        <ul className="max-h-72 space-y-2 overflow-auto">{importRows(pendingRows)}</ul>
        <p>导入后保持关闭，可查看代码后逐项开启。只加入当前角色。</p>
        <button type="button" className="mr-4 text-[11px] text-accent" onClick={() => { patch({ scripts: [...scripts, ...pendingRows] }); setNotice(`已导入 ${pendingRows.length} 项，保持关闭`); setPendingImport(null); }}>确认导入（保持关闭）</button>
        <button type="button" className="text-[11px] text-brown-light" onClick={() => { setPendingImport(null); setNotice('已取消导入'); }}>取消导入</button>
      </div>}
      {editing && <div className="space-y-2"><input aria-label="脚本名称" value={editing.name} className="w-full rounded border border-cream-dark/20 bg-transparent p-2 text-[11px]" onChange={(e) => setEditing({ ...editing, name: e.target.value })} /><textarea aria-label="游戏助手脚本代码" value={editing.code} className="min-h-48 w-full rounded border border-cream-dark/20 bg-transparent p-2 font-mono text-[11px]" onChange={(e) => setEditing({ ...editing, code: e.target.value })} /><button type="button" className="mr-4 text-[11px] text-accent" onClick={() => { patch({ scripts: updateGameAssistantScript(scripts, editing.path, { name: editing.name, content: editing.code, script: editing.code, code: editing.code }) }); setEditing(null); setNotice('脚本已保存'); }}>保存脚本</button><button type="button" className="text-[11px] text-brown-light" onClick={() => setEditing(null)}>取消</button></div>}
    </Section>
    <Section title="渲染、美化与卡片操作" hint="HTML / CSS / SVG、折叠内容与交互脚本分开调节。">
      {renderSwitch('html', '渲染游戏卡 HTML / CSS / SVG')}
      <label className="flex items-center justify-between gap-2 text-[11px] text-brown">卡内 JavaScript<select aria-label="游戏卡 JavaScript 模式" className="rounded border border-cream-dark/20 bg-transparent p-1" value={cfg.rendering?.javascript || 'auto'} onChange={(e) => patch({ rendering: { ...cfg.rendering, javascript: e.target.value as 'off' | 'auto' | 'always' } })}><option value="off">关闭</option><option value="auto">检测到交互时运行</option><option value="always">开启</option></select></label>
      {renderSwitch('actions', '允许卡片按钮发送剧情操作')}
      <p className="text-[10px] leading-relaxed text-brown-light/65">群卡按钮留在原群聊。普通聊天、命名文件、公式仍使用原来的高级渲染设置。关闭脚本后保留静态样式和原生折叠内容。</p>
    </Section>
    <Section title="兼容情况" hint="查看已支持的能力和需要适配的依赖。">
      <p className="text-[10px] leading-relaxed text-brown-light/70">已支持：角色卡导入、世界书、正则美化、EJS、MVU、隔离界面、当前消息读取、局部事件和卡片发送操作。</p>
      <p className="text-[10px] leading-relaxed text-brown-light/70">需要适配：完整 SillyTavern 宿主、任意 Slash 命令、跨角色全局变量、远程模块与 CDN 样式库。不会把这些依赖标成完整兼容；带依赖的原脚本会保留并提示。</p>
      <p className="text-[10px] leading-relaxed text-brown-light/70">脚本和显示处理在本机完成，不另开模型请求。卡片增加的提示内容会随正常聊天计入用量。</p>
      <p className="text-[10px] leading-relaxed text-brown-light/70">可读取新版与旧版酒馆助手文件夹，文件夹关闭时内部脚本不运行。扩展安装清单需单独适配，不能当作卡内脚本导入。</p>
    </Section>
    {notice && <p role="status" className="rounded-lg bg-accent/8 p-2 text-[11px] text-brown">{notice}</p>}
  </div>;
}
