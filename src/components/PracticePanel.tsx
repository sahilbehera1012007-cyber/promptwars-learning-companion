'use client';

import { useEffect, useState } from 'react';
import type { PublicRunState } from '@/lib/types';

interface Props {
  state: PublicRunState;
  loading: boolean;
  submit: (answer: {low:number; high:number; mid:number; value:number; choice:string}) => void;
  reveal: () => void;
}

export function PracticePanel({ state, loading, submit, reveal }: Props) {
  const progress = state.practice!;
  const [fields, setFields] = useState({ low:'', high:'', mid:'', value:'', choice:'' });
  useEffect(() => setFields({low:'', high:'', mid:'', value:'', choice:''}), [progress.stepIndex, state.runId]);
  const active = state.status === 'active';
  return <section className="card practice-panel" aria-label="Practice step">
    <div className="practice-title"><h2>Practice · Step {active ? progress.stepIndex + 1 : progress.stepIndex || 1}</h2><span className="pill">Mistakes on this step: {progress.mistakesOnStep} / 3</span></div>
    <p className="helper-hint">Guided practice uses automatic step checks, not AI grading.</p>
    <p role="status" className="practice-feedback">{progress.feedback}</p>
    {active && <form onSubmit={e => { e.preventDefault(); submit({low:Number(fields.low), high:Number(fields.high), mid:Number(fields.mid), value:Number(fields.value), choice:fields.choice}); }}>
      <p className="practice-instruction">Enter the current bounds and middle, then choose the next action. If low &gt; high, choose not found; no middle is needed.</p>
      <div className="practice-fields">
        {(['low','high','mid','value'] as const).map(key => <label key={key}>
          {key === 'value' ? 'Value at mid' : key === 'mid' ? 'Mid index' : key === 'low' ? 'Low index' : 'High index'}
          <input type="number" min="-1" max="1000" required={!(fields.choice === 'absent' && (key === 'mid' || key === 'value'))} inputMode="numeric" value={fields[key]} onChange={e => setFields({...fields,[key]:e.target.value})} disabled={loading || (fields.choice === 'absent' && (key === 'mid' || key === 'value'))} />
        </label>)}
      </div>
      <label className="practice-choice">What happens next?
        <select value={fields.choice} required disabled={loading} onChange={e => setFields({...fields,choice:e.target.value})}>
          <option value="">Choose an action</option>
          <option value="left">Target is smaller: search left</option>
          <option value="right">Target is larger: search right</option>
          <option value="found">The middle value is the target</option>
          <option value="absent">Low exceeds high: target not found</option>
        </select>
      </label>
      <div className="btn-group">
        <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? 'Checking…' : 'Check this step'}</button>
        <button type="button" className="btn btn-secondary" disabled={loading} onClick={reveal}>Show solution</button>
      </div>
      <p className="helper-hint">Each step allows three tries; hints appear after the first two.</p>
    </form>}
  </section>;
}
