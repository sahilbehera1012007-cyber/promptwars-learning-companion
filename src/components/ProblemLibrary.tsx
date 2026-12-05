'use client';

import { useMemo, useState } from 'react';
import { PRACTICE_EXERCISES, type PracticeExercise } from '@/lib/practice-pool';

export function ProblemLibrary({completed, loading, onStart, progressAvailable}: {completed: string[]; loading: boolean; onStart: (id:string)=>void; progressAvailable: boolean}) {
  const [search,setSearch]=useState('');
  const [topic,setTopic]=useState('All topics');
  const [difficulty,setDifficulty]=useState('All levels');
  const [selected,setSelected]=useState<PracticeExercise | null>(null);
  const topics = [...new Set(PRACTICE_EXERCISES.map(item=>item.topic))];
  const filtered = useMemo(()=>PRACTICE_EXERCISES.filter(item =>
    (topic==='All topics' || item.topic===topic) && (difficulty==='All levels' || item.difficulty===difficulty) &&
    `${item.title} ${item.description} ${item.topic}`.toLowerCase().includes(search.trim().toLowerCase())), [search,topic,difficulty]);
  return <section className="library" aria-label="Practice problem library">
    <div className="library-heading"><div><span className="library-kicker">PRACTICE LIBRARY</span><h2>Build your search skills</h2><p>Explore original problems and work through each comparison.</p></div>
      <div className="library-progress"><strong>{completed.length} / {PRACTICE_EXERCISES.length}</strong><span>completed on this device</span></div>
    </div>
    {!progressAvailable && <p role="status" className="error-banner">This browser could not save progress on your device.</p>}
    <div className="library-filters">
      <label>Search problems<input type="search" placeholder="Search by name or concept" value={search} onChange={e=>{setSearch(e.target.value);setSelected(null);}} /></label>
      <label>Topic<select value={topic} onChange={e=>{setTopic(e.target.value);setSelected(null);}}><option>All topics</option>{topics.map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Difficulty<select value={difficulty} onChange={e=>{setDifficulty(e.target.value);setSelected(null);}}><option>All levels</option><option>Easy</option><option>Medium</option><option>Hard</option></select></label>
    </div>
    <div className="library-layout"><div className="library-list" aria-label="Problems">
      <p className="library-count">{filtered.length} {filtered.length===1?'problem':'problems'}</p>
      {filtered.length===0 && <p>No problems match these filters.</p>}
      {filtered.map(item=><button key={item.id} className={`problem-row ${selected?.id===item.id?'selected':''}`} type="button" onClick={()=>setSelected(item)} aria-pressed={selected?.id===item.id}>
        <span className="problem-index">{String(PRACTICE_EXERCISES.indexOf(item)+1).padStart(2,'0')}</span>
        <span className="problem-name"><strong>{item.title}</strong><small>{item.topic}</small></span>
        <span className={`difficulty difficulty-${item.difficulty.toLowerCase()}`}>{item.difficulty}</span>
        <span className="completion-mark" aria-label={completed.includes(item.id)?'Completed':'Not completed'}>{completed.includes(item.id)?'✓':'○'}</span>
      </button>)}
    </div><div className="problem-detail card" aria-live="polite">
      {selected ? <><span className={`difficulty difficulty-${selected.difficulty.toLowerCase()}`}>{selected.difficulty}</span><h3>{selected.title}</h3><p>{selected.description}</p>
        <p>Use binary search on the sorted array below to find the target or determine that it is absent. Show each comparison, update the search range and count the inspected middle elements.</p>
        <div className="problem-example"><strong>Your problem</strong><p>Array: [{selected.array.join(', ')}]<br/>Target: {selected.target}</p></div>
        <div className="problem-example"><strong>Separate example</strong><p>Array: [{selected.example.array.join(', ')}]<br/>Target: {selected.example.target}<br/>Result: {selected.example.result}</p><small>{selected.example.explanation}</small></div>
        <p className="helper-hint">No login or code execution required. Completion is stored only in this browser.</p>
        <button type="button" className="btn btn-primary" disabled={loading} onClick={()=>onStart(selected.id)}>Start guided exercise</button>
      </> : <><h3>Choose a problem</h3><p>Select a problem to see its details and a separate example before you start.</p></>}
    </div></div>
  </section>;
}
