import { useTranslation } from 'react-i18next';
import { ClipboardCheck, Layers } from 'lucide-react';

export const isFlashcards = (quiz) => quiz?.kind === 'flashcards';

/** Front / back of a card, from a stored question (extra.back) or a player question (back). */
export function cardSides(q) {
  return {
    front: { text: q?.text || '', image: q?.image || null },
    back: { text: q?.back ?? q?.extra?.back ?? '', image: q?.backImage ?? q?.extra?.backImage ?? null },
  };
}

/** Activity type icon for lists: flashcards or assessment. */
export function KindIcon({ quiz, className = 'h-3.5 w-3.5' }) {
  return isFlashcards(quiz) ? <Layers className={`${className} text-violet-600`} /> : <ClipboardCheck className={`${className} text-green-600`} />;
}

/** "12 cards" for a flashcard set, "12 Qs" otherwise. */
export function useItemCount() {
  const { t } = useTranslation('flashcards');
  return (quiz, count = quiz?.question_count ?? quiz?.questions?.length ?? 0) => (isFlashcards(quiz) ? t('count', { count }) : t('common:count.qs', { count }));
}

const textSize = (s) => (s.length > 180 ? 'text-base sm:text-lg' : s.length > 70 ? 'text-lg sm:text-2xl' : 'text-2xl sm:text-4xl');

function Face({ side, className, hint, framed }) {
  return (
    <div className={`fc-face flex flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl px-6 pb-10 pt-6 text-center ${className}`}>
      {framed && <span className="pointer-events-none absolute inset-3 rounded-xl border border-current opacity-20" />}
      {side.image && <img src={side.image} alt="" className="max-h-[58%] max-w-full rounded-lg object-contain" />}
      {side.text && <div className={`max-h-full overflow-y-auto whitespace-pre-wrap break-words font-game font-bold leading-snug [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${textSize(side.text)}`}>{side.text}</div>}
      {hint && <div className="absolute inset-x-0 bottom-3 text-xs font-semibold opacity-60">{hint}</div>}
    </div>
  );
}

/**
 * A card that turns over in 3D.
 * theme: 'dark' (play screens), 'light' (editor preview) or 'violet' (projected host screen).
 */
export function FlashCard({ card, flipped, onFlip, className = 'h-72 sm:h-80', theme = 'dark', hint, backHint }) {
  const s = cardSides(card);
  const face = {
    dark: 'bg-neutral-950 text-white ring-1 ring-white/15 shadow-2xl',
    light: 'bg-white text-slate-800 ring-1 ring-slate-200 shadow-xl',
    violet: 'bg-[#5b0c5c] text-white ring-1 ring-white/25 shadow-2xl',
  }[theme];
  return (
    <div className={`fc-scene w-full ${className}`}>
      <div onClick={onFlip} className={`fc-inner ${flipped ? 'fc-flipped' : ''} ${onFlip ? 'cursor-pointer select-none' : ''}`}>
        <Face side={s.front} className={face} hint={hint} />
        <Face side={s.back} className={`fc-back ${face}`} hint={backHint ?? hint} framed />
      </div>
    </div>
  );
}

/** Small "⎵ Space" style key cap used in hints. */
export function Key({ children }) {
  return <kbd className="mx-0.5 inline-flex min-w-[1.5rem] items-center justify-center rounded border border-current px-1 font-sans text-[11px] font-bold">{children}</kbd>;
}
