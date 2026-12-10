// @vitest-environment jsdom
import { StrictMode, useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCoursePanel } from '../chat/coursePanel';
import { previewPlan } from '../chat/coursePreview';
import { CoursePanelProvider, type PlanRemovalRequest, type PlanRequest } from './CourseDetailsPanel';
import { PlanAddedNote } from './PlanAddedNote';

const [cs216, econ103, math211] = previewPlan.filter((entry) => entry.course.term === 'Fall 2026').map((entry) => entry.course);

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
});
afterEach(cleanup);

/** Shows what is in the plan, and lets a test remove a course the way a student would. */
function Probe({ requests }: { requests: PlanRequest[] }) {
  const { plan, removeFromPlan } = useCoursePanel();
  return (
    <div>
      <p data-testid="plan">{plan.map((entry) => `${entry.course.code}:${entry.slot}`).join(',')}</p>
      {requests.map((request) => <PlanAddedNote key={request.key} requestKey={request.key} courses={request.courses} />)}
      {plan.map((entry) => <button key={entry.course.id} onClick={() => removeFromPlan(entry.course.id)}>remove {entry.course.code}</button>)}
    </div>
  );
}

function Harness({ initial, strict = false }: { initial: PlanRequest[]; strict?: boolean }) {
  const [requests, setRequests] = useState(initial);
  const tree = (
    <CoursePanelProvider onAttach={() => {}} onFocusComposer={() => {}} closeKey={0} planRequests={requests}>
      {() => (
        <>
          <Probe requests={requests} />
          <button onClick={() => setRequests((current) => [...current, { key: `r${current.length}`, courses: [math211] }])}>ask again</button>
        </>
      )}
    </CoursePanelProvider>
  );
  return strict ? <StrictMode>{tree}</StrictMode> : tree;
}

const planText = () => screen.getByTestId('plan').textContent;

describe('courses the student asked the advisor to add', () => {
  it.each([['normally', false], ['under StrictMode', true]])('go into the plan once, %s', (_name, strict) => {
    render(<Harness strict={strict} initial={[{ key: 'r0', courses: [cs216, econ103] }]} />);
    expect(planText()).toBe('CS 216:week,ECON 103:week');
  });

  it('tells the student what went in', () => {
    render(<Harness initial={[{ key: 'r0', courses: [cs216, econ103] }]} />);
    expect(screen.getByText('CS 216 and ECON 103 added to your plan.')).toBeTruthy();
  });

  it('adds a later request on top of the plan', () => {
    render(<Harness initial={[{ key: 'r0', courses: [cs216] }]} />);
    act(() => screen.getByText('ask again').click());
    expect(planText()).toBe('CS 216:week,MATH 211:week');
  });

  it('does not bring back a course the student removed', () => {
    render(<Harness initial={[{ key: 'r0', courses: [cs216, econ103] }]} />);
    act(() => screen.getByText('remove CS 216').click());
    expect(planText()).toBe('ECON 103:week');
    // Another request arrives; the first is not applied a second time.
    act(() => screen.getByText('ask again').click());
    expect(planText()).toBe('ECON 103:week,MATH 211:week');
  });
});

describe('the note under a reply that added courses', () => {
  const cs216Spring = { ...cs216, term: 'Spring 2027' };

  it('lists what really went in', () => {
    render(<Harness initial={[{ key: 'r0', courses: [cs216, econ103] }]} />);
    expect(screen.getByText('CS 216, ECON 103')).toBeTruthy();
  });

  it('does not claim a course went in when it was already planned for another semester', () => {
    render(<Harness initial={[{ key: 'r0', courses: [cs216, econ103] }, { key: 'r1', courses: [cs216Spring, math211] }]} />);
    expect(planText()).toBe('CS 216:week,ECON 103:week,MATH 211:week');
    expect(screen.getAllByText('CS 216 is already in your plan for Fall 2026, so it was not added for Spring 2027.').length).toBeGreaterThan(0);
    // The second request's note lists only MATH 211 as added.
    expect(screen.getByText('MATH 211')).toBeTruthy();
  });
});

function StoredProbe() {
  const { plan, chooseSection, moveInPlan, removeFromPlan, retentionStatus, retrySave } = useCoursePanel();
  return <>
    <p data-testid="stored-plan">{JSON.stringify(plan)}</p>
    <p data-testid="plan-retention">{retentionStatus}</p>
    <button onClick={retrySave}>retry plan save</button>
    <button onClick={() => chooseSection(cs216.id, 'chosen-section')}>choose section</button>
    <button onClick={() => moveInPlan(cs216.id, 'alternative')}>make alternative</button>
    <button onClick={() => removeFromPlan(econ103.id)}>remove course</button>
  </>;
}

it('restores selected sections, alternative choices and removals without replaying plan events', async () => {
  const { setToken, clearSession } = await import('../session/tokenStorage');
  setToken('plan-reload');
  const tree = <CoursePanelProvider persistSession onAttach={() => {}} onFocusComposer={() => {}} closeKey={0}
    planRequests={[{ key: 'old-reply:0', courses: [cs216, econ103] }]}>{() => <StoredProbe />}</CoursePanelProvider>;
  const first = render(tree);
  act(() => screen.getByText('choose section').click());
  act(() => screen.getByText('make alternative').click());
  act(() => screen.getByText('remove course').click());
  const expected = screen.getByTestId('stored-plan').textContent;
  first.unmount();
  const second = render(tree);
  expect(screen.getByTestId('stored-plan').textContent).toBe(expected);
  expect(expected).toContain('chosen-section');
  expect(expected).toContain('alternative');
  expect(expected).not.toContain(econ103.id);
  second.unmount();
  clearSession();
});

it('retains live plan edits after a quota failure and saves them on local retry', async () => {
  const { setToken, clearSession } = await import('../session/tokenStorage');
  const { loadPlan } = await import('../session/tabState');
  setToken('plan-save-retry');
  const tree = <CoursePanelProvider persistSession onAttach={() => {}} onFocusComposer={() => {}} closeKey={0}
    planRequests={[{ key: 'earlier-plan-event', courses: [cs216, econ103] }]}>{() => <StoredProbe />}</CoursePanelProvider>;
  const first = render(tree);
  const before = loadPlan('plan-save-retry');
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
  act(() => screen.getByText('remove course').click());
  expect(screen.getByTestId('plan-retention').textContent).toBe('failed');
  expect(screen.getByTestId('stored-plan').textContent).not.toContain(econ103.id);
  expect(loadPlan('plan-save-retry')).toEqual(before);
  write.mockRestore();
  act(() => screen.getByText('retry plan save').click());
  expect(screen.getByTestId('plan-retention').textContent).toBe('saved');
  expect(loadPlan('plan-save-retry')?.entries.some((e) => e.course.id === econ103.id)).toBe(false);
  first.unmount();
  const second = render(tree);
  expect(screen.getByTestId('stored-plan').textContent).not.toContain(econ103.id);
  second.unmount();
  clearSession();
});

it('can save a live plan once an initially pending anonymous session becomes available', async () => {
  const { setToken, clearSession } = await import('../session/tokenStorage');
  const { loadPlan } = await import('../session/tabState');
  clearSession();
  const view = render(<CoursePanelProvider persistSession onAttach={() => {}} onFocusComposer={() => {}} closeKey={0}
    planRequests={[{ key: 'early-plan-event', courses: [cs216] }]}>{() => <StoredProbe />}</CoursePanelProvider>);
  expect(screen.getByTestId('plan-retention').textContent).toBe('failed');
  act(() => setToken('session-now-ready'));
  act(() => screen.getByText('retry plan save').click());
  expect(screen.getByTestId('plan-retention').textContent).toBe('saved');
  expect(loadPlan('session-now-ready')?.entries[0].course.id).toBe(cs216.id);
  view.unmount();
  clearSession();
});
/** Same one-key-per-reply contract as Harness above, for removal requests (FR-49). */
function RemovalHarness({ added, removed }: { added: PlanRequest[]; removed: PlanRemovalRequest[] }) {
  return (
    <CoursePanelProvider onAttach={() => {}} onFocusComposer={() => {}} closeKey={0} planRequests={added} planRemovalRequests={removed}>
      {() => <Probe requests={added} />}
    </CoursePanelProvider>
  );
}

describe('courses the student asked the advisor to remove (FR-49)', () => {
  it('takes a course off the plan', () => {
    render(<RemovalHarness
      added={[{ key: 'r0', courses: [cs216, econ103] }]}
      removed={[{ key: 'x0', courses: [{ id: cs216.id, code: cs216.code }] }]}
    />);
    expect(planText()).toBe('ECON 103:week');
  });

  it('a removal request is applied once, even if the array reference changes on an unrelated re-render', () => {
    const removal = { key: 'x0', courses: [{ id: cs216.id, code: cs216.code }] };
    const { rerender } = render(<RemovalHarness added={[{ key: 'r0', courses: [cs216, econ103] }]} removed={[removal]} />);
    expect(planText()).toBe('ECON 103:week');
    // A later add re-triggers the provider's add effect; the earlier removal must not re-apply to it.
    rerender(<RemovalHarness
      added={[{ key: 'r0', courses: [cs216, econ103] }, { key: 'r1', courses: [cs216] }]}
      removed={[removal]}
    />);
    expect(planText()).toBe('ECON 103:week,CS 216:week');
  });
});
