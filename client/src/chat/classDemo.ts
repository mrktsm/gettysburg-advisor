import type { ActivityStep, ChatClient, ChatEvent, Message, ReplyPart, Turn } from '../types';
import type { CourseCardData, CourseRef } from '../types/course';
import type { PlannerEvent, PlannerSnapshot } from '../types/planner';
import type { Profile } from '../session/intake';
import { courseLinkHref } from './courseLinks';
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

// The catalog term ID used by lookup, search, and schedule tools.
const springTermId = '2272';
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
    return [...check, text(`Yes. ${courseMention(government, `POL 101 section ${governmentEntry.section}`)} fits around ${courseMention(math)} and your other courses.`)];
  }

  const overlaps = conflicts.map(({ with: other, days }) => `${courseMention(other.course, other.course.code)} on ${dayNames(days)}`).join(', ');
  const note = `${courseMention(government, `POL 101 section ${governmentEntry.section}`)} overlaps ${overlaps}.`;
  if (!substitute) {
    return [...check, text(`${note} I couldn’t find another American Government section that fits around the rest of the week.`)];
  }

  return [
    ...check,
    scheduleTool(week.map((entry) => entry === governmentEntry ? { ...entry, section: substitute.name } : entry)),
    text(`Yes, if you take ${courseMention(government, `POL 101 section ${substitute.name}`)}. ${note} Section ${substitute.name} meets **${substitute.schedule}** and fits around the rest of the week.`),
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
    return [
      tool('lookup_term', { query: DEMO_TERM }),
      tool('search_knowledge', { query: 'Gettysburg Curriculum guidance for first-year students' }),
      text('A good place to start is an introductory course in a subject you’re curious about, plus courses that help you explore the Gettysburg Curriculum. What did you enjoy in high school, or what would you like to try here?'),
    ];
  }
  if (question === questions[1]) {
    return [
      tool('search_courses', { term: springTermId, subject: 'MATH', query: 'voting power', level: '100' }),
      tool('search_courses', { term: springTermId, subject: 'POL', level: '100' }),
      text(`Try ${courseMention(math)} and ${courseMention(government)}. The math course connects your interests: voting power and representation are examples of how math can help explain political decisions.`),
      tool('show_courses', { term: springTermId, courses: recommendations.map(recommendationArgs) }),
      { type: 'courses', courses: recommendations },
      text(`${courseMention(internationalRelations)} is another option if you’re more interested in how countries interact.`),
    ];
  }
  if (question === questions[2] || (question === attachedQuestion && isMathCourse(user?.about))) {
    return [
      courseLookup(math),
      tool('search_knowledge', { query: 'Mathematical Ideas voting power and Gettysburg Curriculum requirements' }),
      text(`${courseMention(math)} looks at how math can explain things like voting power. Imagine three groups with 4, 3, and 2 votes. If you need 5 votes to pass something, any two groups can pass it together. In that setup, the group with 2 votes can be just as important as the group with 4.`),
      tool('show_course_card', { term: springTermId, ...recommendationArgs(math) }),
      { type: 'course_card', courses: [math] },
      text('Topics vary by section. The catalog lists **Formal Science** and **Quantitative Reasoning** for this course. It lists no prerequisites, but students who already have Gettysburg math credit, including AP or transfer credit, can’t enroll.'),
    ];
  }
  if (question === questions[3]) return compareCourses(plan);
  if (question === questions[4]) return fitCourses(plan);
  if (question === normalize(moreCoursesPrompt)) {
    const alreadyOffered = messages.some((message) => message.parts?.some((part) => part.type === 'courses' && part.courses.some(({ id }) => id === comparativePolitics.id)));
    if (alreadyOffered) return [text('Of the options we’ve looked at, which sounds most like something you’d want to try?')];
    return [
      tool('search_courses', { term: springTermId, subject: 'POL', query: 'comparative politics' }),
      tool('show_courses', { term: springTermId, courses: [recommendationArgs(comparativePolitics)] }),
      text(`${courseMention(comparativePolitics)} is another option if you’d like to compare how governments work across countries.`),
      { type: 'courses', courses: [comparativePolitics] },
    ];
  }
  return [text('I can help you explore introductory courses or check which sections fit together. What would you like to look at first?')];
}

const toolWait: Record<string, number> = {
  lookup_term: 900,
  search_knowledge: 1800,
  search_courses: 1350,
  lookup_course: 1150,
  show_courses: 850,
  show_course_card: 900,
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
