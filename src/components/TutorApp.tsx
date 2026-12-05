'use client';

import { useEffect, useRef, useState } from 'react';
import { PRACTICE_ARRAY, PRACTICE_TARGET } from '@/lib/problem';
import { PRACTICE_EXERCISES, findPracticeExercise } from '@/lib/practice-pool';
import { PracticePanel } from './PracticePanel';
import { ProblemLibrary } from './ProblemLibrary';
import type { ChatMessage, PublicRunState, UnderstandingLevel } from '@/lib/types';

function formatKindLabel(msg: ChatMessage): string {
  if (msg.role === 'learner') return `Learner · Turn ${msg.turnNumber}`;
  switch (msg.kind) {
    case 'intro':
      return 'Tutor · Practice Problem';
    case 'clarification':
      return 'Tutor · Neutral Clarification';
    case 'hint':
      return 'Tutor · Progressive Hint';
    case 'redirect':
      return 'Tutor · Redirect';
    case 'summary':
      return 'Tutor · Understanding Summary';
    case 'reveal':
      return 'Tutor · Worked Solution';
    default:
      return 'Tutor';
  }
}

function levelClassName(level: UnderstandingLevel): string {
  switch (level) {
    case 'Demonstrated Understanding':
      return 'summary-level level-demonstrated';
    case 'Developing':
      return 'summary-level level-developing';
    case 'Getting Started':
      return 'summary-level level-getting-started';
  }
}

export function TutorApp() {
  const [runState, setRunState] = useState<PublicRunState | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [completed, setCompleted] = useState<string[]>([]);
  const [progressLoaded, setProgressLoaded] = useState(false);
  const [progressAvailable, setProgressAvailable] = useState(true);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem('promptwars-practice-completed-v1') ?? '[]');
      if (Array.isArray(parsed)) setCompleted([...new Set(parsed.filter((id): id is string => typeof id === 'string' && !!findPracticeExercise(id)))]);
    } catch { setProgressAvailable(false); }
    setProgressLoaded(true);
  }, []);

  useEffect(() => {
    if (!progressLoaded || runState?.mode !== 'practice' || runState.status !== 'completed' || !runState.practice) return;
    const id = runState.practice.exerciseId;
    setCompleted(previous => {
      if (previous.includes(id)) return previous;
      const next = [...previous, id];
      try { localStorage.setItem('promptwars-practice-completed-v1', JSON.stringify(next)); }
      catch { setProgressAvailable(false); }
      return next;
    });
  }, [runState, progressLoaded]);

  useEffect(() => {
    let active = true;
    fetch('/api/run', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load session');
        return (await res.json()) as PublicRunState;
      })
      .then((data) => {
        if (active) setRunState(data);
      })
      .catch(() => {
        if (active) setError('Could not initialize tutoring session. Please reload.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [runState?.messages.length, runState?.assessment]);

  async function submitTurn(actionType: 'submit' | 'show_solution') {
    if (!runState || loading || runState.status !== 'active') return;
    setLoading(true);
    setError(null);

    const requestId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;

    try {
      const res = await fetch('/api/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType,
          learnerInput: actionType === 'submit' ? input : '',
          requestId,
          expectedTurn: runState.turnCount,
          expectedRunId: runState.runId,
        }),
      });

      const data = (await res.json()) as PublicRunState & {
        error?: string;
        state?: PublicRunState;
      };

      if (!res.ok) {
        if (data.state) setRunState(data.state);
        setError(data.error ?? 'Could not process turn.');
        return;
      }

      setRunState(data);
      if (actionType === 'submit') setInput('');
    } catch {
      setError('Network error while contacting tutor. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleStartNewRun(exerciseId?: string) {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exerciseId: exerciseId ?? runState?.practice?.exerciseId ?? 'challenge' }),
      });
      if (!res.ok) {
        const details = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(details.error ?? `Reset failed (HTTP ${res.status}).`);
      }
      const fresh = (await res.json()) as PublicRunState;
      setRunState(fresh);
      setLibraryOpen(false);
      setInput('');
      inputRef.current?.focus();
    } catch (err) {
      setError(err instanceof TypeError
        ? 'Cannot reach the local server. Start it and retry.'
        : err instanceof Error ? err.message : 'Could not start a new run. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function submitPractice(answer?: {low:number; high:number; mid:number; value:number; choice:string}) {
    if (!runState?.practice || loading || runState.status !== 'active') return;
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/practice', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
        action: answer ? 'submit' : 'show_solution', answer, expectedRunId:runState.runId, expectedTurn:runState.turnCount, stepIndex:runState.practice.stepIndex,
      }) });
      const data = await res.json() as PublicRunState & {error?:string; state?:PublicRunState};
      if (!res.ok) { if (data.state) setRunState(data.state); setError(data.error ?? 'Could not check this step.'); return; }
      setRunState(data);
    } catch { setError('Cannot reach the local server. Please try again.'); }
    finally { setLoading(false); }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitTurn('submit');
    }
  }

  const isActive = runState?.status === 'active';
  const exercise = runState?.practice ? findPracticeExercise(runState.practice.exerciseId) : undefined;
  const nextExercise = exercise ? PRACTICE_EXERCISES[PRACTICE_EXERCISES.findIndex(item => item.id === exercise.id) + 1] : undefined;

  return (
    <main className="container">
      <header className="header">
        <div className="title-group">
          <h1>PromptWars: AI Learning Companion</h1>
          <p className="subtitle">Teach, Don’t Tell — Binary Search Exercise</p>
        </div>
        <div className="status-bar" aria-label="Run progress">
          {exercise ? <span className="pill">Practice mode</span> : <>
          <span className="pill" data-testid="turn-counter">
            Turn {runState ? runState.turnCount : 0} / {runState ? runState.maxTurns : 3}
          </span>
          <span className="pill" data-testid="hint-counter">
            Hints {runState ? runState.hintCount : 0} / {runState ? runState.maxHints : 2}
          </span></>}
          {runState?.clarificationUsed && (
            <span className="pill">Clarification used</span>
          )}
          {runState?.fallbackUsed && (
            <span className="pill pill-warning" data-testid="fallback-badge">
              Rule-based fallback (AI provider unavailable)
            </span>
          )}
        </div>
      </header>

      {!libraryOpen && <section className="card problem-card" aria-labelledby="problem-heading">
        <div className="problem-header">
          <h2 id="problem-heading">Sorted Array (0-indexed)</h2>
          <span className="target-badge">Target: {exercise?.target ?? PRACTICE_TARGET}</span>
        </div>
        <div className="array-grid" role="list" aria-label="Sorted array elements">
          {(exercise?.array ?? PRACTICE_ARRAY).map((val, idx) => (
            <div key={idx} className="array-cell" role="listitem">
              <span className="array-val">{val}</span>
              <span className="array-idx">idx {idx}</span>
            </div>
          ))}
        </div>
      </section>}

      <div className="tutor-content">
      <nav className="activity-nav" aria-label="Learning activities">
        <button type="button" className={!libraryOpen && !exercise ? 'nav-active' : ''} disabled={loading || !runState} onClick={() => void handleStartNewRun('challenge')}>Original challenge</button>
        <button type="button" className={libraryOpen || exercise ? 'nav-active' : ''} disabled={loading} onClick={() => setLibraryOpen(true)}>Practice library</button>
        {libraryOpen && <button type="button" disabled={loading} onClick={() => setLibraryOpen(false)}>Return to current run</button>}
      </nav>
      {libraryOpen ? <ProblemLibrary completed={completed} loading={loading} progressAvailable={progressAvailable} onStart={id => void handleStartNewRun(id)} /> : <>
      {exercise && runState ? <PracticePanel state={runState} loading={loading} submit={answer => void submitPractice(answer)} reveal={() => void submitPractice()} /> : <section
        className="card"
        aria-label="Tutoring conversation"
        aria-live="polite"
      >
        <div className="chat-list">
          {!runState ? (
            <p className="subtitle">Loading session…</p>
          ) : (
            runState.messages.map((msg) => (
              <article
                key={msg.id}
                className={`msg ${msg.role === 'tutor' ? 'msg-tutor' : 'msg-learner'}`}
              >
                <div className="msg-meta">
                  <span>{formatKindLabel(msg)}</span>
                  {msg.fallbackUsed && (
                    <span className="pill pill-warning">Fallback</span>
                  )}
                </div>
                <p className="msg-text">{msg.text}</p>
              </article>
            ))
          )}
          <div ref={chatEndRef} />
        </div>
      </section>}

      {runState?.assessment && (
        <section
          className="card summary-card"
          aria-labelledby="summary-heading"
          data-testid="understanding-summary"
        >
          <h2 id="summary-heading" style={{ marginTop: 0, fontSize: '1.05rem' }}>
            Understanding Summary
          </h2>
          <span className={levelClassName(runState.assessment.level)}>
            {runState.assessment.level}
          </span>
          <p style={{ margin: '0.25rem 0 0.5rem' }}>
            <strong>Evidence:</strong> {runState.assessment.evidence}
          </p>
          <p style={{ margin: 0 }}>
            <strong>Recommended Next Step:</strong> {runState.assessment.nextStep}
          </p>

          {runState.workedSolution && (
            <div className="solution-table-wrap" data-testid="worked-solution">
              <h3 style={{ fontSize: '0.95rem', marginBottom: '0.4rem' }}>
                Worked Solution (Target {runState.workedSolution.target} → {' '}
                {runState.workedSolution.foundIndex < 0 ? 'Not found' : `Index ${runState.workedSolution.foundIndex}`},{' '}
                {runState.workedSolution.inspections} Inspections)
              </h3>
              <table className="solution-table">
                <thead>
                  <tr>
                    <th>Iter</th>
                    <th>Low</th>
                    <th>High</th>
                    <th>Mid</th>
                    <th>Array[Mid]</th>
                    <th>Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {runState.workedSolution.steps.map((s) => (
                    <tr key={s.iteration}>
                      <td>{s.iteration}</td>
                      <td>{s.low}</td>
                      <td>{s.high}</td>
                      <td>{s.mid}</td>
                      <td>{s.arrayMid}</td>
                      <td>{s.decision}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p style={{ marginTop: '0.5rem', fontSize: '0.9rem' }}>
                {runState.workedSolution.summary}
              </p>
            </div>
          )}
        </section>
      )}

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      {exercise && runState?.status !== 'active' && <section className="card practice-next">
        {nextExercise ? <button type="button" className="btn btn-primary" disabled={loading} onClick={() => void handleStartNewRun(nextExercise.id)}>Next exercise: {nextExercise.title}</button> : <p>You finished the practice pool. Try an exercise again or return to the original challenge.</p>}
        <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => void handleStartNewRun()}>Try this exercise again</button>
      </section>}
      {exercise && isActive && <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => void handleStartNewRun()}>Restart this exercise</button>}
      {!exercise && <section className="card" aria-label="Answer submission">
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void submitTurn('submit');
          }}
        >
          <label htmlFor="learner-answer">Your Binary Search explanation</label>
          <textarea
            ref={inputRef}
            id="learner-answer"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!isActive || loading}
            placeholder={
              isActive
                ? 'Explain initial low/high, each mid index and value, boundary updates, final index, and number of inspections…'
                : 'Run ended. Click Start New Run to begin a fresh attempt.'
            }
          />
          <div className="actions">
            <div className="btn-group">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!isActive || loading}
              >
                {loading ? 'Submitting…' : 'Submit Answer'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!isActive || loading}
                onClick={() => void submitTurn('show_solution')}
              >
                Show Solution
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loading}
                onClick={() => void handleStartNewRun()}
              >
                Start New Run
              </button>
            </div>
            <span className="helper-hint">
              Press Enter to submit · Shift+Enter for new line
            </span>
          </div>
        </form>
      </section>}
      </>}
      </div>
    </main>
  );
}
