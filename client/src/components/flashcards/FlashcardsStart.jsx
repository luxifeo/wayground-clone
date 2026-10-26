import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Play, Clock, Calendar, Presentation, BrainCircuit, Layers } from 'lucide-react';
import { post } from '../../lib/api.js';
import { Spinner, Toggle, useToast } from '../ui.jsx';

const pad = (n) => String(n).padStart(2, '0');
const localInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const DAY = 86400000;

function Row({ title, sub, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div><div className="text-sm font-semibold text-slate-800">{title}</div>{sub && <div className="text-xs text-slate-500">{sub}</div>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Settings page before running a flashcard set live (teacher controls the cards) or assigning it. */
export default function FlashcardsStart({ quiz, kind }) {
  const nav = useNavigate();
  const toast = useToast();
  const { t } = useTranslation('flashcards');
  const homework = kind === 'homework';
  const [title, setTitle] = useState(quiz.title);
  const [deadline, setDeadline] = useState(localInput(new Date(Date.now() + 14 * DAY)));
  const [shuffleCards, setShuffleCards] = useState(true);
  const [recallQuiz, setRecallQuiz] = useState(true);
  const [anonymize, setAnonymize] = useState(false);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      const { session } = await post('/sessions', {
        quizId: quiz.id, kind: homework ? 'homework' : 'live', pace: homework ? 'student' : 'teacher',
        settings: homework ? { shuffleCards, recallQuiz } : { anonymize },
        title: homework ? title : undefined,
        deadline: homework && deadline ? new Date(deadline).toISOString() : undefined,
      });
      nav(homework ? `/admin/reports/${session.id}?assigned=1` : `/host/${session.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const action = homework ? t('common:actions.assign') : t('common:actions.start');

  return (
    <div className="min-h-full bg-white pb-16">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <button onClick={() => nav(-1)} title={t('common:actions.back')} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"><ChevronLeft className="h-4 w-4" /></button>
        <span className="font-semibold text-slate-500">{homework ? t('common:actions.assign') : t('common:session.live')}</span><span className="text-slate-300">|</span>
        <Layers className="h-4 w-4 text-violet-600" /><span className="truncate font-semibold">{quiz.title}</span>
        <span className="text-xs text-slate-500">• {t('count', { count: quiz.questions.length })}</span>
        <button onClick={start} disabled={busy} className="btn-primary ml-auto">{busy ? <Spinner className="h-4 w-4" /> : <Play className="h-4 w-4" />}{action}</button>
      </header>
      <div className="mx-auto max-w-xl px-4 pt-8">
        <div className="flex items-center gap-4 rounded-xl border border-sky-200 bg-sky-50 px-5 py-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sky-200 text-sky-700">{homework ? <BrainCircuit className="h-5 w-5" /> : <Presentation className="h-5 w-5" />}</span>
          <span className="text-sm font-semibold text-slate-700">{homework ? t('start.assignBanner') : t('start.liveBanner')}</span>
        </div>

        <h2 className="mt-8 text-lg font-bold">{t('start.setup')}</h2>
        {homework && (
          <div className="mt-3 space-y-3 rounded-xl border border-slate-200 p-4">
            <div><label className="label">{t('start.name')}</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="label flex items-center gap-1"><Calendar className="h-3.5 w-3.5" />{t('start.startTime')}</label><input className="input" disabled value={t('start.now')} /></div>
              <div><label className="label flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{t('start.endTime')}</label><input type="datetime-local" className="input" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">{t('start.endIn')}
              {[[1, 'day'], [7, 'week'], [14, 'twoWeeks']].map(([n, k]) => <button key={k} className="chip" onClick={() => setDeadline(localInput(new Date(Date.now() + n * DAY)))}>{t(`start.${k}`)}</button>)}
            </div>
          </div>
        )}
        <div className="mt-4 rounded-xl border border-slate-200 px-4 divide-y divide-slate-100">
          <div className="pt-4 font-semibold text-slate-500">{t('start.primary')}</div>
          {homework ? (
            <>
              <Row title={<span>{t('start.shuffle')} <span className="ml-1 rounded border border-brand-200 px-1 text-[10px] font-bold text-brand-500">{t('start.new')}</span></span>} sub={t('start.shuffleSub')}><Toggle checked={shuffleCards} onChange={setShuffleCards} /></Row>
              <Row title={t('start.recall')} sub={t('start.recallSub')}><Toggle checked={recallQuiz} onChange={setRecallQuiz} /></Row>
            </>
          ) : (
            <Row title={t('start.anonymize')} sub={t('start.anonymizeSub')}><Toggle checked={anonymize} onChange={setAnonymize} /></Row>
          )}
        </div>
        <button onClick={start} disabled={busy} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 py-3 font-bold hover:bg-slate-50">{busy ? <Spinner className="h-4 w-4" /> : <Play className="h-4 w-4" />}{action}</button>
      </div>
    </div>
  );
}
