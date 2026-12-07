export function Code({ title, children }: { title: string; children: string }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-neutral-900/80">
      <div className="border-b border-white/10 px-4 py-2 font-mono text-xs text-neutral-400">
        {title}
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-neutral-200">
        <code>{children}</code>
      </pre>
    </div>
  );
}
