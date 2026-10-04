import type { Ref } from 'react';
import { cn } from '../lib/utils';
import type { Turn } from '../types';
import { StreamedText } from './StreamedText';

type ConversationTurnProps = {
  turn: Turn;
  /**
   * The newest turn is tall enough that its question can sit at the top of the view
   * while the reply streams in below. The number is what's left of the viewport once
   * the composer (pb-44) and the scroll margin (scroll-mt-20, which clears the title
   * bar and its fade) are taken out, so there is never more room than that: you can't
   * scroll past the last message.
   */
  isLast: boolean;
  ref?: Ref<HTMLElement>;
};

/** One exchange: the question as a bubble on the right, the reply in full width below it. */
export function ConversationTurn({ turn, isLast, ref }: ConversationTurnProps) {
  return (
    <section ref={ref} className={cn('scroll-mt-20 pb-8', isLast && 'min-h-[calc(100vh-16rem)]')}>
      <div className="flex justify-end">
        <div className="animate-rise-in max-w-[80%] break-words rounded-[1.5rem] bg-gburg-sand px-5 py-3 font-serif text-[21px] leading-[1.35] tracking-[-0.025em] text-gburg-ink [overflow-wrap:anywhere] md:text-[25px]">
          {turn.user.content}
        </div>
      </div>

      {turn.assistant && (
        <div className="mt-5">
          <StreamedText content={turn.assistant.content} />
        </div>
      )}
    </section>
  );
}
