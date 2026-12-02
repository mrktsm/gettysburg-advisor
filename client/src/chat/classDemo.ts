import type { ActivityStep, ChatClient, ChatEvent, Message, ReplyPart, Turn } from '../types';
import type { CourseCardData, CourseRef } from '../types/course';
import type { PlannerEvent, PlannerSnapshot } from '../types/planner';
import type { Profile } from '../session/intake';
import { wait } from './mockClient';
import { conflictsFor, dayNames, freeSection, sectionOf, weekOf, type PlanEntry } from './plan';
import { DEMO_TERM } from './plannerDemo';
import springCourses from './classDemoCourses.json';
import student from './classDemoProfile.json';

export const classDemoPrompts = [
  'I’m new here. What should I take?',
  'Maybe political science. I liked math in high school.',
  'What’s Mathematical Ideas? Does it count toward anything?',
  'Could I take that with Intro to American Government?',
  'Can you make those fit in my plan?',
] as const;

const attachedCoursePrompt = 'What’s this course about? Does it count toward anything?';
const moreCoursesPrompt = `Can you suggest more courses for ${DEMO_TERM}?`;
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
const comparativePolitics = getCourse('POL 104');
const recommendations = [math, government, internationalRelations];
const initialPlan: PlannerSnapshot = { revision: 0, entries: [], term: null, open: false };

function tool(name: string, args: Record<string, unknown> = {}): Extract<ChatEvent, { type: 'tool' }> {
  return { type: 'tool', name, arguments: args };
}

function text(value: string): Extract<ChatEvent, { type: 'text' }> {
  return { type: 'text', text: value };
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
    term: DEMO_TERM,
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
  const check = [tool('get_plan'), tool('lookup_course', { code: government.code }), scheduleTool(week)];

  if (!conflicts.length) {
    return [...check, text(`Yes. **POL 101 section ${governmentEntry.section}** fits around **MATH 103** and your other courses.`)];
  }

  const overlaps = conflicts.map(({ with: other, days }) => `${other.course.code} on ${dayNames(days)}`).join(', ');
  const note = `**POL 101 section ${governmentEntry.section}** overlaps ${overlaps}.`;
  if (!substitute) {
    return [...check, text(`${note} I couldn’t find another American Government section that fits around the rest of the week.`)];
  }

  return [
    ...check,
    scheduleTool(week.map((entry) => entry === governmentEntry ? { ...entry, section: substitute.name } : entry)),
    text(`Yes, if you take **POL 101 section ${substitute.name}**. ${note} Section ${substitute.name} meets **${substitute.schedule}** and fits around the rest of the week.`),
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
  const otherEntries = plan.entries.filter(({ course }) => course.id !== math.id && course.id !== government.id);
  const updated = [...otherEntries, ...selected];
  const hasBoth = selected.every(({ course }) => plan.entries.some((entry) => entry.course.id === course.id && entry.slot === 'week'));
  const changed = governmentEntry.section !== section.name;
  const edit = hasBoth
    ? changed ? tool('choose_plan_section', { code: government.code, section: section.name }) : tool('show_plan')
    : tool('add_to_plan', { term: DEMO_TERM, courses: selected.map(({ course, section }) => ({ code: course.code, section })) });

  const receipt = hasBoth
    ? changed ? `Moved POL 101 to section ${section.name}.` : 'Opened your spring plan.'
    : `Put MATH 103 and POL 101 section ${section.name} on your week.`;
  const outcome = changed ? `**POL 101** now meets **${section.schedule}** in section ${section.name}.` : `**POL 101 section ${section.name}** is on your week.`;
  return [
    read,
    scheduleTool(weekOf(updated, DEMO_TERM)),
    edit,
    planChange(plan, updated, receipt),
    text(`${outcome} It fits alongside **Mathematical Ideas**. Your **Spring 2027** draft is open.`),
  ];
}

const normalize = (prompt: string) => prompt.toLowerCase().replace(/[’'?.!,]+/g, '').trim().replace(/\s+/g, ' ');
const questions = classDemoPrompts.map(normalize);
const attachedQuestion = normalize(attachedCoursePrompt);

function isMathCourse(course?: CourseRef | null) {
  return course?.code === math.code && course.term === DEMO_TERM;
}

/** An unfinished or interrupted answer keeps the same question ready to paste again. */
export function nextClassDemoPrompt(turns: Turn[], attachment: CourseRef | null): string | undefined {
  const next = questions.findIndex((question, index) => !turns.some(({ user, assistant }) => {
    const asked = normalize(user.content);
    if (asked !== question && !(index === 2 && asked === attachedQuestion && isMathCourse(user.about))) return false;
    if (user.cancelled || !assistant?.content.trim() || (assistant.activity && assistant.activity.outcome !== 'done')) return false;
    return index !== 4 || assistant.parts?.some(({ type }) => type === 'plan_update');
  }));

  if (next === 2 && isMathCourse(attachment)) return attachedCoursePrompt;
  return classDemoPrompts[next];
}

function replyTo(messages: Message[], plan: PlannerSnapshot): ChatEvent[] {
  const user = messages.at(-1);
  const question = normalize(user?.content ?? '');
  if (question === questions[0]) {
    return [text('A good place to start is an introductory course in a subject you’re curious about, plus courses that help you explore the Gettysburg Curriculum. What did you enjoy in high school, or what would you like to try here?')];
  }
  if (question === questions[1]) {
    return [
      tool('search_courses', { query: 'Introductory politics courses and mathematical ideas for an incoming student' }),
      tool('show_courses', { courses: recommendations.map(({ code }) => ({ code })) }),
      text('Try **Mathematical Ideas** and **Introduction to American Government**. Mathematical Ideas can connect your interests: voting power and representation are examples of how math can help explain political decisions. **Introduction to International Relations** is another option if you’re more interested in how countries interact.'),
      { type: 'courses', courses: recommendations },
    ];
  }
  if (question === questions[2] || (question === attachedQuestion && isMathCourse(user?.about))) {
    return [
      tool('lookup_course', { code: math.code }),
      tool('show_course_card', { code: math.code }),
      text('**MATH 103, Mathematical Ideas**, looks at how math can explain things like voting power. For example, a group with fewer votes can still have a lot of influence if its support is what gets a proposal over the line. Topics vary by section. The catalog lists **Formal Science** and **Quantitative Reasoning** for this course. It lists no prerequisites, but students who already have Gettysburg math credit, including AP or transfer credit, can’t enroll.'),
      { type: 'course_card', courses: [math] },
    ];
  }
  if (question === questions[3]) return compareCourses(plan);
  if (question === questions[4]) return fitCourses(plan);
  if (question === normalize(moreCoursesPrompt)) {
    const alreadyOffered = messages.some((message) => message.parts?.some((part) => part.type === 'courses' && part.courses.some(({ id }) => id === comparativePolitics.id)));
    if (alreadyOffered) return [text('Of the options we’ve looked at, which sounds most like something you’d want to try?')];
    return [
      tool('search_courses', { query: 'Introduction to Comparative Politics' }),
      text('**POL 104**, Introduction to Comparative Politics, is another option if you’d like to compare how governments work across countries.'),
      { type: 'courses', courses: [comparativePolitics] },
    ];
  }
  return [text('I can help you explore introductory courses or check which sections fit together. What would you like to look at first?')];
}

export const classDemoClient: ChatClient = {
  async *stream(messages, signal, _conversationId, planner = initialPlan) {
    const events = replyTo(messages, planner);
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
      const change = events.find((event) => event.type === 'planner');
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
