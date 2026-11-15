import type { Ref } from 'react';
import { CornerDownRight } from 'lucide-react';
import { cn } from '../lib/utils';
import type { Turn } from '../types';
import type { CourseCardData } from '../types/course';
import type { Profile } from '../session/intake';
import { ActivityLine } from './ActivityLine';
import { StreamedText } from './StreamedText';
import { CourseRecommendations } from './CourseRecommendations';
import { SingleCourseCard } from './SingleCourseCard';
import { PlanAddedNote } from './PlanAddedNote';
import { PlanRemovedNote } from './PlanRemovedNote';
import { ProfileDisclosure } from './ProfileDisclosure';
import { UserMessage } from './UserMessage';

type ConversationTurnProps = {
  turn: Turn;
  /** What the assistant is doing: before the reply starts, or while it pauses for a tool. */
  activity?: string | null;
  /**
   * The newest turn is tall enough that its question can sit at the top of the view
   * while the reply streams in below. The number is what's left of the viewport once
   * the composer (pb-44) and the scroll margin (scroll-mt-20, which clears the title
   * bar and its fade) are taken out, so there is never more room than that: you can't
   * scroll past the last message.
   */
  isLast: boolean;
  /** Sends a follow-up question on the student's behalf, e.g. from a course row. `silent`
   * (used by "Suggest more courses") sends it exactly like any other message, but hides
   * its own user bubble — see `turn.user.silent` below. */
  onAsk: (text: string, options?: { silent?: boolean; moreCourses?: boolean }) => void;
  onEdit: (id: string, text: string) => void;
  isStreaming: boolean;
  /** The one 'courses' part (by its `${assistant.id}:${index}` key) that should render the full
   * running recommendation list; every earlier one renders nothing, since its cards are already
   * included in the latest render (FR-45 — see `Conversation.tsx`'s own comment). */
  latestCourseCardKey: string | null;
  /** The full running recommendation list itself, for the part matching the key above. */
  allRecommendedCourses: CourseCardData[];
  /** True while a "Suggest more courses" request is in flight, wherever this
   * turn is — passed to every turn (not just the last) because the list this
   * applies to usually belongs to an earlier turn than the one currently
   * streaming. Also suppresses this turn's own `ActivityLine`, since the
   * loading list's own spinner replaces it for this one request. */
  loadingMoreCourses?: boolean;
  /** True whenever this session has no saved profile yet — shows the
   * disclosure + "Complete your profile" action under the latest turn. */
  profileIncomplete?: boolean;
  onCompleteProfile?: () => void;
  /** Forwarded straight to `ProfileDisclosure`'s own upload button — see
   * `Conversation.tsx`'s own prop of the same name. */
  onProfileSaved?: (profile: Profile) => void;
  ref?: Ref<HTMLElement>;
};

/** One exchange: the question as a bubble on the right, the reply in full width below it. */
export function ConversationTurn({ turn, activity, isLast, onAsk, onEdit, isStreaming, latestCourseCardKey, allRecommendedCourses, loadingMoreCourses, profileIncomplete, onCompleteProfile, onProfileSaved, ref }: ConversationTurnProps) {
  // Only under the latest turn, and only once it has actual reply content —
  // never the instant streaming starts, before any parts exist yet.
  const hasReplyContent = Boolean(turn.assistant?.parts?.length);
  const showDisclosure = isLast && profileIncomplete && hasReplyContent && onCompleteProfile && onProfileSaved;
  // "Suggest more courses" (FR-47 amendment): stay entirely inside the scrollable list — no
  // separate lead-in/trailing text — as long as the reply actually has more cards to append.
  // Suppressed while still streaming too (isLast && loadingMoreCourses), so a lead-in sentence
  // that arrives before the cards do never flashes on screen only to vanish once they land. A
  // reply with no cards at all (genuinely nothing further to suggest) still shows its text
  // normally — that is the one case meant to produce a message.
  const hasCoursesInReply = Boolean(turn.assistant?.parts?.some((part) => part.type === 'courses'));
  const hideMoreCoursesText = Boolean(turn.user.moreCourses) && (hasCoursesInReply || (isLast && loadingMoreCourses));
  return (
    <section ref={ref} className={cn('scroll-mt-20 pb-8', isLast && 'min-h-[calc(100vh-16rem)]')}>
      {!turn.user.silent && turn.user.about && (
        <div className="flex justify-end">
          <p className="course-chip message-chip animate-rise-in">
            <CornerDownRight aria-hidden="true" />
            <span className="truncate">
              <span className="sr-only">About </span>
              <strong>{turn.user.about.code}</strong> · {turn.user.about.title}
            </span>
          </p>
        </div>
      )}
      {/* A silent ask (e.g. "Suggest more courses") still goes to the model like any other
          message, but its own bubble is never shown — the growing card list below is the
          only visible sign anything happened, not a new question appearing to have been asked. */}
      {!turn.user.silent && (
        <UserMessage content={turn.user.content} disabled={isStreaming} onEdit={(text) => onEdit(turn.user.id, text)} />
      )}

      {/* The reply in the order it streamed, so text can lead into a course list and follow it. */}
      {turn.assistant?.parts?.map((part, index) =>
        part.type === 'text' ? (
          hideMoreCoursesText ? null : (
            <div key={index} className="mt-5">
              <StreamedText content={part.text} />
            </div>
          )
        ) : part.type === 'plan' ? (
          <PlanAddedNote key={index} requestKey={`${turn.assistant?.id}:${index}`} courses={part.courses} />
        ) : part.type === 'plan_removed' ? (
          <PlanRemovedNote key={index} courses={part.courses} />
        ) : part.type === 'course_card' ? (
          <SingleCourseCard key={index} course={part.courses[0]} onAsk={onAsk} />
        ) : part.type === 'courses' ? (
          `${turn.assistant?.id}:${index}` === latestCourseCardKey && (
            <CourseRecommendations key={index} courses={allRecommendedCourses} onAsk={onAsk} loading={loadingMoreCourses} />
          )
        ) : null,
      )}

      {activity && !loadingMoreCourses && (
        <div className="mt-5">
          <ActivityLine label={activity} />
        </div>
      )}

      {showDisclosure && <ProfileDisclosure onComplete={onCompleteProfile!} onProfileSaved={onProfileSaved!} />}
    </section>
  );
}
