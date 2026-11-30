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
import { lastCourseTerm } from '../chat/courseLinks';
import { PlannerNotice } from './PlannerNotice';
import { ActivityTree } from './ActivityTree';
import { isPlannerActivityTree } from '../chat/preview';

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
   * (used by the My Profile panel's close-triggered nudge) sends it exactly like any other
   * message, but hides its own user bubble — see `turn.user.silent` below. */
  onAsk: (text: string, options?: { silent?: boolean }) => void;
  onEdit: (id: string, text: string) => void;
  isStreaming: boolean;
  /** The one 'courses' part (by its `${assistant.id}:${index}` key) that should render the full
   * running recommendation list; every earlier one renders nothing, since its cards are already
   * included in the latest render (FR-45 — see `Conversation.tsx`'s own comment). */
  latestCourseCardKey: string | null;
  /** The full running recommendation list itself, for the part matching the key above. */
  allRecommendedCourses: CourseCardData[];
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
export function ConversationTurn({ turn, activity, isLast, onAsk, onEdit, isStreaming, latestCourseCardKey, allRecommendedCourses, profileIncomplete, onCompleteProfile, onProfileSaved, ref }: ConversationTurnProps) {
  const courses = turn.assistant?.parts?.flatMap((part) => 'courses' in part && part.type !== 'plan_removed' ? part.courses : []) ?? [];
  let term = lastCourseTerm(turn.user.content) ?? turn.user.about?.term ?? courses[0]?.term;
  // Only under the latest turn, and only once it has actual reply content —
  // never the instant streaming starts, before any parts exist yet.
  const trace = isPlannerActivityTree && turn.assistant?.activity?.steps.length ? turn.assistant.activity : undefined;
  const hasReplyContent = Boolean(turn.assistant?.parts?.length);
  const showDisclosure = isLast && profileIncomplete && hasReplyContent && onCompleteProfile && onProfileSaved;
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
      {/* A silent ask (the My Profile panel's close-triggered nudge) still goes to the model like
          any other message, but its own bubble is never shown. */}
      {!turn.user.silent && (
        <UserMessage content={turn.user.content} disabled={isStreaming} onEdit={(text) => onEdit(turn.user.id, text)} />
      )}

      {trace && <ActivityTree trace={trace} isRunning={isLast && isStreaming} cancelled={turn.assistant?.cancelled} />}

      {/* The reply in the order it streamed, so text can lead into a course list and follow it. */}
      {turn.assistant?.parts?.map((part, index) => {
        const initialTerm = term;
        if (part.type === 'text') term = lastCourseTerm(part.text) ?? term;
        else if ('courses' in part && part.type !== 'plan_removed') term = part.courses[0]?.term ?? term;
        return part.type === 'text' ? (
          <div key={index} className="mt-5">
            <StreamedText content={part.text} courses={courses} term={initialTerm} />
          </div>
        ) : part.type === 'plan_update' ? (
          trace ? null : <PlannerNotice key={index} text={part.text} />
        ) : part.type === 'plan' ? (
          <PlanAddedNote key={index} requestKey={`${turn.assistant?.id}:${index}`} courses={part.courses} />
        ) : part.type === 'plan_removed' ? (
          <PlanRemovedNote key={index} courses={part.courses} />
        ) : part.type === 'course_card' ? (
          <SingleCourseCard key={index} course={part.courses[0]} onAsk={onAsk} />
        ) : part.type === 'courses' ? (
          `${turn.assistant?.id}:${index}` === latestCourseCardKey && (
            <CourseRecommendations key={index} courses={allRecommendedCourses} onAsk={onAsk} />
          )
        ) : null;
      })}

      {activity && !trace && (
        <div className="mt-5">
          <ActivityLine label={activity} />
        </div>
      )}

      {showDisclosure && <ProfileDisclosure onComplete={onCompleteProfile!} onProfileSaved={onProfileSaved!} />}
    </section>
  );
}
