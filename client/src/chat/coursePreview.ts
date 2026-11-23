import type { Message } from '../types';
import type { CourseCardData } from '../types/course';
import type { PlanEntry } from './plan';

/** Deliberately fictional section availability for the interactive design preview. */
const courses: CourseCardData[] = [
  {
    id: 'cs216', code: 'CS 216', title: 'Data Structures and Algorithms',
    term: 'Fall 2026', credits: 1, tag: 'Major', eligible: true, curriculum: ['Formal Science', 'Quantitative Reasoning'],
    summary: 'Core data structures and algorithms, with an emphasis on analysis and implementation.',
    reason: 'The next course in the CS major core, and you’ve completed CS 112.',
    description: 'Explore sets, queues, stacks, linked lists, trees, graphs, and their applications. Learn to choose the right structure and analyze the efficiency of your algorithms.',
    prerequisites: 'CS 112 with a grade of C− or better.',
    sections: [{ name: 'A', instructor: 'Sunghee Kim', schedule: 'Mon / Wed · 2:35–3:25 PM; Fri · 2:10–3:00 PM', location: 'Glatfelter Hall 112', seats: 2, capacity: 16, notes: 'Seats reserved for first-year, sophomore, and junior students. Seniors are directly waitlisted.' }],
  },
  {
    id: 'econ103', code: 'ECON 103', title: 'Principles of Microeconomics',
    term: 'Fall 2026', credits: 1, tag: 'Gen ed', eligible: true, curriculum: ['Social Science'],
    summary: 'Explore individual choice, markets, and the role of government in the economy.',
    reason: 'No prerequisites listed, and it counts toward your general education requirements.',
    description: 'An introduction to economic systems and analysis, with an emphasis on the U.S. economy. Topics include consumer behavior, production, firms, income distribution, and international trade.',
    prerequisites: 'No prerequisite information is listed. Confirm requirements with the department.',
    sections: [{ name: 'A', instructor: 'Monica Zazworsky', schedule: 'Mon / Wed / Fri · 10:00–10:50 AM', location: 'West 114', seats: 8, capacity: 32, notes: 'A laboratory section is also required. Select a compatible lab when registering.' }],
  },
  {
    id: 'psych101', code: 'PSYCH 101', title: 'Introduction to Psychology',
    term: 'Fall 2026', credits: 1, tag: 'Gen ed', eligible: true, curriculum: ['Social Science'],
    summary: 'Explore the scientific study of behavior and mental processes.',
    reason: 'A common first course toward the psychology major, though this section is full right now.',
    description: 'Study behavior and mental processes through cognition, learning, development, personality, social behavior, and psychological disorders. Discover how psychologists collect and apply data.',
    prerequisites: 'No prerequisite information is listed. Confirm requirements with the department.',
    sections: [{ name: 'C', instructor: 'Daniel McCall', schedule: 'Mon / Wed · 1:10–2:25 PM', location: 'Science Center 200', seats: 0, capacity: 33 }],
  },
  {
    id: 'math211', code: 'MATH 211', title: 'Multivariable Calculus',
    term: 'Fall 2026', credits: 1, tag: 'Major', eligible: true, curriculum: ['Quantitative Reasoning'],
    summary: 'Calculus of functions of several variables, with vectors, partial derivatives, and multiple integrals.',
    reason: 'Required for the CS BS, and you’ve finished Calculus II.',
    description: 'Vectors and the geometry of space, partial derivatives, multiple integrals, and vector calculus, with applications across the sciences.',
    prerequisites: 'MATH 112 or placement.',
    sections: [
      { name: 'A', instructor: 'Ruth Lindqvist', schedule: 'Mon / Wed / Fri · 10:00–10:50 AM', location: 'Glatfelter Hall 205', seats: 11, capacity: 28 },
      { name: 'B', instructor: 'Ruth Lindqvist', schedule: 'Mon / Wed / Fri · 11:00–11:50 AM', location: 'Glatfelter Hall 205', seats: 6, capacity: 28 },
    ],
  },
  {
    id: 'es196', code: 'ES 196', title: 'Environmental Science',
    term: 'Fall 2026', credits: 1, tag: 'Gen ed', eligible: true, curriculum: ['Natural Science'],
    summary: 'How earth systems work and how people change them, with a weekly field lab.',
    reason: 'Covers your lab science requirement, and it fits around your other classes.',
    description: 'An introduction to earth systems, ecology, and human impacts on the environment, with weekly laboratory and field work around Adams County.',
    prerequisites: 'No prerequisite information is listed. Confirm requirements with the department.',
    sections: [{ name: 'A', instructor: 'Andrew Felch', schedule: 'Tue / Thu · 10:10–11:25 AM; Thu · 1:10–4:00 PM', location: 'Science Center 151', seats: 9, capacity: 24 }],
  },
];

/**
 * Spring 2027 courses for the preview's second answer, with their real sections, seats, and catalog
 * text as scraped; the reasons are written for the preview. PSYCH 101 D meets when CS 221 does.
 */
const springCourses: CourseCardData[] = [
  {
    id: 'cs221-spring', code: 'CS 221', title: 'Computer Organization and Assembly Language Programming',
    term: 'Spring 2027', credits: 1, tag: 'Major', eligible: true, curriculum: ['Formal Science', 'Quantitative Reasoning'],
    summary: 'Programming at the machine level, and how a computer’s parts fit together.',
    reason: 'The next CS major course after CS 216, and it builds on CS 112.',
    description: 'Programming at the machine level, with emphasis on the logical connection of the basic components of the computer and systems programs. Topics include machine and assembly language programming, data representation, hardware organization, systems software, and compilers.',
    prerequisites: 'CS 112 with a grade of C- or better.',
    sections: [{ name: 'A', instructor: 'Ivaylo Ilinkin', schedule: 'Mon / Wed · 2:35–3:25 PM; Fri · 2:10–3:00 PM', location: 'Glatfelter Hall 112', seats: 8, capacity: 16 }],
  },
  {
    id: 'math212-spring', code: 'MATH 212', title: 'Linear Algebra',
    term: 'Spring 2027', credits: 1, tag: 'Major', eligible: true, curriculum: ['Formal Science', 'Quantitative Reasoning'],
    summary: 'Systems of linear equations, matrices, vector spaces, and linear transformations.',
    reason: 'Pairs well with CS 221, and it’s the math most later CS courses lean on.',
    description: 'Systems of linear equations, algebra of matrices, determinants, abstract vector spaces, linear transformations, eigenvalues, and quadratic forms.',
    prerequisites: 'Math 112 with a C- or better.',
    sections: [
      { name: 'A', instructor: 'Keir Lockridge', schedule: 'Tue / Thu · 11:30 AM–12:45 PM', location: 'Room not listed', seats: 6, capacity: 25 },
      { name: 'B', instructor: 'Keir Lockridge', schedule: 'Tue / Thu · 1:10–2:25 PM', location: 'Room not listed', seats: 20, capacity: 25 },
    ],
  },
  {
    id: 'psych101-spring', code: 'PSYCH 101', title: 'Introduction to Psychology',
    term: 'Spring 2027', credits: 1, tag: 'Gen ed', eligible: true, curriculum: ['First-Year Data and Society'],
    summary: 'The scientific study of behavior and mental processes.',
    reason: 'Open seats this time, and it counts toward First-Year Data and Society.',
    description: 'Introduction to the scientific study of behavior and mental processes, including cognition, learning, development, personality, social behavior, and psychological disorders.',
    prerequisites: 'No prerequisites listed.',
    sections: [
      { name: 'D', instructor: 'Casey Riedmann', schedule: 'Mon / Wed · 2:35–3:50 PM', location: 'Room not listed', seats: 29, capacity: 30 },
      { name: 'A', instructor: 'Daniel McCall', schedule: 'Tue / Thu · 10:00–11:15 AM', location: 'Room not listed', seats: 24, capacity: 30 },
    ],
  },
  {
    id: 'cs112-spring', code: 'CS 112', title: 'Computer Science II',
    term: 'Spring 2027', credits: 1, tag: 'Major', eligible: true, curriculum: ['Formal Science', 'Quantitative Reasoning'],
    summary: 'Object-oriented design, algorithms, and elementary data structures.',
    reason: 'If you haven’t taken it yet, it’s the step before CS 216 and CS 221.',
    description: 'Second course in the introductory sequence for computer science majors. Special attention is given to object-oriented program design methods, algorithms, and elementary data structures.',
    prerequisites: 'CS 111 with a C- or better.',
    sections: [
      { name: 'A', instructor: 'Charles McGuffey', schedule: 'Mon / Wed / Fri · 9:00–9:50 AM', location: 'Glatfelter Hall 112', seats: 16, capacity: 16 },
      { name: 'B', instructor: 'Charles McGuffey', schedule: 'Mon / Wed / Fri · 10:00–10:50 AM', location: 'Glatfelter Hall 112', seats: 16, capacity: 16 },
    ],
  },
];

/**
 * A sample plan for `?preview=plan`, across two terms: a full Fall week with a long lab, which it
 * opens on, and a Spring started with a clash (CS 221 and PSYCH 101 D) to show off the overlap fix.
 */
export const previewPlan: PlanEntry[] = [
  { course: courses[0], section: 'A', slot: 'week' },
  { course: courses[1], section: 'A', slot: 'week' },
  { course: courses[3], section: 'B', slot: 'week' },
  { course: courses[4], section: 'A', slot: 'week' },
  { course: courses[2], section: 'A', slot: 'alternative' },
  { course: springCourses[0], section: 'A', slot: 'week' },
  { course: springCourses[2], section: 'D', slot: 'week' },
];

export const coursePreviewMessages: Message[] = [
  { id: 'preview-question', role: 'user', content: 'What courses could I take next in Computer Science, Economics, or Psychology?' },
  {
    id: 'preview-answer', role: 'assistant',
    content: 'Here are three courses that fit where you are. Open one for prerequisites and section details. CS 216 has two seats left, so register early if it’s your pick.',
    parts: [
      { type: 'text', text: 'Here are three courses that fit where you are. Open one for prerequisites and section details.' },
      { type: 'courses', courses },
      { type: 'text', text: 'CS 216 has two seats left, so register early if it’s your pick.' },
    ],
  },
  { id: 'preview-question-spring', role: 'user', content: 'And what could I take next spring?' },
  {
    id: 'preview-answer-spring', role: 'assistant',
    content: 'For Spring 2027, these keep your CS major moving and leave room for a gen ed.',
    parts: [
      { type: 'text', text: 'For Spring 2027, these keep your CS major moving and leave room for a gen ed.' },
      { type: 'courses', courses: springCourses },
    ],
  },
];
