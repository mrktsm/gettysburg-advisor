import type { Message } from '../types';
import type { CourseCardData } from '../types/course';
import type { PlanEntry, PlanOutcome } from '../chat/plan';

const PREFIX = 'advisorTab:';
const VERSION = 1;
const MAX_SERIALIZED_CHARS = 2_000_000;
const MAX_MESSAGES = 500;
const MAX_PLAN_ENTRIES = 200;
export type RetentionStatus = 'saved' | 'trimmed' | 'failed';
type Pending = { userId: string; replyId: string };
export type SavedChat = { messages: Message[]; pending: Pending | null; conversationId?: string; trimmed?: boolean };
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

function restoreCourse(card: CourseCardData): CourseCardData {
  const legacyId = /^\d+-/.test(card.id) && card.id.endsWith(`-${card.code}`);
  return { ...card, id: legacyId ? `${card.id}-${card.term}` : card.id, eligible: card.eligible ?? true };
}

function message(x: unknown): x is Message {
  return object(x) && typeof x.id === 'string' && x.id.length > 0
    && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string'
    && (x.cancelled === undefined || typeof x.cancelled === 'boolean') && optionalString(x.contextId)
    && (x.about === undefined || (object(x.about) && ['code', 'title', 'term'].every((k) => typeof (x.about as Record<string, unknown>)[k] === 'string')))
    && (x.parts === undefined || (Array.isArray(x.parts) && x.parts.every((p) => object(p)
      && (((p.type === 'text' || p.type === 'plan_update') && typeof p.text === 'string')
        || ((p.type === 'courses' || p.type === 'course_card' || p.type === 'plan') && Array.isArray(p.courses) && p.courses.every(course))
        || (p.type === 'plan_removed' && Array.isArray(p.courses) && p.courses.every((c) => object(c) && typeof c.id === 'string' && typeof c.code === 'string'))))));
}

function read<T>(kind: string, token: string | null, validate: (x: unknown) => x is T): T | null {
  if (!token) return null;
  try {
    const raw = sessionStorage.getItem(PREFIX + kind);
    if (!raw) return null;
    if (raw.length > MAX_SERIALIZED_CHARS) throw new Error('Oversized tab state');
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

function isChat(x: unknown): x is SavedChat {
  return object(x) && Array.isArray(x.messages) && x.messages.length <= MAX_MESSAGES && x.messages.every(message)
    && new Set(x.messages.map((m) => m.id)).size === x.messages.length
    && optionalString(x.conversationId) && (x.trimmed === undefined || typeof x.trimmed === 'boolean')
    && (x.pending === null || (object(x.pending) && typeof x.pending.userId === 'string' && typeof x.pending.replyId === 'string'));
}

function isPlan(x: unknown): x is SavedPlan {
  return object(x) && Array.isArray(x.entries) && x.entries.length <= MAX_PLAN_ENTRIES
    && x.entries.every((e) => object(e) && course(e.course) && typeof e.section === 'string' && (e.slot === 'week' || e.slot === 'alternative'))
    && (x.term === null || typeof x.term === 'string') && strings(x.applied)
    && object(x.outcomes) && Object.values(x.outcomes).every((o) => object(o) && strings(o.added) && strings(o.notAdded));
}

/** Drop an entire oldest turn, preserving the latest turn and latest completed checkpoint. */
function dropOldestTurn(chat: SavedChat): SavedChat | null {
  const messages = chat.messages;
  const next = messages.findIndex((m, i) => i > 0 && m.role === 'user');
  if (next < 0) return null;
  let checkpoint = -1;
  messages.forEach((m, i) => { if (m.role === 'assistant' && m.contextId && !m.cancelled) checkpoint = i; });
  // Don't remove the last usable checkpoint, or any part of an active request.
  if ((checkpoint >= 0 && checkpoint < next)
    || (chat.pending && messages.slice(0, next).some((m) => m.id === chat.pending!.userId || m.id === chat.pending!.replyId))) return null;
  return { ...chat, messages: messages.slice(next), trimmed: true };
}

/** Atomic replacements keep the last usable snapshot if a smaller retry also fails. */
export function saveTabState(kind: 'chat' | 'plan', token: string | null, data: SavedChat | SavedPlan): RetentionStatus {
  if (!token) return 'failed';
  let candidate = kind === 'chat'
    ? { ...(data as SavedChat), conversationId: (data as SavedChat).conversationId ?? (data as SavedChat).messages[0]?.id }
    : data;
  while (true) {
    try {
      const raw = JSON.stringify({ version: VERSION, token, data: candidate });
      const valid = kind === 'chat' ? isChat(candidate) : isPlan(candidate);
      if (!valid || raw.length > MAX_SERIALIZED_CHARS) {
        if (kind !== 'chat') return 'failed';
      } else {
        try {
          sessionStorage.setItem(PREFIX + kind, raw);
          return kind === 'chat' && (candidate as SavedChat).trimmed ? 'trimmed' : 'saved';
        } catch (error) {
          const quota = error instanceof DOMException && ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error.name);
          if (!quota || kind !== 'chat') return 'failed';
        }
      }
      const smaller = dropOldestTurn(candidate as SavedChat);
      if (!smaller) return 'failed';
      candidate = smaller;
    } catch {
      return 'failed';
    }
  }
}

export function clearTabState() {
  for (const kind of ['chat', 'plan']) {
    try { sessionStorage.removeItem(PREFIX + kind); } catch { /* Best effort. */ }
  }
}

export function loadChat(token: string | null): SavedChat | null {
  const saved = read<SavedChat>('chat', token, isChat);
  if (!saved) return null;
  const messages = saved.messages.map((m) => ({
    ...m,
    parts: m.parts?.map((part) => 'courses' in part && part.type !== 'plan_removed'
      ? { ...part, courses: part.courses.map(restoreCourse) } : part),
  }));
  if (!saved.pending) return { ...saved, messages };
  const { userId, replyId } = saved.pending;
  return { ...saved, pending: null, messages: messages.flatMap((m) => {
    if (m.id !== userId && m.id !== replyId) return [m];
    if (m.id === replyId && !m.content.trim() && !m.parts?.some((p) => 'courses' in p ? p.courses.length : p.text.trim())) return [];
    return [{ ...m, cancelled: true, contextId: undefined }];
  }) };
}

export function loadPlan(token: string | null): SavedPlan | null {
  const saved = read<SavedPlan>('plan', token, isPlan);
  return saved ? { ...saved, entries: saved.entries.map((entry) => ({ ...entry, course: restoreCourse(entry.course) })) } : null;
}
