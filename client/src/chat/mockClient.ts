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

/** Stands in for the backend until VITE_API_URL is set: replies word by word. */
export const mockClient: ChatClient = {
  async *stream(messages: Message[], signal: AbortSignal) {
    const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user');
    const words = replyTo(lastUserMessage?.content ?? '').split(' ');

    for (const [index, word] of words.entries()) {
      await wait(WORD_INTERVAL_MS, signal);
      yield index === 0 ? word : ` ${word}`;
    }
  },
};
