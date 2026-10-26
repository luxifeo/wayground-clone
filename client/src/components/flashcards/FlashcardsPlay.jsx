import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, X, ArrowRight, ArrowLeft, Shuffle, Maximize, RotateCcw, BrainCircuit, AlertTriangle, Home } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { sfx } from '../../lib/sound.js';
import { Avatar, LogoMark, Spinner, Toggle } from '../ui.jsx';
import LanguageSwitcher from '../LanguageSwitcher.jsx';
import { FlashCard, Key, cardSides } from './FlashCard.jsx';

const shuffled = (a) => {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
};
const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());

function TopBar({ session, progress }) {
  const { t } = useTranslation('flashcards');
  return (
    <header className="flex items-center gap-2 px-3 py-2 sm:px-5">
      <LogoMark className="h-6 w-6" color="#fff" />
      {progress !== undefined && (
        <div className="mx-auto flex w-full max-w-sm items-center gap-2 rounded-lg bg-black/30 px-3 py-1.5 font-game text-xs font-bold text-white">
          <span className="w-9 text-right">{Math.round(progress)}%</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-emerald-400 transition-all duration-500" style={{ width: `${progress}%` }} /></div>
        </div>
      )}
      <LanguageSwitcher dark className={progress === undefined ? 'ml-auto' : ''} />
      <span className="rounded-lg bg-black/30 px-3 py-1 font-game text-sm font-bold text-white" title={t('play.code')}>{session.code.replace(/(\d{3})(\d{3})/, '$1 $2')}</span>
      <button onClick={fullscreen} title={t('play.fullscreen')} className="rounded-lg bg-black/30 p-1.5 text-white"><Maximize className="h-4 w-4" /></button>
    </header>
  );
}

/** Teacher-led: the card on screen follows the teacher, who flips it. */
function LiveCards({ data, state }) {
  const { t } = useTranslation('flashcards');
  const [note, setNote] = useState(false);
  const timer = useRef(null);
  const nudge = () => { setNote(true); clearTimeout(timer.current); timer.current = setTimeout(() => setNote(false), 2500); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const q = state.question;
  return (
    <div className="flex min-h-full flex-col game-bg">
      <TopBar session={data.session} />
      {!q ? <div className="grid flex-1 place-items-center font-game text-xl font-bold text-white">{t('play.getReady')}</div> : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 pb-16">
          <span className="rounded-full bg-black/30 px-4 py-1 font-game text-sm font-bold text-white">{t('play.position', { n: state.currentIndex + 1, total: state.total })}</span>
          <FlashCard key={q.id} card={q} flipped={!!state.flipped} onFlip={nudge} className="h-72 max-w-2xl sm:h-96" />
        </div>
      )}
      {note && <div className="fixed bottom-20 left-4 flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-xl animate-rise"><AlertTriangle className="h-4 w-4" />{t('play.waitTeacher')}</div>}
      <div className="fixed bottom-3 left-4 flex items-center gap-2 font-game font-bold text-white"><Avatar avatar={data.participant.avatar} name={data.participant.name} size={40} />{data.participant.name}</div>
    </div>
  );
}

/** Practice / Pre-read choice before a self-paced run. */
function Plan({ data, onGo }) {
  const { t } = useTranslation('flashcards');
  const [shuffle, setShuffle] = useState(data.session.settings.shuffleCards !== false);
  return (
    <div className="flex min-h-full flex-col game-bg">
      <TopBar session={data.session} />
      <div className="flex flex-1 items-center justify-center px-4 pb-10">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-black/40 text-white shadow-2xl">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
            <span className="truncate font-game font-bold">{data.session.title}</span>
            <span className="shrink-0 rounded-full bg-black/40 px-3 py-0.5 text-xs font-bold">{t('count', { count: data.questions.length })}</span>
          </div>
          <div className="p-5">
            <div className="mb-5 text-center font-game text-2xl font-bold">{t('play.plan')}</div>
            <div className="grid grid-cols-2 gap-3">
              {['practice', 'preread'].map((m) => (
                <button key={m} onClick={() => onGo(m, shuffle)} className="game-btn flex min-h-[9rem] flex-col items-center justify-center gap-1 bg-violet-500 px-3 text-white shadow-[0_5px_0_#5b21b6] hover:brightness-110">
                  <span className="text-2xl">{t(`play.${m}`)}</span>
                  <span className="text-xs font-semibold text-white/80">{t(`play.${m}Sub`)}</span>
                </button>
              ))}
            </div>
            <label className="mt-5 flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-4 py-3 font-semibold">
              <Shuffle className="h-4 w-4" /><span className="flex-1">{t('play.shuffle')}</span><Toggle checked={shuffle} onChange={setShuffle} />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Self-paced run. Practice: cards marked "I'm learning" come back until known. Pre-read: just read through. */
function Study({ token, data, mode, order, initialKnown, initialLearning, onDone }) {
  const { t } = useTranslation('flashcards');
  const byId = useMemo(() => new Map(data.questions.map((q) => [q.id, q])), [data.questions]);
  const [queue, setQueue] = useState(() => order.filter((id) => !initialKnown.has(id)));
  const [known, setKnown] = useState(initialKnown);
  const [learning, setLearning] = useState(initialLearning);
  const [pos, setPos] = useState(0); // pre-read position
  const [flipped, setFlipped] = useState(false);
  const [step, setStep] = useState(0); // remounts the card so a new one never shows its back
  const [err, setErr] = useState('');
  const sent = useRef(new Set(data.answered.map((a) => a.question_id)));
  const started = useRef(Date.now());
  const total = order.length;
  const practice = mode === 'practice';
  const currentId = practice ? queue[0] : order[pos];
  const card = byId.get(currentId);

  const record = useCallback((id, answer) => {
    if (sent.current.has(id)) return;
    sent.current.add(id);
    api(`/play/${token}/answer`, { method: 'POST', body: { questionId: id, answer, timeMs: Date.now() - started.current } })
      .catch((e) => { if (e.status !== 409) setErr(e.message); });
  }, [token]);

  const finish = useCallback(async () => {
    await api(`/play/${token}/finish`, { method: 'POST', body: {} }).catch(() => {});
    onDone();
  }, [token, onDone]);

  const next = (fn) => { setFlipped(false); setStep((s) => s + 1); started.current = Date.now(); fn(); };

  const rate = useCallback((knows) => {
    if (!currentId || !flipped) return;
    record(currentId, knows ? 'know' : 'learning');
    if (knows) { sfx.correct?.(); } else setLearning((l) => new Set(l).add(currentId));
    const rest = knows ? queue.slice(1) : [...queue.slice(1), currentId];
    if (knows) setKnown((k) => new Set(k).add(currentId));
    if (!rest.length) { finish(); return; }
    next(() => setQueue(rest));
  }, [currentId, flipped, queue, record, finish]);

  const move = useCallback((d) => {
    if (d > 0) {
      record(currentId, 'seen');
      if (pos >= total - 1) { finish(); return; }
    }
    if (pos + d < 0) return;
    next(() => setPos((p) => p + d));
  }, [currentId, pos, total, record, finish]);

  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === ' ') { e.preventDefault(); setFlipped((f) => !f); }
      if (practice && flipped && e.key === 'ArrowLeft') rate(false);
      if (practice && flipped && e.key === 'ArrowRight') rate(true);
      if (!practice && e.key === 'ArrowRight') move(1);
      if (!practice && e.key === 'ArrowLeft') move(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [practice, flipped, rate, move]);

  if (!card) return <div className="grid min-h-full place-items-center game-bg"><Spinner className="h-10 w-10 text-white" /></div>;
  const progress = practice ? (known.size / total) * 100 : (pos / total) * 100;
  return (
    <div className="flex min-h-full flex-col game-bg">
      <TopBar session={data.session} progress={progress} />
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 pb-24">
        {practice ? (
          <div className="flex w-full max-w-2xl items-center justify-between rounded-full bg-black/30 px-4 py-1.5 font-game text-sm font-bold text-white">
            <span className="flex items-center gap-2"><span className="grid h-6 min-w-[1.5rem] place-items-center rounded-full bg-orange-500 px-1 text-xs">{learning.size}</span>{t('play.learning')}</span>
            <span>{t('play.position', { n: Math.min(total, known.size + 1), total })}</span>
            <span className="flex items-center gap-2">{t('play.know')}<span className="grid h-6 min-w-[1.5rem] place-items-center rounded-full bg-emerald-500 px-1 text-xs">{known.size}</span></span>
          </div>
        ) : <span className="rounded-full bg-black/30 px-4 py-1 font-game text-sm font-bold text-white">{t('play.position', { n: pos + 1, total })}</span>}
        <div key={step} className="w-full max-w-2xl animate-rise">
          <FlashCard
            card={card} flipped={flipped} onFlip={() => setFlipped(!flipped)} className="h-72 sm:h-96"
            hint={<span>{t('play.clickOr.0')}<Key>Space</Key>{t('play.clickOr.1')}</span>}
            backHint={practice ? <span>{t('play.rateHint.0')}<Key>←</Key>{t('play.rateHint.1')}<Key>→</Key>{t('play.rateHint.2')}</span> : undefined}
          />
        </div>
        {practice ? (
          <div className={`flex gap-3 transition ${flipped ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
            <button onClick={() => rate(false)} className="game-btn flex items-center gap-2 border-2 border-orange-400 bg-black/50 px-6 py-2.5 text-white hover:bg-black/70"><X className="h-4 w-4" />{t('play.learning')}</button>
            <button onClick={() => rate(true)} className="game-btn flex items-center gap-2 border-2 border-emerald-400 bg-black/50 px-6 py-2.5 text-white hover:bg-black/70">{t('play.know')}<Check className="h-4 w-4" /></button>
          </div>
        ) : (
          <div className="flex gap-3">
            <button disabled={pos === 0} onClick={() => move(-1)} title={t('previous')} className="game-btn grid h-11 w-11 place-items-center bg-black/40 text-white disabled:opacity-30"><ArrowLeft className="h-5 w-5" /></button>
            <button onClick={() => move(1)} title={t('next')} className="game-btn grid h-11 w-11 place-items-center bg-white text-slate-800"><ArrowRight className="h-5 w-5" /></button>
          </div>
        )}
        {err && <div className="rounded-lg bg-red-500 px-4 py-2 text-sm text-white">{err}</div>}
      </div>
      <div className="fixed bottom-3 left-4 flex items-center gap-2 font-game font-bold text-white"><Avatar avatar={data.participant.avatar} name={data.participant.name} size={40} />{data.participant.name}</div>
    </div>
  );
}

/** Recall check after practice: pick the back that belongs to each front. */
function RecallQuiz({ cards, onClose }) {
  const { t } = useTranslation('flashcards');
  const items = useMemo(() => {
    const pool = cards.filter((c) => cardSides(c).back.text || cardSides(c).back.image);
    return shuffled(pool).slice(0, 10).map((c) => {
      const key = (x) => cardSides(x).back.text.trim().toLowerCase() || cardSides(x).back.image;
      const others = shuffled(pool.filter((o) => o.id !== c.id && key(o) !== key(c)));
      const seen = new Set([key(c)]);
      const wrong = others.filter((o) => (seen.has(key(o)) ? false : seen.add(key(o)))).slice(0, 3);
      return { card: c, options: shuffled([c, ...wrong]) };
    });
  }, [cards]);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState(null);
  const [score, setScore] = useState(0);
  if (i >= items.length) {
    return (
      <div className="game-panel flex flex-col items-center gap-3 p-6 text-center text-white">
        <BrainCircuit className="h-10 w-10 text-violet-300" />
        <div className="font-game text-2xl font-bold">{t('recall.result', { score, total: items.length })}</div>
        <div className="text-sm text-white/70">{t(score === items.length ? 'recall.perfect' : 'recall.keepGoing')}</div>
        <button onClick={onClose} className="mt-2 rounded-xl bg-white px-5 py-2 font-game font-bold text-slate-800">{t('recall.back')}</button>
      </div>
    );
  }
  const it = items[i];
  const front = cardSides(it.card).front;
  const pick = (o) => {
    if (picked) return;
    setPicked(o.id);
    if (o.id === it.card.id) { setScore((s) => s + 1); sfx.correct?.(); } else sfx.wrong?.();
  };
  return (
    <div className="game-panel p-5 text-white">
      <div className="mb-3 flex items-center justify-between text-sm font-bold"><span className="flex items-center gap-1.5"><BrainCircuit className="h-4 w-4" />{t('recall.title')}</span><span>{i + 1}/{items.length}</span></div>
      <div className="mb-4 flex flex-col items-center gap-2 rounded-xl bg-black/40 p-5 text-center">
        {front.image && <img src={front.image} alt="" className="max-h-32 rounded-lg" />}
        <div className="font-game text-2xl font-bold">{front.text}</div>
        <div className="text-xs text-white/60">{t('recall.question')}</div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {it.options.map((o, k) => {
          const b = cardSides(o).back;
          const right = o.id === it.card.id;
          const state = !picked ? '' : right ? 'ring-4 ring-emerald-400' : picked === o.id ? 'opacity-60 ring-4 ring-red-400' : 'opacity-40';
          return (
            <button key={o.id} onClick={() => pick(o)} className={`opt-${k % 4} flex min-h-[4.5rem] flex-col items-center justify-center gap-1 rounded-xl p-3 text-center font-semibold text-white transition ${state}`}>
              {b.image && <img src={b.image} alt="" className="max-h-16 rounded" />}{b.text}
            </button>
          );
        })}
      </div>
      {picked && <div className="mt-4 flex justify-end"><button onClick={() => { setI(i + 1); setPicked(null); }} className="flex items-center gap-1 rounded-xl bg-white px-5 py-2 font-game font-bold text-slate-800">{t('next')}<ArrowRight className="h-4 w-4" /></button></div>}
    </div>
  );
}

/** End of a run: confidence for practice, "all done" for pre-reading and live sessions. */
function FlashcardsSummary({ token, data, onAgain }) {
  const { t } = useTranslation('flashcards');
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [recall, setRecall] = useState(false);
  useEffect(() => { api(`/play/${token}/summary`).then(setD).catch(() => {}); }, [token]);
  if (!d) return <div className="grid min-h-full place-items-center game-bg"><Spinner className="h-10 w-10 text-white" /></div>;
  const { correct, incorrect } = d.stats;
  const rated = correct + incorrect;
  const total = d.session.total;
  const confidence = rated ? Math.round((correct / rated) * 100) : 0;
  const again = async () => {
    setBusy(true);
    try {
      const r = await api(`/play/${token}/again`, { method: 'POST', body: {} });
      localStorage.setItem(`wg_play_${d.session.code}`, JSON.stringify({ token: r.token, name: d.participant.name }));
      onAgain(r.token);
    } catch { setBusy(false); }
  };
  const C = 2 * Math.PI * 52;
  const canRecall = rated > 0 && d.session.settings.recallQuiz && data.questions.length >= 2;
  return (
    <div className="min-h-full game-bg px-4 pb-12 pt-6">
      <div className="mx-auto mb-3 flex max-w-md justify-end"><LanguageSwitcher dark /></div>
      <div className="mx-auto max-w-md space-y-4">
        <div className="game-panel flex items-center gap-4 p-4 text-white">
          <div className="min-w-0 flex-1"><div className="truncate font-game text-lg font-bold">{d.participant.name}</div><div className="truncate text-sm text-white/70">{d.session.title}</div></div>
          <Avatar avatar={d.participant.avatar} name={d.participant.name} size={56} />
        </div>
        {recall ? <RecallQuiz cards={data.questions} onClose={() => setRecall(false)} /> : (
          <div className="game-panel flex flex-col items-center gap-3 p-6 text-center text-white">
            {rated > 0 ? (
              <>
                <div className="relative h-36 w-36">
                  <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                    <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="12" />
                    <circle cx="60" cy="60" r="52" fill="none" stroke="#f97316" strokeWidth="12" strokeDasharray={`${C} ${C}`} />
                    <circle cx="60" cy="60" r="52" fill="none" stroke="#10b981" strokeWidth="12" strokeDasharray={`${(confidence / 100) * C} ${C}`} />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-xs text-white/70">{t('summary.confidence')}</span><span className="font-game text-3xl font-bold">{confidence}%</span></div>
                </div>
                <div className="font-game text-xl font-bold">{t(confidence >= 90 ? 'summary.impressive' : confidence >= 60 ? 'summary.nice' : 'summary.keepPracticing')}</div>
                <div className="text-white/80">{t('summary.learnt', { count: total })}</div>
                <div className="flex gap-2 text-xs font-semibold">
                  <span className="rounded-md bg-emerald-500/20 px-2 py-1 text-emerald-300">{t('summary.knewFirst', { count: correct })}</span>
                  {incorrect > 0 && <span className="rounded-md bg-orange-500/20 px-2 py-1 text-orange-300">{t('summary.practiced', { count: incorrect })}</span>}
                </div>
              </>
            ) : (
              <>
                <span className="grid h-14 w-14 place-items-center rounded-full bg-emerald-500"><Check className="h-8 w-8" /></span>
                <div className="font-game text-2xl font-bold">{t('summary.allDone')}</div>
                <div className="text-white/80">{t('summary.studied', { count: total })}</div>
              </>
            )}
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {canRecall && <button onClick={() => setRecall(true)} className="flex items-center gap-1.5 rounded-xl bg-violet-500 px-4 py-2 font-game font-bold text-white hover:brightness-110"><BrainCircuit className="h-4 w-4" />{t('recall.start')}</button>}
              {d.canPlayAgain && <button onClick={again} disabled={busy} className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 font-game font-bold text-slate-800">{busy ? <Spinner className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}{t('summary.restart')}</button>}
              {!d.canPlayAgain && <Link to="/join" className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 font-game font-bold text-slate-800"><Home className="h-4 w-4" />{t('summary.joinAnother')}</Link>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function FlashcardsPlay({ token, data, state, onAgain }) {
  const s = data.session;
  const answered = data.answered || [];
  const resumed = answered.length > 0 && !data.participant.finished;
  const [done, setDone] = useState(!!data.participant.finished);
  const [run, setRun] = useState(() => {
    if (!resumed) return null;
    const mode = answered.some((a) => a.status === 'ungraded') ? 'preread' : 'practice';
    return { mode, order: data.questions.map((q) => q.id) };
  });
  const onDone = useCallback(() => setDone(true), []);

  if (s.pace === 'teacher') {
    if (state.status === 'ended') return <FlashcardsSummary token={token} data={data} onAgain={onAgain} />;
    return <LiveCards data={data} state={state} />;
  }
  if (done || state.status === 'ended') return <FlashcardsSummary token={token} data={data} onAgain={onAgain} />;
  if (!data.questions.length) return <div className="grid min-h-full place-items-center game-bg"><Spinner className="h-10 w-10 text-white" /></div>;
  if (!run) {
    return <Plan data={data} onGo={(mode, shuffle) => { sfx.start?.(); setRun({ mode, order: (shuffle ? shuffled : (x) => x)(data.questions.map((q) => q.id)) }); }} />;
  }
  const status = new Map(answered.map((a) => [a.question_id, a.status]));
  return (
    <Study
      token={token} data={data} mode={run.mode} order={run.order} onDone={onDone}
      initialKnown={new Set(run.mode === 'practice' ? [...status].filter(([, st]) => st === 'correct').map(([id]) => id) : [])}
      initialLearning={new Set([...status].filter(([, st]) => st === 'incorrect').map(([id]) => id))}
    />
  );
}
