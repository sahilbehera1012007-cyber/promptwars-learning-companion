import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as startRun } from '@/app/api/run/route';
import { POST as practicePost } from '@/app/api/practice/route';
import { signSessionId } from '@/lib/session';
import { getStateStore, LocalMemoryStateStore, RUN_TTL_SECONDS } from '@/lib/state-store';
import { createInitialRunState, toPublicRunState } from '@/lib/tutor-engine';
import { PRACTICE_EXERCISES } from '@/lib/practice-pool';
import { createPracticeRunState, practiceSolution, practiceTrace, revealPracticeSolution, submitPracticeStep, type PracticeAnswer } from '@/lib/practice-engine';

const traces = [
  { id:'middle-match', target:9, steps:[[0,4,2,9,'found']] },
  { id:'search-right', target:21, steps:[[0,6,3,13,'right'],[4,6,5,21,'found']] },
  { id:'search-left', target:2, steps:[[0,8,4,17,'left'],[0,3,1,5,'left'],[0,0,0,2,'found']] },
] as const;

describe('Practice question pool', () => {
  it.each(traces)('validates each step and solution independently for $id', ({id,target,steps}) => {
    const computed=practiceTrace(id);
    expect(computed.map(s=>[s.low,s.high,s.mid,s.arrayMid,s.choice])).toEqual(steps);
    expect(practiceSolution(id)).toMatchObject({target,foundIndex:steps[steps.length-1][2],inspections:steps.length});
    let state=createPracticeRunState(id);
    expect(state.turnCount).toBe(0);
    expect(toPublicRunState(state).workedSolution).toBeNull();
    for (const s of computed) {
      for (const key of ['low','high','mid','value','choice'] as const) {
        const answer: PracticeAnswer={low:s.low,high:s.high,mid:s.mid ?? 0,value:s.arrayMid ?? 0,choice:s.choice};
        const bad={...answer,[key]:key==='choice' ? (s.choice==='left'?'right':'left') : answer[key]+1} as PracticeAnswer;
        const trial=submitPracticeStep(state,bad);
        expect(trial.status).toBe('active');
        expect(trial.practice?.stepIndex).toBe(state.practice?.stepIndex);
        expect(trial.practice?.feedback).toContain('Hint 1');
        expect(toPublicRunState(trial).workedSolution).toBeNull();
      }
      state=submitPracticeStep(state,{low:s.low,high:s.high,mid:s.mid ?? 0,value:s.arrayMid ?? 0,choice:s.choice});
    }
    expect(state.status).toBe('completed');
    expect(state.assessment?.level).toBe('Demonstrated Understanding');
    expect(toPublicRunState(state).workedSolution?.target).toBe(target);
  });

  it.each(PRACTICE_EXERCISES)('checks reference trace and final result for $id', exercise => {
    const trace=practiceTrace(exercise.id); const solution=practiceSolution(exercise.id);
    const expectedIndex=exercise.array.indexOf(exercise.target);
    expect(solution.foundIndex).toBe(expectedIndex);
    expect(solution.inspections).toBe(trace.filter(t=>t.mid !== null).length);
    expect(exercise.array.every((v,i,a)=>i===0 || a[i-1]<v)).toBe(true);
    let low=0, high=exercise.array.length-1;
    let state=createPracticeRunState(exercise.id);
    for (const step of trace) {
      expect([step.low,step.high]).toEqual([low,high]);
      if (low>high) { expect(step.choice).toBe('absent'); expect(step.mid).toBeNull(); }
      else {
        expect(step.mid).toBe(Math.floor((low+high)/2));
        expect(step.arrayMid).toBe(exercise.array[step.mid!]);
        if (step.arrayMid! < exercise.target) { expect(step.choice).toBe('right'); low=step.mid!+1; }
        else if (step.arrayMid! > exercise.target) { expect(step.choice).toBe('left'); high=step.mid!-1; }
        else expect(step.choice).toBe('found');
      }
      state=submitPracticeStep(state,{low:step.low,high:step.high,mid:step.mid ?? 0,value:step.arrayMid ?? 0,choice:step.choice});
    }
    expect(state.status).toBe('completed');
    expect(toPublicRunState(state).workedSolution?.foundIndex).toBe(expectedIndex);
  });

  it('progresses hints, ends after three mistakes, and can reveal voluntarily', () => {
    let s=createPracticeRunState('search-right');
    const wrong:PracticeAnswer={low:0,high:6,mid:0,value:2,choice:'right'};
    s=submitPracticeStep(s,wrong); expect(s.practice?.feedback).toContain('Hint 1');
    s=submitPracticeStep(s,wrong); expect(s.practice?.feedback).toContain('Hint 2');
    s=submitPracticeStep(s,wrong); expect(s.status).toBe('revealed');
    expect(s.assessment?.level).toBe('Getting Started');
    expect(s.workedSolution?.foundIndex).toBe(5);
    const explicit=revealPracticeSolution(createPracticeRunState('search-left'));
    expect(explicit.status).toBe('revealed'); expect(explicit.workedSolution?.target).toBe(2);
    expect(() => submitPracticeStep(explicit,wrong)).toThrow();
  });

  it('awards Developing after a corrected mistake without retaining answer values', () => {
    let s=createPracticeRunState('middle-match');
    s=submitPracticeStep(s,{low:100,high:4,mid:2,value:9,choice:'found'});
    expect(JSON.stringify(s)).not.toContain('"low":100');
    expect(s.practice).not.toHaveProperty('answer');
    s=submitPracticeStep(s,{low:0,high:4,mid:2,value:9,choice:'found'});
    expect(s.status).toBe('completed'); expect(s.assessment?.level).toBe('Developing');
  });

  it('retains fixed expiry and rejects a stale run commit after exercise switch', async () => {
    let now=1700000000000; const store=new LocalMemoryStateStore(()=>now);
    const old=createPracticeRunState('search-right','run_practice-old',now); await store.create(old);
    const changed=submitPracticeStep(old,{low:0,high:6,mid:3,value:13,choice:'right'});
    now+=20*60000;
    expect((await store.commitTurn(old.runId,0,changed)).ok).toBe(true);
    expect((await store.get(old.runId))?.expiresAt).toBe(old.createdAt+RUN_TTL_SECONDS*1000);
    await store.delete(old.runId);
    const fresh=createPracticeRunState('search-left','run_practice-new',now); await store.create(fresh);
    expect((await store.commitTurn(old.runId,1,changed)).ok).toBe(false);
    expect((await store.get(fresh.runId))?.practice).toMatchObject({exerciseId:'search-left',stepIndex:0,totalMistakes:0});
    now+=31*60000; expect(await store.get(fresh.runId)).toBeNull();
  });

  it('defaults to the original challenge', () => {
    const s=createInitialRunState();
    expect(toPublicRunState(s).mode).toBe('challenge'); expect(s.maxTurns).toBe(3);
    expect(s.messages[0].text).toContain('target 31');
  });

  it('validates before switching, invalidates the old run, and starts fresh', async () => {
    const store=getStateStore(); const old=createPracticeRunState('search-right'); await store.create(old);
    const headers={'Content-Type':'application/json',Cookie:`pw_sid=${signSessionId(old.runId)}`};
    const invalid=await startRun(new NextRequest('http://localhost/api/run',{method:'POST',headers,body:JSON.stringify({exerciseId:'unknown'})}));
    expect(invalid.status).toBe(400); expect(await store.get(old.runId)).not.toBeNull();
    const response=await startRun(new NextRequest('http://localhost/api/run',{method:'POST',headers,body:JSON.stringify({exerciseId:'search-left'})}));
    expect(response.status).toBe(200); const fresh=await response.json();
    expect(fresh).toMatchObject({mode:'practice',turnCount:0,status:'active',practice:{exerciseId:'search-left',stepIndex:0,totalMistakes:0}});
    expect(fresh.runId).not.toBe(old.runId); expect(await store.get(old.runId)).toBeNull();
  });

  it('rejects stale exercise and step submissions', async () => {
    const store=getStateStore(); const state=createPracticeRunState('middle-match'); await store.create(state);
    const req=(expectedTurn:number, expectedRunId=state.runId)=>new NextRequest('http://localhost/api/practice',{method:'POST',headers:{'Content-Type':'application/json',Cookie:`pw_sid=${signSessionId(state.runId)}`},body:JSON.stringify({action:'submit',expectedRunId,expectedTurn,stepIndex:0,answer:{low:0,high:4,mid:2,value:9,choice:'found'}})});
    expect((await practicePost(req(1))).status).toBe(409);
    expect((await practicePost(req(0,'run_different'))).status).toBe(409);
    const correct=await practicePost(req(0)); expect(correct.status).toBe(200);
    expect((await correct.json()).status).toBe('completed');
    expect((await practicePost(req(0))).status).toBe(409);
  });

  it('rejects invalid, foreign and stale step submissions without leaking a solution', async () => {
    const req=(body:unknown, runId='run_wrong')=>new NextRequest('http://localhost/api/practice',{method:'POST',headers:{'Content-Type':'application/json',Cookie:`pw_sid=${signSessionId(runId)}`},body:JSON.stringify(body)});
    expect((await practicePost(req({action:'submit'}))).status).toBe(400);
    const bad=await practicePost(req({action:'show_solution',expectedRunId:'run_other',expectedTurn:0,stepIndex:0}));
    expect(bad.status).toBe(409); expect(JSON.stringify(await bad.json())).not.toContain('workedSolution');
  });
});
