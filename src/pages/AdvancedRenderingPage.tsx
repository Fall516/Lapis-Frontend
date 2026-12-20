import { Braces, Code2, ListChecks, RotateCcw, Sigma } from 'lucide-react';
import { SubPageHeader } from '../components/SubPageHeader';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { useAppStore } from '../stores/appStore';

export function AdvancedRenderingPage() {
  const enabled = useAppStore((state) => state.advancedRenderEnabled);
  const javascript = useAppStore((state) => state.advancedRenderJavascript);
  const confirmWrites = useAppStore((state) => state.tavoJsConfirm);
  const formula = useAppStore((state) => state.formulaRenderEnabled);
  const choices = useAppStore((state) => state.choicesRenderEnabled !== false);
  const setAdvanced = useAppStore((state) => state.setAdvancedRendering);
  const reset = () => setAdvanced({ advancedRenderEnabled: true, advancedRenderJavascript: 'auto', tavoJsConfirm: true, formulaRenderEnabled: true });
  const resetAll = () => { reset(); setAdvanced({ choicesRenderEnabled: true }); };

  return (
    <div className="h-full overflow-y-auto p-5 pb-24 space-y-5">
      <SubPageHeader
        title="高级渲染"
        icon={<Braces size={18} className="text-accent/60" />}
        right={<button onClick={resetAll} className="inline-flex items-center gap-1.5 rounded-xl bg-cream-dark/25 dark:bg-white/5 px-3 py-2 text-[11px] text-brown-light/65"><RotateCcw size={12} /> 恢复默认</button>}
      />

      <section className="page-card flex items-center gap-4 p-5">
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-medium text-brown">高级渲染</div>
          <div className="mt-1 text-[11px] leading-relaxed text-brown-light/55">普通私聊、群聊、短多气泡、长回复和游戏助手统一渲染 HTML/CSS、文件与公式</div>
        </div>
        <ToggleSwitch checked={enabled} onCheckedChange={() => setAdvanced({ advancedRenderEnabled: !enabled })} label={enabled ? '关闭高级渲染' : '开启高级渲染'} />
      </section>

      <section className="page-card divide-y divide-brown-light/10 dark:divide-white/[0.06] overflow-hidden">
        <label className="flex items-center gap-3 py-4">
          <Code2 size={18} className="text-lavender/80 shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[14px] text-brown">JavaScript 支持 <span className="ml-1 rounded-md bg-gradient-to-r from-lavender to-autumn px-1.5 py-0.5 text-[8px] tracking-wider text-white">BETA</span></div>
            <div className="mt-1 text-[10.5px] text-brown-light/50">脚本运行在隔离沙箱中，不能读取 App 数据或联网</div>
          </div>
          <select value={javascript} onChange={(event) => setAdvanced({ advancedRenderJavascript: event.target.value as typeof javascript })} disabled={!enabled} className="rounded-xl bg-cream-dark/20 dark:bg-white/5 px-2.5 py-2 text-[11px] text-brown outline-none disabled:opacity-40">
            <option value="off">禁用</option>
            <option value="auto">自动</option>
            <option value="always">始终</option>
          </select>
        </label>

        <div className="flex items-center gap-3 py-4">
          <Braces size={18} className="text-sky/80 shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[14px] text-brown">TavoJS 操作确认</div>
            <div className="mt-1 text-[10.5px] text-brown-light/50">卡片调用 get/set/update/unset；写入变量时可弹窗确认</div>
          </div>
          <select value={confirmWrites ? 'confirm' : 'allow'} onChange={(event) => setAdvanced({ tavoJsConfirm: event.target.value === 'confirm' })} disabled={!enabled || javascript === 'off'} className="rounded-xl bg-cream-dark/20 dark:bg-white/5 px-2.5 py-2 text-[11px] text-brown outline-none disabled:opacity-40">
            <option value="confirm">每次确认</option>
            <option value="allow">自动允许</option>
          </select>
        </div>
      </section>

      <div className="px-1 text-[10.5px] leading-relaxed text-accent/75">实验性脚本只在无同源权限的 iframe 内运行；网络请求、表单提交和读取Fall本机存档均被阻止。</div>

      <details className="page-card px-4 py-3">
        <summary className="cursor-pointer text-[12px] text-brown select-none">角色能发什么、我能发什么</summary>
        <div className="mt-2 space-y-1.5 text-[10.5px] leading-relaxed text-brown-light/55">
          <p>角色回复里的 HTML、SVG 会直接在隔离沙箱预览；HTML/CSS 写的字号、颜色、布局都会显示。代码围栏会变成可复制、可下载的文件卡，写了 filename 时沿用文件名，没写则按 HTML、CSV、JSON、Markdown、代码等类型自动命名。</p>
          <p>你可从聊天「＋」选择任意文件：图片照旧；TXT、Markdown、CSV、JSON、HTML、SVG、XML、YAML 与常见代码会发送正文；DOCX、XLSX、PPTX 会在本机抽取文字后发送。PDF、旧 DOC/XLS/PPT 和其它二进制目前只发送名称与大小，界面会如实说明，不会假装角色已经读过。</p>
          <p>高级内容只在回复完成后渲染；原消息仍完整保存在同一个聊天历史里，因此换短/长气泡、普通/轻量/游戏助手不会另开角色窗口。</p>
        </div>
      </details>

      <section className="page-card flex items-center gap-3 py-4">
        <Sigma size={18} className="text-autumn/80 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="text-[14px] text-brown">公式渲染</div>
          <div className="mt-1 text-[10.5px] text-brown-light/50">支持 LaTeX（$…$ / $$…$$）与 AsciiMath（`…`）</div>
        </div>
        <select value={formula ? 'on' : 'off'} onChange={(event) => setAdvanced({ formulaRenderEnabled: event.target.value === 'on' })} className="rounded-xl bg-cream-dark/20 dark:bg-white/5 px-2.5 py-2 text-[11px] text-brown outline-none">
          <option value="off">禁用</option>
          <option value="on">启用</option>
        </select>
      </section>

      <section className="page-card flex items-center gap-3 py-4" data-setting="choices-render">
        <ListChecks size={18} className="text-accent/70 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="text-[14px] text-brown">选项按钮</div>
          <div className="mt-1 text-[10.5px] leading-relaxed text-brown-light/50">角色回复里的 ```choices 块（每行一个选项，最多 8 个、每个 60 字内）显示成按钮；点按后先确认要发送的文字，再像你自己打字一样发出，照常计入额度。关闭后显示为原文文件卡。</div>
        </div>
        <ToggleSwitch checked={choices} onCheckedChange={() => setAdvanced({ choicesRenderEnabled: !choices })} label={choices ? '关闭选项按钮' : '开启选项按钮'} />
      </section>
    </div>
  );
}
