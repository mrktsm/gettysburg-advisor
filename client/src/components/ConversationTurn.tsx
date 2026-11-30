import type { Ref } from 'react';
import { CornerDownRight } from 'lucide-react';
import { cn } from '../lib/utils';
import type { Turn } from '../types';
import type { Profile } from '../session/intake';
import { ActivityLine } from './ActivityLine';
import { StreamedText } from './StreamedText';
import { CourseRecommendations } from './CourseRecommendations';
import { ProfileDisclosure } from './ProfileDisclosure';
import { PlannerNotice } from './PlannerNotice';
import { ActivityTree } from './ActivityTree';
import { isPlannerActivityTree } from '../chat/preview';

type ConversationTurnProps = {
  turn: Turn;
  /** What the assistant is doing: before the reply starts, or while it pauses for a tool. */
  activity?: string | null;
  isStreaming?: boolean;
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
export function ConversationTurn({ turn, activity, isStreaming = false, isLast, onAsk, profileIncomplete, onCompleteProfile, onProfileSaved, ref }: ConversationTurnProps) {
  // Only under the latest turn, and only once it has actual reply content —
  // never the instant streaming starts, before any parts exist yet.
  const trace = isPlannerActivityTree && turn.assistant?.activity?.steps.length ? turn.assistant.activity : undefined;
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
      <div className="flex justify-end">
        {/* DM Sans keeps student messages distinct from the serif advisor reply. */}
        <div className="animate-rise-in max-w-[80%] break-words rounded-[32px] bg-gburg-blue/[0.05] px-5 py-3.5 font-ui text-[17px] leading-[1.45] tracking-[-0.01em] text-gburg-ink [overflow-wrap:anywhere] md:text-[18px]">
          {turn.user.content}
        </div>
      </div>

      {trace && <ActivityTree trace={trace} isRunning={isStreaming} cancelled={turn.assistant?.cancelled} />}

      {/* The reply in the order it streamed, so text can lead into a course list and follow it. */}
      {turn.assistant?.parts?.map((part, index) =>
        part.type === 'text' ? (
          <div key={index} className="mt-5">
            <StreamedText content={part.text} />
          </div>
        ) : part.type === 'plan_update' ? (
          trace ? null : <PlannerNotice key={index} text={part.text} />
        ) : (
          <CourseRecommendations key={index} courses={part.courses} onAsk={onAsk} />
        ),
      )}

      {activity && !trace && (
        <div className="mt-5">
          <ActivityLine label={activity} />
        </div>
      )}

      {showDisclosure && <ProfileDisclosure onComplete={onCompleteProfile!} onProfileSaved={onProfileSaved!} />}
    </section>
  );
}
