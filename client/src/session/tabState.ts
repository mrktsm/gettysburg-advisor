import type { Message } from '../types';
import type { CourseCardData } from '../types/course';
import type { PlanEntry, PlanOutcome } from '../chat/plan';

const PREFIX = 'advisorTab:';
const VERSION = 1;
const MAX_BYTES = 2_000_000;
type Pending = { userId: string; replyId: string };
export type SavedChat = { messages: Message[]; pending: Pending | null };
export type SavedPlan = { entries: PlanEntry[]; term: string | null; applied: string[]; outcomes: Record<string, PlanOutcome> };

const object = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');
const optionalString = (x: unknown) => x === undefined || typeof x === 'string';

function course(x: unknown): x is CourseCardData {
  return object(x) && ['id', 'code', 'title', 'term', 'summary', 'description', 'prerequisites'].every((k) => typeof x[k] === 'string')
    && typeof x.credits === 'number' && Number.isFinite(x.credits)
    && optionalString(x.reason) && optionalString(x.restrictions)
    && (x.tag === undefined || ['Major', 'Minor', 'Gen ed', 'Elective'].includes(String(x.tag)))
    && (x.curriculum === undefined || strings(x.curriculum))
    && Array.isArray(x.sections) && x.sections.every((s) => object(s)
      && ['name', 'instructor', 'schedule', 'location'].every((k) => typeof s[k] === 'string')
      && typeof s.seats === 'number' && Number.isFinite(s.seats)
      && typeof s.capacity === 'number' && Number.isFinite(s.capacity) && optionalString(s.notes));
}

function message(x: unknown): x is Message {
  return object(x) && typeof x.id === 'string' && x.id.length > 0
    && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string'
    && (x.cancelled === undefined || typeof x.cancelled === 'boolean') && optionalString(x.contextId)
    && (x.about === undefined || (object(x.about) && ['code', 'title', 'term'].every((k) => typeof (x.about as Record<string, unknown>)[k] === 'string')))
    && (x.parts === undefined || (Array.isArray(x.parts) && x.parts.every((p) => object(p)
      && ((p.type === 'text' && typeof p.text === 'string')
        || ((p.type === 'courses' || p.type === 'plan') && Array.isArray(p.courses) && p.courses.every(course))))));
}

function read<T>(kind: string, token: string | null, validate: (x: unknown) => x is T): T | null {
  if (!token) return null;
  try {
    const raw = sessionStorage.getItem(PREFIX + kind);
    if (!raw) return null;
    if (raw.length > MAX_BYTES) throw new Error('Oversized tab state');
    const saved: unknown = JSON.parse(raw);
    if (!object(saved) || saved.version !== VERSION || saved.token !== token || !validate(saved.data)) {
      throw new Error('Invalid or different-session tab state');
    }
    return saved.data;
  } catch {
    try { sessionStorage.removeItem(PREFIX + kind); } catch { /* Storage may be disabled. */ }
    return null;
  }
}

export function saveTabState(kind: 'chat' | 'plan', token: string | null, data: SavedChat | SavedPlan) {
  if (!token) return;
  try {
    const raw = JSON.stringify({ version: VERSION, token, data });
    if (raw.length > MAX_BYTES) throw new Error('Oversized tab state');
    sessionStorage.setItem(PREFIX + kind, raw);
  } catch {
    // Avoid restoring a stale snapshot after a quota/write failure. Live state still works.
    try { sessionStorage.removeItem(PREFIX + kind); } catch { /* Best effort. */ }
  }
}

export function clearTabState() {
  for (const kind of ['chat', 'plan']) {
    try { sessionStorage.removeItem(PREFIX + kind); } catch { /* Best effort. */ }
  }
}

export function loadChat(token: string | null): SavedChat | null {
  const saved = read<SavedChat>('chat', token, (x): x is SavedChat => object(x)
    && Array.isArray(x.messages) && x.messages.length <= 500 && x.messages.every(message)
    && new Set(x.messages.map((m) => m.id)).size === x.messages.length
    && (x.pending === null || (object(x.pending) && typeof x.pending.userId === 'string' && typeof x.pending.replyId === 'string')));
  if (!saved?.pending) return saved;
  const { userId, replyId } = saved.pending;
  return { pending: null, messages: saved.messages.flatMap((m) => {
    if (m.id !== userId && m.id !== replyId) return [m];
    if (m.id === replyId && !m.content.trim() && !m.parts?.some((p) => p.type === 'text' ? p.text.trim() : p.courses.length)) return [];
    return [{ ...m, cancelled: true, contextId: undefined }];
  }) };
}

export function loadPlan(token: string | null): SavedPlan | null {
  return read<SavedPlan>('plan', token, (x): x is SavedPlan => object(x)
    && Array.isArray(x.entries) && x.entries.length <= 200
    && x.entries.every((e) => object(e) && course(e.course) && typeof e.section === 'string' && (e.slot === 'week' || e.slot === 'alternative'))
    && (x.term === null || typeof x.term === 'string') && strings(x.applied)
    && object(x.outcomes) && Object.values(x.outcomes).every((o) => object(o) && strings(o.added) && strings(o.notAdded)));
}
