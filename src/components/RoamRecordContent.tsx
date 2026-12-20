import { ChevronDown } from 'lucide-react';

export function RoamRecordContent({ content, kind }: { content: string; kind: string }) {
  const characters = Array.from(content.replace(/\s+/g, ' ').trim());
  const preview = characters.slice(0, 80).join('') + (characters.length > 80 ? '...' : '');
  return (
    <details className="group min-w-0">
      <summary className="min-h-9 list-none cursor-pointer [&::-webkit-details-marker]:hidden" title={`展开或收起${kind}`}>
        <span className="flex min-h-9 items-center gap-1 whitespace-nowrap text-[11px] text-brown-light/70">
          <span className="group-open:hidden">展开全文</span>
          <span className="hidden group-open:inline">收起全文</span>
          <ChevronDown size={12} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
        </span>
        <span className="block font-serif text-[13.5px] text-brown/80 leading-[1.8] break-words group-open:hidden">
          <span style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', maxHeight: '3.6em' }}>{preview}</span>
        </span>
      </summary>
      <p className="mt-1 font-serif text-[13.5px] text-brown/80 leading-[1.8] whitespace-pre-wrap break-words">{content}</p>
    </details>
  );
}
