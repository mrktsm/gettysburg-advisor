import type { Message, Turn } from '../types';

/** Pairs each user message with the assistant reply that follows it. */
export function groupIntoTurns(messages: Message[]): Turn[] {
  return messages.reduce<Turn[]>((turns, message) => {
    if (message.role === 'user') {
      turns.push({ user: message });
    } else if (turns.length > 0) {
      turns[turns.length - 1].assistant = message;
    }
    return turns;
  }, []);
}
