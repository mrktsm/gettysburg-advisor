import type { ActivityStep, ChatClient, ChatEvent, Message, ReplyPart, Turn } from '../types';
import type { CourseCardData, CourseRef } from '../types/course';
import type { PlannerEvent, PlannerSnapshot } from '../types/planner';
import type { Profile } from '../session/intake';
import { wait } from './mockClient';
import { conflictsFor, dayNames, freeSection, weekOf, type PlanEntry } from './plan';
import { createPlannerDemo, DEMO_TERM } from './plannerDemo';
import student from './classDemoProfile.json';

export const classDemoPrompts = [
  'What should I take this spring if I want some CS, some math, and a class outside my major?',
  'Build me a spring plan with CS 221, MATH 212, ECON 103, and PSYCH 101 section D. Keep PHIL 101 as a backup.',
  'Can you fix the clash with this course and show me the updated plan?',
] as const;

const namedFixPrompt = 'Can you fix the Psychology clash and show me the updated plan?';

export const classDemoProfile = student.profile as Profile;
const { entries } = createPlannerDemo();
function demoEntry(code: string) {
  const entry = entries.find(({ course }) => course.code === code);
  if (!entry) throw new Error(`Missing class demo course ${code}.`);
  return entry;
}

const cs = demoEntry('CS 221');
const math = demoEntry('MATH 212');
const psychology = demoEntry('PSYCH 101');
const economics = { ...demoEntry('ECON 103'), section: 'D' };
const philosophy = demoEntry('PHIL 101');
const springPlan = [cs, math, economics, psychology, philosophy];
const recommendations = [cs.course, math.course, psychology.course, economics.course];
const initialPlan: PlannerSnapshot = {
  revision: 0, entries: [], term: null, open: false,
};

function tool(name: string, args: Record<string, unknown> = {}): Extract<ChatEvent, { type: 'tool' }> {
  return { type: 'tool', name, arguments: args };
}

function text(value: string): Extract<ChatEvent, { type: 'text' }> {
  return { type: 'text', text: value };
}

function planChange(before: PlannerSnapshot, nextEntries: PlanEntry[], message: string): PlannerEvent {
  return {
    type: 'planner', baseRevision: before.revision,
    planner: { revision: before.revision + 1, entries: nextEntries, term: DEMO_TERM, open: true },
    message,
  };
}

function scheduleTool(week: PlanEntry[]) {
  return tool('check_schedule', {
    term: DEMO_TERM,
    sections: week.map(({ course, section }) => ({ code: course.code, section })),
  });
}

function conflictText(entry: PlanEntry, week: PlanEntry[]) {
  return conflictsFor(entry, week)
    .map(({ with: other, days }) => `${other.course.code} on ${dayNames(days)}`).join(', ');
}

function recommendCourses(plan: PlannerSnapshot): ChatEvent[] {
  const springWeek = weekOf(plan.entries, DEMO_TERM);
  return [
    tool('get_plan'),
    tool('search_courses', { query: 'Computer science, mathematics, and courses outside the major' }),
    tool('show_courses', { courses: recommendations.map(({ code }) => ({ code })) }),
    text(springWeek.length
      ? 'Here are four Spring 2027 courses to compare with the ones you’ve already saved.'
      : 'I’d start with **CS 221** and **MATH 212**. For something outside your major, take a look at **PSYCH 101** or **ECON 103**. Open a card to see what the course covers and when it meets.'),
    { type: 'courses', courses: recommendations },
  ];
}

function buildPlan(plan: PlannerSnapshot): ChatEvent[] {
  // Apply the requested sections together, preserving any other courses already in the draft.
  const updated = [
    ...plan.entries.filter((entry) => !springPlan.some(({ course }) => course.id === entry.course.id)),
    ...springPlan,
  ];
  const week = weekOf(updated, DEMO_TERM);
  const overlap = conflictText(psychology, week);
  return [
    tool('get_plan'),
    tool('lookup_course', { code: 'PSYCH 101' }),
    tool('add_to_plan', { term: DEMO_TERM, courses: springPlan.map(({ course, section, slot }) => ({ code: course.code, section, slot })) }),
    planChange(plan, updated, 'Drafted your spring week and saved PHIL 101 as a backup.'),
    scheduleTool(week),
    text(`Your **Spring 2027 draft** is open with ${week.length} courses, and **PHIL 101** is in Alternatives. ${overlap ? `**PSYCH 101 section D** overlaps ${overlap}.` : 'Psychology fits around your other classes.'}`),
  ];
}

function fixClash(plan: PlannerSnapshot): ChatEvent[] {
  const week = weekOf(plan.entries, DEMO_TERM);
  const current = week.find((entry) => entry.course.id === psychology.course.id);
  if (!current) return [tool('get_plan'), text('Build the spring plan first to put PSYCH 101 on your week.')];
  const overlap = conflictText(current, week);
  if (!overlap) {
    return [
      tool('get_plan'),
      tool('show_plan'),
      { ...planChange(plan, plan.entries, 'Opened your spring plan.'), announce: false },
      text(`PSYCH 101 section ${current.section} already fits around the rest of your week.`),
    ];
  }
  const suggested = freeSection(current, week);
  if (!suggested) {
    return [tool('get_plan'), scheduleTool(week), text(`PSYCH 101 overlaps ${overlap}. I couldn’t find another section that fits around the rest of your week.`)];
  }

  const corrected = plan.entries.map((entry) => entry === current ? { ...entry, section: suggested.name } : entry);
  return [
    tool('get_plan'),
    tool('lookup_course', { code: 'PSYCH 101' }),
    scheduleTool(weekOf(corrected, DEMO_TERM)),
    tool('choose_plan_section', { code: 'PSYCH 101', section: suggested.name }),
    planChange(plan, corrected, `Switched PSYCH 101 to section ${suggested.name}.`),
    text(`I switched **PSYCH 101 to section ${suggested.name}**. It meets **${suggested.schedule}** and clears the overlap with ${overlap}.`),
  ];
}

const normalize = (prompt: string) => prompt.toLowerCase().replace(/[?.!,]+/g, '').trim().replace(/\s+/g, ' ');
const prompts = classDemoPrompts.map(normalize);
const namedFixQuestion = normalize(namedFixPrompt);

/** Only a completed scripted result advances the paste shortcut. */
export function nextClassDemoPrompt(turns: Turn[], attachment: CourseRef | null): string | undefined {
  const completed = (questions: string[], matches: (step: ActivityStep) => boolean) =>
    turns.some(({ user, assistant }) => !user.cancelled
      && questions.includes(normalize(user.content))
      && assistant?.activity?.outcome === 'done'
      && assistant.activity.steps.some(matches));

  if (!completed([prompts[0]], (step) => step.name === 'show_courses')) return classDemoPrompts[0];
  if (!completed([prompts[1]], (step) => step.name === 'add_to_plan' && Boolean(step.result))) return classDemoPrompts[1];
  if (completed([prompts[2], namedFixQuestion], (step) => step.name === 'show_plan' || (step.name === 'choose_plan_section' && Boolean(step.result)))) {
    return undefined;
  }
  return attachment ? classDemoPrompts[2] : namedFixPrompt;
}

function replyTo(user: Message | undefined, plan: PlannerSnapshot): ChatEvent[] {
  const question = normalize(user?.content ?? '');
  if (question === prompts[0]) return recommendCourses(plan);
  if (question === prompts[1]) return buildPlan(plan);
  if (question === namedFixQuestion) return fixClash(plan);
  if (question === prompts[2]) {
    return user?.about?.code === psychology.course.code && user.about.term === DEMO_TERM
      ? fixClash(plan)
      : [text('Open **PSYCH 101** and select **Ask about this course** so I know which course you want me to move.')];
  }
  if (question === normalize(`Can you suggest more courses for ${DEMO_TERM}?`)) {
    return [
      tool('search_courses', { query: 'Philosophy' }),
      text('**PHIL 101** is another option if you’d like to explore philosophy or keep a backup for spring.'),
      { type: 'courses', courses: [philosophy.course] },
    ];
  }
  return [text('I can help you look at spring courses, put together a draft schedule, or find another section when courses overlap. What would you like to do?')];
}

export const classDemoClient: ChatClient = {
  async *stream(messages, signal, _conversationId, planner = initialPlan) {
    const events = replyTo(messages.at(-1), planner);
    await wait(240, signal);
    for (const event of events) {
      signal.throwIfAborted();
      yield event;
      if (event.type === 'tool') await wait(380, signal);
    }
  },
};

function savedReply(id: string, events: ChatEvent[]): Message {
  const parts: ReplyPart[] = [];
  const steps: ActivityStep[] = [];
  for (const event of events) {
    if (event.type === 'tool') {
      steps.push({ id: `${id}-${steps.length}`, name: event.name, arguments: event.arguments, status: 'done' });
    } else if (event.type === 'planner' && event.announce !== false) {
      const step = steps.at(-1);
      if (step) step.result = event.message;
    } else if (event.type === 'text' || event.type === 'courses') {
      parts.push(event);
    }
  }
  return {
    id, role: 'assistant', content: parts.flatMap((part) => part.type === 'text' ? [part.text] : []).join(''), parts,
    activity: { steps, startedAt: 0, endedAt: 2000, outcome: 'done' },
  };
}

export function createClassDemo(ready: boolean): { entries: PlanEntry[]; messages: Message[]; term: string } {
  let plan = initialPlan;
  const messages: Message[] = [];
  if (ready) {
    for (const [index, prompt] of classDemoPrompts.entries()) {
      const about = index === 2 ? { code: psychology.course.code, title: psychology.course.title, term: DEMO_TERM } : undefined;
      const user: Message = { id: `class-demo-student-${index}`, role: 'user', content: prompt, about };
      const events = replyTo(user, plan);
      const change = events.find((event) => event.type === 'planner');
      if (change) plan = change.planner;
      messages.push(user, savedReply(`class-demo-advisor-${index}`, events));
    }
  }
  return { entries: plan.entries, messages, term: DEMO_TERM };
}

/** Serve the fictional student's existing panels without opening a real session. */
export function classDemoFetch(path: string, init: RequestInit): Response {
  init.signal?.throwIfAborted();
  if (init.method && init.method.toUpperCase() !== 'GET') {
    return Response.json({ status: 'failed', reason: 'This sample profile is read-only during the class demo.' }, { status: 405 });
  }
  const url = new URL(path, window.location.origin);
  switch (url.pathname) {
    case '/intake/profile':
      return Response.json({ status: 'ok', profile: classDemoProfile });
    case '/intake/catalogs':
      return Response.json(student.catalogs);
    case '/degree-progress/curriculum':
      return Response.json(student.curriculum);
    case '/degree-progress/major':
      return Response.json(student.major);
    case '/degree-progress/minor':
      return Response.json(student.minor);
    case '/courses/cards': {
      const code = url.searchParams.get('code')?.toUpperCase();
      const term = url.searchParams.get('term')?.toLowerCase();
      const cards: CourseCardData[] = entries.map(({ course }) => course)
        .filter((course) => course.code === code && (!term || course.term.toLowerCase() === term));
      return Response.json({ cards }, { status: cards.length ? 200 : 404 });
    }
    default:
      return Response.json({ status: 'failed', reason: 'This route is unavailable in the class demo.' }, { status: 404 });
  }
}
