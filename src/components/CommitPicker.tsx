import type { SuiteArtifact } from '../eval/types.ts';

/** Commit switcher shared by every view: one button per commit, gate status marked. */
export default function CommitPicker({ artifact, value, onChange }: { artifact: SuiteArtifact; value: number; onChange: (i: number) => void }) {
  return (
    <div role="group" aria-label="Commit" className="inline-flex items-center gap-2">
      <span className="text-xs text-slate-500">Commit</span>
      <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
        {artifact.commits.map((c, i) => (
          <button
            key={c.sha}
            type="button"
            aria-pressed={i === value}
            title={`${c.message} — gate ${c.gate.passed ? 'passed' : 'failed'}`}
            onClick={() => onChange(i)}
            className={`flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] transition-colors ${i === value ? 'bg-white font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
          >
            <span aria-hidden className={c.gate.passed ? 'text-emerald-600' : 'text-rose-600'}>
              {c.gate.passed ? '✓' : '✗'}
            </span>
            {c.sha}
          </button>
        ))}
      </div>
    </div>
  );
}
