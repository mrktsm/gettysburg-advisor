import { API_URL, USING_MOCK_BACKEND } from '../config';
import type { Message } from '../types';
import type { Summary } from '../types/summary';

/** The same bar the backend enforces: enough was said to be worth handing to an advisor. */
const MIN_STUDENT_MESSAGES = 2;
const MIN_ASSISTANT_REPLIES = 2;

export const TOO_LITTLE_MESSAGE = 'Chat a bit more before summarizing. There is too little content so far.';

/** Canceled turns and blank replies are not part of the advising discussion. */
const withText = (messages: Message[]) => messages.filter((message) => !message.cancelled && message.content.trim());

export function canSummarize(messages: Message[]) {
  const spoken = withText(messages);
  return (
    spoken.filter((message) => message.role === 'user').length >= MIN_STUDENT_MESSAGES &&
    spoken.filter((message) => message.role === 'assistant').length >= MIN_ASSISTANT_REPLIES
  );
}

/** Asks the backend to summarize the conversation held in the browser. */
export async function fetchSummary(messages: Message[], signal: AbortSignal): Promise<Summary> {
  if (USING_MOCK_BACKEND) return mockSummary(signal);

  const response = await fetch(`${API_URL}/summary`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: withText(messages).map(({ role, content, about }) => ({ role, content, ...(about && { about }) })),
    }),
    signal,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === 'string' ? body.detail : `Backend returned ${response.status}`);
  }
  return response.json();
}

/** Canned summary for the no-backend mode, so the panel can be worked on by itself. */
async function mockSummary(signal: AbortSignal): Promise<Summary> {
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, 700);
    signal.addEventListener('abort', () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
  return {
    generated_at: new Date().toISOString().slice(0, 10),
    overview: 'The student is a CS major looking for an AI course and asked about CS 301.',
    student_reported: {
      majors: ['Computer Science'],
      minors: [],
      completed_courses: ['CS 216'],
      interests: ['Artificial intelligence'],
      notes: [],
    },
    completed_not_matched: [],
    courses: [
      {
        code: 'CS 371',
        title: 'Introduction to Artificial Intelligence',
        term: 'Fall 2026',
        offered_that_term: true,
        prerequisites: 'CS 216',
        status: 'considering',
        why: 'Fits the stated interest in AI.',
      },
    ],
    courses_not_in_catalog: [],
    topics: [{ title: 'CS electives', summary: 'Sample answer from the canned backend.', source: 'assistant' }],
    open_questions: ['When will CS 301 next be offered?'],
    notes: [
      'Seat counts and sections come from scraped data and may be out of date.',
      'Prerequisites listed here do not establish that the student is eligible for a course.',
      "Items under 'Student reported' are the student's own statements and have not been verified.",
    ],
  };
}
