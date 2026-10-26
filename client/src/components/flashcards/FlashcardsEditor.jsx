import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Settings, Play, Rocket, Plus, Sparkles, Copy, Trash2, Pencil, GripVertical, Languages, Eye, ArrowLeftRight,
  ImagePlus, Search, X, Layers, Save, ChevronLeft, ChevronRight, Wand2,
} from 'lucide-react';
import { api, post, put, del } from '../../lib/api.js';
import { LANGUAGES } from '../../lib/constants.js';
import { Modal, Select, Spinner, useToast } from '../ui.jsx';
import { useUpload } from '../editor/bodies.jsx';
import ImageSearchModal from '../ImageSearchModal.jsx';
import { SettingsModal } from '../../pages/admin/QuizEditor.jsx';
import { FlashCard, Key, cardSides } from './FlashCard.jsx';
import { languageLabel } from '../../i18n/index.js';

const QUICK_LANGS = ['English', 'Vietnamese', 'Spanish', 'French', 'Portuguese', 'Indonesian', 'Thai'];

/** Front or back square of the card editor. */
function SideBox({ label, side, onChange, active, onFocus }) {
  const { t } = useTranslation('flashcards');
  const { pick, busy } = useUpload();
  const [search, setSearch] = useState(false);
  return (
    <div className="flex w-full max-w-[340px] flex-col items-center gap-2">
      <div className="text-sm font-semibold text-slate-600">{label}</div>
      <div className={`relative flex aspect-square w-full flex-col rounded-xl bg-[#4a1942] p-3 shadow-lg transition ${active ? 'ring-4 ring-violet-300' : ''}`}>
        <div className="flex gap-1.5">
          <button type="button" title={t('editor.uploadImage')} onClick={async () => { const url = await pick(); if (url) onChange({ ...side, image: url }); }} className="grid h-8 w-8 place-items-center rounded-md bg-white/15 text-white hover:bg-white/25">{busy ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}</button>
          <button type="button" title={t('editor.searchImage')} onClick={() => setSearch(true)} className="grid h-8 w-8 place-items-center rounded-md bg-white/15 text-white hover:bg-white/25"><Search className="h-4 w-4" /></button>
        </div>
        <div className={`mt-2 flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-lg p-2 ${active ? 'bg-black/30' : ''}`}>
          {side.image && (
            <div className="relative max-h-[45%]">
              <img src={side.image} alt="" className="max-h-full max-w-full rounded-lg object-contain" style={{ maxHeight: 130 }} />
              <button type="button" title={t('editor.removeImage')} onClick={() => onChange({ ...side, image: null })} className="absolute -right-2 -top-2 rounded-full bg-black/70 p-1 text-white"><X className="h-3 w-3" /></button>
            </div>
          )}
          <textarea
            value={side.text} onFocus={onFocus} onChange={(e) => onChange({ ...side, text: e.target.value })} placeholder={t('editor.typeHere')} maxLength={1000}
            rows={Math.min(side.image ? 3 : 7, Math.max(1, Math.ceil(side.text.length / 24) + (side.text.match(/\n/g) || []).length))}
            className="max-h-full w-full resize-none bg-transparent text-center font-game text-xl font-semibold text-white placeholder-white/50 outline-none scrollbar-thin"
          />
        </div>
      </div>
      <ImageSearchModal open={search} onClose={() => setSearch(false)} initialQuery={side.text} onPick={({ url }) => { onChange({ ...side, image: url }); setSearch(false); }} />
    </div>
  );
}

/** Full screen editor of one card (new when card.id is missing). */
export function CardEditor({ quizId, card, position, onClose, onSaved }) {
  const { t } = useTranslation('flashcards');
  const toast = useToast();
  const init = cardSides(card);
  const [front, setFront] = useState(init.front);
  const [back, setBack] = useState(init.back);
  const [focus, setFocus] = useState('front');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const draft = { text: front.text, image: front.image, extra: { ...(card.extra || {}), back: back.text, backImage: back.image } };

  const save = async () => {
    if (!front.text.trim() && !front.image) return toast(t('editor.emptyFront'), 'error');
    if (!back.text.trim() && !back.image) return toast(t('editor.emptyBack'), 'error');
    setBusy(true);
    try {
      const body = { type: 'flashcard', ...draft, points: 1, time_limit: card.time_limit || 30 };
      if (card.id) await put(`/questions/${card.id}`, body);
      else await post(`/quizzes/${quizId}/questions`, { ...body, ...(Number.isInteger(position) && { position }) });
      onSaved();
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-slate-100">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <button onClick={onClose} title={t('common:actions.back')} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"><ChevronLeft className="h-4 w-4" /></button>
        <span className="flex items-center gap-2 font-semibold"><Layers className="h-5 w-5 text-violet-600" />{t('card')}</span>
        <div className="ml-auto flex items-center gap-2">
          <button className="btn-ghost" onClick={() => setPreview(true)}><Eye className="h-4 w-4" />{t('editor.previewCard')}</button>
          <button className="btn-violet" onClick={save} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}{t('editor.saveCard')}</button>
        </div>
      </header>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-auto p-6 md:flex-row md:gap-6">
        <SideBox label={t('front')} side={front} onChange={setFront} active={focus === 'front'} onFocus={() => setFocus('front')} />
        <button type="button" title={t('editor.swapSides')} onClick={() => { setFront(back); setBack(front); }} className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 shadow-sm hover:bg-slate-50"><ArrowLeftRight className="h-4 w-4" /></button>
        <SideBox label={t('back')} side={back} onChange={setBack} active={focus === 'back'} onFocus={() => setFocus('back')} />
      </div>
      {preview && <PreviewModal cards={[draft]} onClose={() => setPreview(false)} />}
    </div>
  );
}

/** "Participant's view" of the set: flip with Space, move with the arrow keys. */
export function PreviewModal({ cards, start = 0, onClose }) {
  const { t } = useTranslation('flashcards');
  const [i, setI] = useState(start);
  const [flipped, setFlipped] = useState(false);
  const go = useCallback((n) => { setI(Math.max(0, Math.min(cards.length - 1, n))); setFlipped(false); }, [cards.length]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === ' ') { e.preventDefault(); setFlipped((f) => !f); }
      if (e.key === 'ArrowRight') go(i + 1);
      if (e.key === 'ArrowLeft') go(i - 1);
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [i, go, onClose]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/70 p-3 sm:p-6">
      <div className="flex flex-1 flex-col overflow-hidden rounded-2xl bg-black">
        <div className="flex items-center gap-2 px-4 py-3 text-white">
          <span className="rounded-lg bg-white/10 px-3 py-1 font-game font-bold">{i + 1}/{cards.length}</span>
          <span className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1 text-sm font-semibold"><Layers className="h-4 w-4" />{t('card')}</span>
          <span className="mx-auto rounded-lg bg-white/10 px-3 py-1 text-sm font-semibold">{t('editor.participantView')}</span>
          <button onClick={onClose} title={t('common:actions.close')} className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-5 game-bg px-4">
          <FlashCard card={cards[i]} flipped={flipped} onFlip={() => setFlipped(!flipped)} className="h-64 max-w-2xl sm:h-80" />
          <button onClick={() => setFlipped(!flipped)} className="game-btn bg-brand-500 px-12 py-2.5 text-white">{t('flip')}</button>
        </div>
        <div className="flex items-center justify-end gap-2 px-4 py-3 text-white">
          <span className="mr-auto hidden text-xs text-white/50 sm:block">{t('hint.flipNavigate.0')}<Key>Space</Key>{t('hint.flipNavigate.1')}<Key>←</Key><Key>→</Key>{t('hint.flipNavigate.2')}</span>
          <button disabled={i === 0} onClick={() => go(i - 1)} className="flex flex-col items-center rounded-lg bg-white/10 px-3 py-1 text-[10px] disabled:opacity-30"><ChevronLeft className="h-5 w-5" />{t('previous')}</button>
          <button disabled={i >= cards.length - 1} onClick={() => go(i + 1)} className="flex flex-col items-center rounded-lg bg-white/10 px-3 py-1 text-[10px] disabled:opacity-30"><ChevronRight className="h-5 w-5" />{t('next')}</button>
        </div>
      </div>
    </div>
  );
}

/** AI options for one card: fix, replace with a similar card, translate, custom prompt. */
function CardAIModal({ quiz, card, onClose, onDone }) {
  const { t } = useTranslation('flashcards');
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [custom, setCustom] = useState(null);
  const [other, setOther] = useState(null);
  const run = async (key, body) => {
    setBusy(key);
    try {
      const d = await api(`/ai/flashcards/${quiz.id}/rewrite`, { method: 'POST', body: { ...body, cardIds: [card.id] } });
      onDone(d.quiz); toast(t('ai.cardUpdated'), 'success'); onClose();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const chip = (key, label, body) => <button key={key} className="chip" disabled={!!busy} onClick={() => run(key, body)}>{busy === key && <Spinner className="h-3 w-3" />}{label}</button>;
  return (
    <Modal open onClose={busy ? undefined : onClose} title={t('ai.cardTitle')} icon={<Sparkles className="h-5 w-5 text-violet-600" />}>
      <div className="space-y-4">
        <div>
          <div className="label">{t('ai.enhancement')}</div>
          <div className="flex flex-wrap gap-2">{chip('fix', t('ai.fix'), { action: 'fix' })}{chip('similar', t('ai.replaceSimilar'), { action: 'similar' })}</div>
        </div>
        <div>
          <div className="label">{t('ai.translation')}</div>
          <div className="flex flex-wrap gap-2">
            {QUICK_LANGS.map((l) => chip(`tr-${l}`, languageLabel(l), { action: 'translate', language: l }))}
            <button className="chip" onClick={() => setOther(other === null ? 'German' : null)}>{t('ai.otherLanguage')}</button>
          </div>
          {other !== null && (
            <div className="mt-2 flex gap-2">
              <Select className="flex-1" value={other} onChange={(v) => setOther(v || 'German')} options={LANGUAGES.map((v) => ({ value: v, label: languageLabel(v) }))} />
              <button className="btn-violet" disabled={!!busy} onClick={() => run('tr-other', { action: 'translate', language: other })}>{busy === 'tr-other' && <Spinner className="h-4 w-4" />}{t('ai.translateBtn')}</button>
            </div>
          )}
        </div>
        <div>
          <div className="label">{t('ai.custom')}</div>
          {custom === null ? <button className="chip" onClick={() => setCustom('')}><Wand2 className="h-3 w-3" />{t('ai.customize')}</button> : (
            <div className="space-y-2">
              <textarea className="input min-h-[80px]" autoFocus value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={t('ai.customPlaceholder')} />
              <div className="flex justify-end"><button className="btn-violet" disabled={!custom.trim() || !!busy} onClick={() => run('custom', { action: 'custom', prompt: custom })}>{busy === 'custom' ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}{t('ai.apply')}</button></div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function Side({ label, side }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-1 text-xs font-semibold text-slate-400">{label}</div>
      <div className="flex items-start gap-2">
        {side.image && <img src={side.image} alt="" className="h-14 w-16 shrink-0 rounded-lg border border-slate-200 object-cover" />}
        <div className="whitespace-pre-wrap break-words text-[15px] font-semibold text-slate-800">{side.text}</div>
      </div>
    </div>
  );
}

/** One row of a flashcard set: front | back. */
export function CardRow({ q }) {
  const { t } = useTranslation('flashcards');
  const s = cardSides(q);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:gap-0">
      <Side label={t('front')} side={s.front} />
      <div className="hidden w-px self-stretch bg-slate-200 sm:mx-4 sm:block" />
      <Side label={t('back')} side={s.back} />
    </div>
  );
}

export default function FlashcardsEditor({ quiz, setQuiz, load }) {
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const { t } = useTranslation('flashcards');
  const [editing, setEditing] = useState(() => (params.get('new') && !quiz.questions.length ? { card: {}, position: 0 } : null));
  const [settings, setSettings] = useState(false);
  const [publishFlow, setPublishFlow] = useState(false);
  const [published, setPublished] = useState(false);
  const [preview, setPreview] = useState(null); // start index
  const [aiBusy, setAiBusy] = useState(null);
  const [aiCard, setAiCard] = useState(null);
  const [translate, setTranslate] = useState(false);
  const [lang, setLang] = useState('Vietnamese');
  const [dragId, setDragId] = useState(null);
  const cards = quiz.questions;

  useEffect(() => { if (params.get('new')) setParams({}, { replace: true }); }, [params, setParams]);

  const runAI = async (key, fn) => {
    setAiBusy(key);
    try { await fn(); } catch (e) { toast(e.message, 'error'); } finally { setAiBusy(null); }
  };
  const doPublish = async (id = quiz.id) => {
    try {
      const d = await post(`/quizzes/${id}/publish`);
      setQuiz(d.quiz); setPublished(true);
      setTimeout(() => nav(`/admin/quiz/${id}`), 1800);
    } catch (e) { toast(e.data?.problems?.slice(0, 3).join(' · ') || e.message, 'error'); }
  };
  const publish = () => {
    if (!cards.length) return toast(t('editor.addOne'), 'error');
    if (!quiz.subject || !quiz.grade || !quiz.title || quiz.title === 'Untitled Flashcards') { setPublishFlow(true); setSettings(true); return; }
    doPublish();
  };
  const reorder = async (fromId, toId) => {
    if (!fromId || fromId === toId) return;
    const ids = cards.map((q) => q.id);
    ids.splice(ids.indexOf(toId), 0, ids.splice(ids.indexOf(fromId), 1)[0]);
    setQuiz({ ...quiz, questions: ids.map((i) => cards.find((q) => q.id === i)) });
    setQuiz((await post(`/quizzes/${quiz.id}/reorder`, { ids })).quiz);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <button onClick={() => nav(quiz.status === 'published' ? `/admin/quiz/${quiz.id}` : '/admin/library')} title={t('common:actions.back')} className="rounded-lg border border-slate-200 p-2 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" /></button>
        <button onClick={() => setSettings(true)} className="max-w-xs truncate rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold hover:bg-slate-50">{quiz.title}</button>
        {quiz.status === 'draft' && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">{t('quiz:editor.draftBadge')}</span>}
        <div className="ml-auto flex items-center gap-2">
          <button className="btn-ghost" onClick={() => setSettings(true)}><Settings className="h-4 w-4" /><span className="hidden sm:inline">{t('common:actions.settings')}</span></button>
          <button className="btn-ghost" disabled={!cards.length} onClick={() => setPreview(0)}><Play className="h-4 w-4" /><span className="hidden sm:inline">{t('editor.preview')}</span></button>
          <button className="btn-primary" onClick={publish}><Rocket className="h-4 w-4" />{quiz.status === 'published' ? t('quiz:editor.saveExit') : t('common:actions.publish')}</button>
        </div>
      </header>

      <div className="flex-1 overflow-auto bg-white p-4 scrollbar-thin">
        <div className="mx-auto max-w-4xl">
          {!cards.length ? (
            <div className="card mx-auto mt-10 flex max-w-xl flex-col items-center gap-3 p-10 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-xl bg-violet-600 text-white"><Layers className="h-7 w-7" /></span>
              <div className="text-lg font-bold">{t('editor.emptyTitle')}</div>
              <div className="text-sm text-slate-500">{t('editor.emptyText')}</div>
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                <button className="btn-primary" onClick={() => setEditing({ card: {}, position: 0 })}><Plus className="h-4 w-4" />{t('editor.createCard')}</button>
                <button className="btn-violet" onClick={() => nav('/admin/flashcards/new')}><Sparkles className="h-4 w-4" />{t('editor.generateInstead')}</button>
              </div>
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <div className="text-lg font-semibold text-slate-700">{t('count', { count: cards.length })}</div>
                <button className="btn-outline btn-sm ml-auto" onClick={() => setEditing({ card: {}, position: cards.length })}><Plus className="h-3.5 w-3.5" />{t('editor.createCard')}</button>
              </div>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1 text-sm font-semibold text-slate-700"><Sparkles className="h-4 w-4 text-cyan-500" />{t('ai.actions')}</span>
                <button className="chip" disabled={!!aiBusy} onClick={() => runAI('similar', async () => { const d = await api(`/ai/flashcards/${quiz.id}/similar`, { method: 'POST', body: { count: 5 } }); setQuiz(d.quiz); toast(t('ai.added', { count: d.added }), 'success'); })}>{aiBusy === 'similar' && <Spinner className="h-3 w-3" />}{t('ai.similar')}</button>
                <button className="chip" disabled={!!aiBusy} onClick={() => runAI('fix', async () => { const d = await api(`/ai/flashcards/${quiz.id}/rewrite`, { method: 'POST', body: { action: 'fix' } }); setQuiz(d.quiz); toast(t('ai.fixed', { count: d.updated }), 'success'); })}>{aiBusy === 'fix' && <Spinner className="h-3 w-3" />}{t('ai.fixAll')}</button>
                <button className="chip" disabled={!!aiBusy} onClick={() => setTranslate(true)}><Languages className="h-3 w-3" />{t('ai.translate')}</button>
                <button className="chip" disabled={!!aiBusy} onClick={() => runAI('swap', async () => { const d = await post(`/quizzes/${quiz.id}/flashcards/swap`); setQuiz(d.quiz); toast(t('editor.swapped'), 'success'); })}>{aiBusy === 'swap' ? <Spinner className="h-3 w-3" /> : <ArrowLeftRight className="h-3 w-3" />}{t('editor.swapAll')}</button>
              </div>
              <div className="space-y-3">
                {cards.map((q, i) => (
                  <div
                    key={q.id} className={`card group relative p-4 ${dragId === q.id ? 'opacity-50' : ''}`}
                    draggable onDragStart={() => setDragId(q.id)} onDragEnd={() => setDragId(null)}
                    onDragOver={(e) => e.preventDefault()} onDrop={() => { reorder(dragId, q.id); setDragId(null); }}
                  >
                    <GripVertical className="absolute left-1/2 top-0 h-4 w-4 -translate-x-1/2 rotate-90 cursor-grab text-slate-300" />
                    <div className="mb-2 flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-bold text-slate-700">{String(i + 1).padStart(2, '0')}</span>
                      <Layers className="h-3.5 w-3.5 text-violet-600" /><span className="font-semibold uppercase">{t('card')}</span>
                      <div className="ml-auto flex items-center gap-0.5">
                        <button title={t('editor.previewCard')} onClick={() => setPreview(i)} className="rounded p-1.5 hover:bg-slate-100"><Eye className="h-4 w-4" /></button>
                        <button title={t('common:actions.duplicate')} onClick={async () => { await post(`/questions/${q.id}/duplicate`); load(); }} className="rounded p-1.5 hover:bg-slate-100"><Copy className="h-4 w-4" /></button>
                        <button title={t('common:actions.delete')} onClick={async () => { if (confirm(t('editor.confirmDelete'))) { await del(`/questions/${q.id}`); load(); } }} className="rounded p-1.5 hover:bg-slate-100"><Trash2 className="h-4 w-4" /></button>
                        <button title={t('editor.swapSides')} onClick={async () => setQuiz((await post(`/quizzes/${quiz.id}/flashcards/swap`, { cardIds: [q.id] })).quiz)} className="rounded p-1.5 hover:bg-slate-100"><ArrowLeftRight className="h-4 w-4" /></button>
                        <button title={t('ai.cardTitle')} onClick={() => setAiCard(q)} className="rounded p-1.5 hover:bg-slate-100"><Sparkles className="h-4 w-4" /></button>
                        <button onClick={() => setEditing({ card: q })} className="ml-1 flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" />{t('common:actions.edit')}</button>
                      </div>
                    </div>
                    <CardRow q={q} />
                  </div>
                ))}
              </div>
              <button onClick={() => setEditing({ card: {}, position: cards.length })} className="mt-3 flex w-full items-center justify-center gap-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold hover:bg-slate-50"><Plus className="h-4 w-4" />{t('editor.addCard')}</button>
              <div className="h-10" />
            </>
          )}
        </div>
      </div>

      {editing && (
        <CardEditor
          quizId={quiz.id} card={editing.card} position={editing.position}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {preview !== null && cards.length > 0 && <PreviewModal cards={cards} start={preview} onClose={() => setPreview(null)} />}
      {aiCard && <CardAIModal quiz={quiz} card={aiCard} onClose={() => setAiCard(null)} onDone={setQuiz} />}

      <SettingsModal
        quiz={quiz} open={settings} requireAll={publishFlow}
        onClose={() => { setSettings(false); setPublishFlow(false); }}
        onSaved={async (q) => {
          setQuiz(q); setSettings(false);
          if (publishFlow) { setPublishFlow(false); doPublish(q.id); }
        }}
      />

      <Modal open={published} onClose={() => nav(`/admin/quiz/${quiz.id}`)}>
        <div className="flex items-center gap-5 py-2">
          <div className="grid h-24 w-32 shrink-0 place-items-center rounded-xl bg-violet-600 text-white shadow-card"><Layers className="h-10 w-10" /></div>
          <div><div className="text-xl font-bold">{t('quiz:editor.greatWork')}</div><div className="text-slate-600">{t('editor.published')}</div></div>
        </div>
      </Modal>

      <Modal open={translate} onClose={() => setTranslate(false)} title={t('ai.translateTitle')} icon={<Languages className="h-5 w-5 text-violet-600" />}
        footer={<><button className="btn-outline" onClick={() => setTranslate(false)}>{t('common:actions.cancel')}</button><button className="btn-violet" disabled={aiBusy === 'translate'} onClick={() => runAI('translate', async () => { const d = await api(`/ai/flashcards/${quiz.id}/rewrite`, { method: 'POST', body: { action: 'translate', language: lang } }); setQuiz(d.quiz); setTranslate(false); toast(t('ai.translated'), 'success'); })}>{aiBusy === 'translate' ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}{t('ai.translateBtn')}</button></>}
      >
        <p className="mb-3 text-sm text-slate-600">{t('ai.translateHint')}</p>
        <Select value={lang} onChange={(v) => setLang(v || 'Vietnamese')} options={LANGUAGES.map((v) => ({ value: v, label: languageLabel(v) }))} icon={Languages} />
      </Modal>
    </div>
  );
}
