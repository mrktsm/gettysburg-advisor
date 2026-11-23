import type { Ref } from 'react';
import { CornerDownRight } from 'lucide-react';
import { cn } from '../lib/utils';
import type { Turn } from '../types';
import type { Profile } from '../session/intake';
import { ActivityLine } from './ActivityLine';
import { StreamedText } from './StreamedText';
import { CourseRecommendations } from './CourseRecommendations';
import { PlanAddedNote } from './PlanAddedNote';
import { ProfileDisclosure } from './ProfileDisclosure';
import { UserMessage } from './UserMessage';
import { lastCourseTerm } from '../chat/courseLinks';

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
  /** Sends a follow-up question on the student's behalf, e.g. from a course row. */
  onAsk: (text: string) => void;
  onEdit: (id: string, text: string) => void;
  isStreaming: boolean;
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
export function ConversationTurn({ turn, activity, isLast, onAsk, onEdit, isStreaming, profileIncomplete, onCompleteProfile, onProfileSaved, ref }: ConversationTurnProps) {
  const courses = turn.assistant?.parts?.flatMap((part) => part.type === 'text' ? [] : part.courses) ?? [];
  let term = lastCourseTerm(turn.user.content) ?? turn.user.about?.term ?? courses[0]?.term;
  // Only disclose under the latest turn once actual reply content arrives.
  const hasReplyContent = Boolean(turn.assistant?.parts?.length);
  const showDisclosure = isLast && profileIncomplete && hasReplyContent && onCompleteProfile && onProfileSaved;
  return (
    <section ref={ref} className={cn('scroll-mt-20 pb-8', isLast && 'min-h-[calc(100vh-16rem)]')}>
      {turn.user.about && (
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
      <UserMessage content={turn.user.content} disabled={isStreaming} onEdit={(text) => onEdit(turn.user.id, text)} />

      {/* The reply in the order it streamed, so text can lead into a course list and follow it. */}
      {turn.assistant?.parts?.map((part, index) => {
        const initialTerm = term;
        if (part.type === 'text') term = lastCourseTerm(part.text) ?? term;
        else term = part.courses[0]?.term ?? term;
        return part.type === 'text' ? (
          <div key={index} className="mt-5">
            <StreamedText content={part.text} courses={courses} term={initialTerm} />
          </div>
        ) : part.type === 'plan' ? (
          <PlanAddedNote key={index} requestKey={`${turn.assistant?.id}:${index}`} courses={part.courses} />
        ) : (
          <CourseRecommendations key={index} courses={part.courses} onAsk={onAsk} />
        );
      })}

      {activity && (
        <div className="mt-5">
          <ActivityLine label={activity} />
        </div>
      )}

      {showDisclosure && <ProfileDisclosure onComplete={onCompleteProfile!} onProfileSaved={onProfileSaved!} />}
    </section>
  );
}
