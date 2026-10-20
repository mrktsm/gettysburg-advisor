import type { Message } from '../types';
import type { CourseCardData } from '../types/course';

/** Deliberately fictional section availability for the interactive design preview. */
const courses: CourseCardData[] = [
  {
    id: 'cs216', code: 'CS 216', title: 'Data Structures and Algorithms',
    term: 'Fall 2026', credits: 1, tag: 'Major', curriculum: ['Formal Science', 'Quantitative Reasoning'],
    summary: 'Core data structures and algorithms, with an emphasis on analysis and implementation.',
    reason: 'The next course in the CS major core, and you’ve completed CS 112.',
    description: 'Explore sets, queues, stacks, linked lists, trees, graphs, and their applications. Learn to choose the right structure and analyze the efficiency of your algorithms.',
    prerequisites: 'CS 112 with a grade of C− or better.',
    sections: [{ name: 'A', instructor: 'Sunghee Kim', schedule: 'Mon / Wed · 2:35–3:25 PM; Fri · 2:10–3:00 PM', location: 'Glatfelter Hall 112', seats: 2, capacity: 16, notes: 'Seats reserved for first-year, sophomore, and junior students. Seniors are directly waitlisted.' }],
  },
  {
    id: 'econ103', code: 'ECON 103', title: 'Principles of Microeconomics',
    term: 'Fall 2026', credits: 1, tag: 'Gen ed', curriculum: ['Social Science'],
    summary: 'Explore individual choice, markets, and the role of government in the economy.',
    reason: 'No prerequisites listed, and it counts toward your general education requirements.',
    description: 'An introduction to economic systems and analysis, with an emphasis on the U.S. economy. Topics include consumer behavior, production, firms, income distribution, and international trade.',
    prerequisites: 'No prerequisite information is listed. Confirm requirements with the department.',
    sections: [{ name: 'A', instructor: 'Monica Zazworsky', schedule: 'Mon / Wed / Fri · 10:00–10:50 AM', location: 'West 114', seats: 8, capacity: 32, notes: 'A laboratory section is also required. Select a compatible lab when registering.' }],
  },
  {
    id: 'psych101', code: 'PSYCH 101', title: 'Introduction to Psychology',
    term: 'Fall 2026', credits: 1, tag: 'Gen ed', curriculum: ['Social Science'],
    summary: 'Explore the scientific study of behavior and mental processes.',
    reason: 'A common first course toward the psychology major, though this section is full right now.',
    description: 'Study behavior and mental processes through cognition, learning, development, personality, social behavior, and psychological disorders. Discover how psychologists collect and apply data.',
    prerequisites: 'No prerequisite information is listed. Confirm requirements with the department.',
    sections: [{ name: 'C', instructor: 'Daniel McCall', schedule: 'Mon / Wed · 1:10–2:25 PM', location: 'Science Center 200', seats: 0, capacity: 33 }],
  },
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
];
