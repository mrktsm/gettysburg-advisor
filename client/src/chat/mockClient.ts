import type { ChatClient, Message } from '../types';

/** Words per second the mock "types" at, roughly matching a real model's pace. */
const WORD_INTERVAL_MS = 38;

function replyTo(prompt: string) {
  const text = prompt.toLowerCase();

  if (/requirement|degree|major|graduat/.test(text)) {
    return 'I can help you map that out. Share your major, catalog year, and the courses you’ve completed or are currently taking. I’ll organize your completed, in-progress, and remaining requirements, then point out the courses that would keep you on track.';
  }
  if (/schedule|semester|workload|credit/.test(text)) {
    return 'Let’s build a balanced semester. Tell me which courses you’ve already completed, how many credits you want to take, and any time or workload preferences. I can suggest compatible courses, flag prerequisite conflicts, and lay the options out as a possible weekly schedule.';
  }
  if (/course|class|prereq|cart/.test(text)) {
    // Markdown, as a real reply comes back, so the renderer can be worked on
    // without a server: emphasis, a nested list, a heading, and a table.
    return `I can help you explore the best next courses.

**What I need from you:**
* The course or subject you’re considering
* Classes you’ve already completed
  * Including anything in progress this term

### What I’ll check
The prerequisite path, how each option fits your plan, and whether there are seats.

| Course | Seats | Meets |
|---|---|---|
| CS 216 | 2 | Mon / Wed 2:35 PM |
| CS 221 | 9 | Tue / Thu 10:00 AM |`;
  }
  return 'I can help with degree requirements, prerequisites, course recommendations, semester planning, and building a possible schedule or planning cart. Tell me what you’re trying to decide, and I’ll help you compare the next steps.';
}

export const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const onAbort = () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(signal.reason);
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });

/** A course code in the question, so the fake tool call names the same one. */
const codeIn = (text: string) => text.match(/\b([A-Za-z]{2,5})\s?-?\s?(\d{3})\b/);

/**
 * Stands in for the backend until VITE_API_URL is set: replies word by word,
 * after a pause that imitates the real model's thinking and tool calls, so the
 * activity line can be worked on without a server or an API key.
 */
export const mockClient: ChatClient = {
  async *stream(messages: Message[], signal: AbortSignal) {
    const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user');
    const question = lastUserMessage?.content ?? '';

    await wait(900, signal); // "Planning next moves": no tool chosen yet.

    const code = codeIn(question);
    if (code) {
      yield { type: 'tool', name: 'lookup_course', arguments: { code: `${code[1].toUpperCase()} ${code[2]}` } };
      await wait(1400, signal);
    }

    // Whitespace is kept exactly as it is, since markdown depends on it: joining
    // words with single spaces would flatten the indentation of a nested list.
    for (const piece of replyTo(question).split(/(\s+)/).filter(Boolean)) {
      if (!/^\s+$/.test(piece)) await wait(WORD_INTERVAL_MS, signal);
      yield { type: 'text', text: piece };
    }
  },
};
