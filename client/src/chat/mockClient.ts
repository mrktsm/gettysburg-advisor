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
    return 'I can help you explore the best next courses. Share the course or subject you’re considering and any classes you’ve already completed. I’ll check the prerequisite path, explain how each option fits your academic plan, and help you build a planning cart for the semester.';
  }
  return 'I can help with degree requirements, prerequisites, course recommendations, semester planning, and building a possible schedule or planning cart. Tell me what you’re trying to decide, and I’ll help you compare the next steps.';
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      window.clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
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

    const words = replyTo(question).split(' ');
    for (const [index, word] of words.entries()) {
      await wait(WORD_INTERVAL_MS, signal);
      yield { type: 'text', text: index === 0 ? word : ` ${word}` };
    }
  },
};
