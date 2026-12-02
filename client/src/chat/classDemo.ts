import type { ActivityStep, ChatClient, ChatEvent, Message, ReplyPart, Turn } from '../types';
import type { CourseCardData, CourseRef } from '../types/course';
import type { PlannerEvent, PlannerSnapshot } from '../types/planner';
import type { Profile } from '../session/intake';
import { courseLinkHref } from './courseLinks';
import { wait } from './mockClient';
import { conflictsFor, dayNames, freeSection, sectionOf, weekOf, type PlanEntry } from './plan';
import { DEMO_TERM } from './plannerDemo';
import { groupIntoTurns } from './turns';
import springCourses from './classDemoCourses.json';
import student from './classDemoProfile.json';

export const classDemoPrompts = [
  'I’m new here. What should I take?',
  'Maybe Political Science. I took math in high school too.',
  'What’s Mathematical Ideas? And does it count towards anything?',
  'Is there a way to fix the overlap in my plan?',
  'Yes, switch it to section B.',
  'I still need two more classes. What would count toward my requirements and fit my week?',
] as const;

// The catalog term ID used by lookup, search, and schedule tools.
const springTermId = '2272';
const attachedCoursePrompt = 'What is this course about? And does it count towards anything?';
export const classDemoProfile = student.profile as Profile;

const courses = springCourses.map((course): CourseCardData => ({ ...course, tag: 'Gen ed' }));
function getCourse(code: string) {
  const course = courses.find((course) => course.code === code);
  if (!course) throw new Error(`Missing class demo course ${code}.`);
  return course;
}

const math = getCourse('MATH 103');
const government = getCourse('POL 101');
const internationalRelations = getCourse('POL 103');
const writing = getCourse('ENG 101');
const macroeconomics = getCourse('ECON 104');
const recommendations = [math, government, internationalRelations];
const initialPlan: PlannerSnapshot = { revision: 0, entries: [], term: null, open: false };

function tool(name: string, args: Record<string, unknown> = {}): Extract<ChatEvent, { type: 'tool' }> {
  return { type: 'tool', name, arguments: args };
}

function text(value: string): Extract<ChatEvent, { type: 'text' }> {
  return { type: 'text', text: value };
}

function courseMention(course: CourseCardData, label = course.title) {
  return `[**${label}**](${courseLinkHref(course.code, course.term)})`;
}

function courseLookup(course: CourseCardData) {
  return tool('lookup_course', { code: course.code, term: springTermId });
}

function recommendationArgs(course: CourseCardData) {
  return { code: course.code, reason: course.reason ?? course.summary, tag: course.tag, eligible: course.eligible };
}

function planChange(before: PlannerSnapshot, entries: PlanEntry[], message: string): PlannerEvent {
  return {
    type: 'planner', baseRevision: before.revision,
    planner: { revision: before.revision + 1, entries, term: DEMO_TERM, open: true },
    message,
  };
}

function scheduleTool(week: PlanEntry[]) {
  return tool('check_schedule', {
    term: springTermId,
    sections: week.map(({ course, section }) => ({ code: course.code, section })),
  });
}

function draftPair(plan: PlannerSnapshot) {
  const week = weekOf(plan.entries, DEMO_TERM);
  const mathEntry = week.find(({ course }) => course.id === math.id)
    ?? { course: math, section: 'A', slot: 'week' as const };
  const governmentEntry = week.find(({ course }) => course.id === government.id)
    ?? { course: government, section: 'A', slot: 'week' as const };
  const otherCourses = week.filter(({ course }) => course.id !== math.id && course.id !== government.id);
  return { mathEntry, governmentEntry, week: [...otherCourses, mathEntry, governmentEntry] };
}

function compareCourses(plan: PlannerSnapshot): ChatEvent[] {
  const { governmentEntry, week } = draftPair(plan);
  const conflicts = conflictsFor(governmentEntry, week);
  const substitute = conflicts.length ? freeSection(governmentEntry, week) : undefined;
  const check = [tool('get_plan'), courseLookup(government), scheduleTool(week)];

  if (!conflicts.length) {
    return [...check, text(`There’s no overlap right now. ${courseMention(government, `POL 101 section ${governmentEntry.section}`)} already fits around ${courseMention(math)} and your other courses.`)];
  }

  const overlaps = conflicts.map(({ with: other, days }) => `${courseMention(other.course, other.course.code)} on ${dayNames(days)}`).join(', ');
  const note = `${courseMention(government, `POL 101 section ${governmentEntry.section}`)} overlaps ${overlaps}.`;
  if (!substitute) {
    return [...check, text(`${note} I couldn’t find another American Government section that fits around the rest of the week.`)];
  }

  return [
    ...check,
    scheduleTool(week.map((entry) => entry === governmentEntry ? { ...entry, section: substitute.name } : entry)),
    text(`Yes. ${note} ${courseMention(government, `POL 101 section ${substitute.name}`)} meets **${substitute.schedule}** and fits around the rest of your week, and ${courseMention(math)} only has one section, so moving American Government is the way to keep both. Want me to switch it?`),
  ];
}

function fitCourses(plan: PlannerSnapshot): ChatEvent[] {
  const { mathEntry, governmentEntry, week } = draftPair(plan);
  const clashes = conflictsFor(governmentEntry, week);
  const section = clashes.length ? freeSection(governmentEntry, week) : sectionOf(governmentEntry);
  const read = tool('get_plan');
  if (!section) {
    return [read, scheduleTool(week), text('I couldn’t find an American Government section that fits this week. I can help you compare the courses you already have.')];
  }

  const governmentSelection = { ...governmentEntry, section: section.name };
  const selected = [mathEntry, governmentSelection];
  const events: ChatEvent[] = [
    read,
    scheduleTool(week.map((entry) => entry === governmentEntry ? governmentSelection : entry)),
  ];
  let current = plan;
  const apply = (action: ChatEvent, entry: PlanEntry, receipt: string) => {
    const previous = current.entries.find(({ course }) => course.id === entry.course.id);
    const entries = previous
      ? current.entries.map((item) => item === previous ? entry : item)
      : [...current.entries, entry];
    const update = planChange(current, entries, receipt);
    events.push(action, update);
    current = update.planner;
  };

  for (const entry of selected) {
    const existing = current.entries.find(({ course }) => course.id === entry.course.id);
    const { course } = entry;
    if (!existing) {
      apply(tool('add_to_plan', { code: course.code, term: springTermId, section: entry.section, slot: 'week' }),
        entry, `Added ${course.code} section ${entry.section} to your week.`);
      continue;
    }
    if (existing.section !== entry.section) {
      apply(tool('choose_plan_section', { course_id: course.id, section: entry.section }),
        { ...existing, section: entry.section }, `Moved ${course.code} to section ${entry.section}.`);
    }
    if (existing.slot === 'alternative') {
      apply(tool('move_in_plan', { course_id: course.id, slot: 'week' }), entry, `Moved ${course.code} onto your week.`);
    }
  }

  if (current === plan || !current.open) {
    events.push(tool('show_plan', { term: DEMO_TERM }), planChange(current, current.entries, 'Opened your spring plan.'));
  }
  const changed = governmentEntry.section !== section.name;
  const governmentLink = courseMention(government, `POL 101 section ${section.name}`);
  const outcome = changed ? `${governmentLink} now meets **${section.schedule}**.` : `${governmentLink} is on your week.`;
  return [...events, text(`${outcome} It fits alongside ${courseMention(math)}. Your **Spring 2027** draft is open.`)];
}

/**
 * The last two courses: one for each first-year requirement the draft leaves open, in
 * sections that fit around the math and government classes (ECON 104's labs are evenings).
 */
function fillSemester(plan: PlannerSnapshot): ChatEvent[] {
  const picks: PlanEntry[] = [
    { course: writing, section: 'C', slot: 'week' },
    { course: macroeconomics, section: 'B', slot: 'week' },
  ];
  const week = weekOf(plan.entries, DEMO_TERM);
  const proposed = [...week.filter(({ course }) => !picks.some((pick) => pick.course.id === course.id)), ...picks];
  const events: ChatEvent[] = [
    tool('get_plan'),
    tool('search_knowledge', { query: 'Gettysburg Curriculum first-year requirements: First-Year Writing and First-Year Data & Society' }),
    tool('search_courses', { term: springTermId, subject: 'ENG', query: 'first-year writing', level: '100' }),
    tool('search_courses', { term: springTermId, subject: 'ECON', query: 'data and society', level: '100' }),
    scheduleTool(proposed),
  ];

  if (picks.some((pick) => conflictsFor(pick, proposed).length)) {
    return [...events, text(`${courseMention(writing)} and ${courseMention(macroeconomics)} would cover your open first-year requirements, but they overlap something on your week right now. Want me to look at other sections?`)];
  }

  events.push(
    text(`Two first-year requirements are still open: **First-Year Writing** and **First-Year Data & Society**. Since you like math and politics, here’s one for each that fits around your other classes.`),
    tool('show_courses', { term: springTermId, courses: picks.map(({ course }) => recommendationArgs(course)) }),
    { type: 'courses', courses: picks.map(({ course }) => course) },
  );

  let current = plan;
  for (const entry of picks) {
    const existing = current.entries.find(({ course }) => course.id === entry.course.id);
    if (existing?.slot === 'week' && existing.section === entry.section) continue;
    const entries = existing
      ? current.entries.map((item) => item === existing ? entry : item)
      : [...current.entries, entry];
    const update = planChange(current, entries, `Added ${entry.course.code} section ${entry.section} to your week.`);
    events.push(tool('add_to_plan', { code: entry.course.code, term: springTermId, section: entry.section, slot: 'week' }), update);
    current = update.planner;
  }

  const finalWeek = weekOf(current.entries, DEMO_TERM);
  const onWeek = (course: CourseCardData, section: string) => finalWeek.some((entry) => entry.course.id === course.id && entry.section === section);
  const layout = onWeek(government, 'B') && onWeek(math, 'A')
    ? ' Writing comes right after American Government on Tuesday and Thursday, and Macroeconomics right after Mathematical Ideas on Monday and Wednesday.'
    : '';
  return [
    ...events,
    text(`Both are on your week, so you’re at **${finalWeek.length} courses**.${layout} ${courseMention(macroeconomics, 'ECON 104')} also needs a lab. Section B’s labs meet **Wednesday 7–8 PM** or **Thursday 4–5 PM**, so you’ll pick one when you register.`),
  ];
}

function isMathCourse(course?: CourseRef | null) {
  return course?.code === math.code && course.term === DEMO_TERM;
}

/**
 * Which scripted step the next message answers. The demo goes in order no matter what is
 * typed, so a typo or different wording on stage still gets the prepared reply. A step
 * counts as done only once its answer finished (and, for the plan steps, changed the plan),
 * so an interrupted answer repeats.
 */
function classDemoStep(turns: Turn[]): number {
  let step = 0;
  for (const { user, assistant } of turns) {
    if (step >= classDemoPrompts.length) break;
    if (user.cancelled || !assistant?.content.trim() || (assistant.activity && assistant.activity.outcome !== 'done')) continue;
    if ((step === 4 || step === 5) && !assistant.parts?.some(({ type }) => type === 'plan_update')) continue;
    step += 1;
  }
  return step;
}

/** The prepared question for the next step, for the paste shortcut. */
export function nextClassDemoPrompt(turns: Turn[], attachment: CourseRef | null): string | undefined {
  const next = classDemoStep(turns);
  if (next === 2 && isMathCourse(attachment)) return attachedCoursePrompt;
  return classDemoPrompts[next];
}

function replyTo(messages: Message[], plan: PlannerSnapshot): ChatEvent[] {
  const step = classDemoStep(groupIntoTurns(messages.slice(0, -1)));
  if (step === 0) {
    return [
      tool('lookup_term', { query: DEMO_TERM }),
      tool('search_knowledge', { query: 'Gettysburg Curriculum guidance for first-year students' }),
      text('A good place to start is an introductory course in a subject you’re curious about, plus courses that help you explore the Gettysburg Curriculum. What did you enjoy in high school, or what would you like to try here?'),
    ];
  }
  if (step === 1) {
    return [
      tool('search_courses', { term: springTermId, subject: 'MATH', query: 'voting power', level: '100' }),
      tool('search_courses', { term: springTermId, subject: 'POL', level: '100' }),
      text(`Try ${courseMention(math)} and ${courseMention(government)}. The math course connects your interests: voting power and representation are examples of how math can help explain political decisions.`),
      tool('show_courses', { term: springTermId, courses: recommendations.map(recommendationArgs) }),
      { type: 'courses', courses: recommendations },
      text(`${courseMention(internationalRelations)} is another option if you’re more interested in how countries interact.`),
    ];
  }
  if (step === 2) {
    return [
      courseLookup(math),
      tool('search_knowledge', { query: 'Mathematical Ideas voting power and Gettysburg Curriculum requirements' }),
      text(`${courseMention(math)} looks at how math can explain things like voting power. Imagine three groups with 4, 3, and 2 votes. If you need 5 votes to pass something, any two groups can pass it together. In that setup, the group with 2 votes can be just as important as the group with 4.`),
      { type: 'course_card', courses: [math] },
      text('Topics vary by section. The catalog lists **Formal Science** and **Quantitative Reasoning** for this course. It lists no prerequisites, but students who already have Gettysburg math credit, including AP or transfer credit, can’t enroll.'),
    ];
  }
  if (step === 3) return compareCourses(plan);
  if (step === 4) return fitCourses(plan);
  if (step === 5) return fillSemester(plan);
  return [text('Your spring draft is ready. You can move courses around in the planner, or open **Summarize** to save a copy for your advisor.')];
}

const toolWait: Record<string, number> = {
  lookup_term: 900,
  search_knowledge: 1800,
  search_courses: 1350,
  lookup_course: 1150,
  show_courses: 850,
  get_plan: 850,
  check_schedule: 1200,
  choose_plan_section: 1050,
};

export const classDemoClient: ChatClient = {
  async *stream(messages, signal, _conversationId, planner = initialPlan) {
    const events = replyTo(messages, planner);
    await wait(850, signal);
    for (const event of events) {
      signal.throwIfAborted();
      if (event.type !== 'text') {
        yield event;
        if (event.type === 'tool') await wait(toolWait[event.name] ?? 700, signal);
        continue;
      }

      // Keep course links intact while sending prose in short bursts, as the normal stream does.
      const chunks = event.text.match(/\[[^\]\n]+\]\(#course\?[^)\s]+\)\s*|\S+\s*|\s+/g) ?? [];
      for (let index = 0; index < chunks.length; index += 4) {
        await wait(165, signal);
        yield text(chunks.slice(index, index + 4).join(''));
      }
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
      parts.push({ type: 'plan_update', text: event.message });
    } else if (event.type === 'text' || event.type === 'courses' || event.type === 'course_card') {
      parts.push(event);
    }
  }
  return {
    id, role: 'assistant', content: parts.flatMap((part) => part.type === 'text' ? [part.text] : []).join(''), parts,
    ...(steps.length && { activity: { steps, startedAt: 0, endedAt: 2000, outcome: 'done' } }),
  };
}

export function createClassDemo(ready: boolean): { entries: PlanEntry[]; messages: Message[]; term: string } {
  let plan = initialPlan;
  const messages: Message[] = [];
  if (ready) {
    for (const [index, prompt] of classDemoPrompts.entries()) {
      if (index === 3) {
        const { week } = draftPair(plan);
        plan = {
          entries: [...week, { course: internationalRelations, section: 'A', slot: 'alternative' }],
          open: true, term: DEMO_TERM, revision: plan.revision + 1,
        };
      }
      const about = index === 2 ? { code: math.code, title: math.title, term: math.term } : undefined;
      messages.push({ id: `class-demo-student-${index}`, role: 'user', content: about ? attachedCoursePrompt : prompt, about });
      const events = replyTo(messages, plan);
      const change = events.filter((event) => event.type === 'planner').at(-1);
      if (change) plan = change.planner;
      messages.push(savedReply(`class-demo-advisor-${index}`, events));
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
    case '/degree-progress/minor':
      return Response.json({ status: 'not_applicable', programs: [] });
    case '/courses/cards': {
      const code = url.searchParams.get('code')?.toUpperCase();
      const term = url.searchParams.get('term')?.toLowerCase();
      const cards = courses.filter((course) => course.code === code && (!term || course.term.toLowerCase() === term));
      return Response.json({ cards }, { status: cards.length ? 200 : 404 });
    }
    default:
      return Response.json({ status: 'failed', reason: 'This route is unavailable in the class demo.' }, { status: 404 });
  }
}
