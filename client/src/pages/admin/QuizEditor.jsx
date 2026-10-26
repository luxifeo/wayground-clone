import { Fragment, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Settings, Play, Rocket, Plus, Sparkles, Copy, Trash2, Pencil, GripVertical, Search, Languages, Lightbulb,
  ChevronDown, Minimize2, Maximize2, Lock, Globe, ImagePlus, BookOpen, GraduationCap, X, BookOpenText,
} from 'lucide-react';
import { api, get, post, patch, del } from '../../lib/api.js';
import { QTYPES, QTYPE_UPPER, SUBJECTS, GRADES, LANGUAGES, TIME_OPTIONS, fmtShortTime, fmtTime, blankQuestion, UNGRADED } from '../../lib/constants.js';
import { Modal, Menu, MenuItem, Select, Spinner, useToast } from '../../components/ui.jsx';
import TypePicker from '../../components/editor/TypePicker.jsx';
import QuestionEditor from '../../components/editor/QuestionEditor.jsx';
import { QuestionBody } from '../../components/QuestionCard.jsx';
import AIGenerateModal from '../../components/AIGenerateModal.jsx';
import { ZoomImage } from '../../components/Passage.jsx';
import { useUpload } from '../../components/editor/bodies.jsx';
import i18n, { subjectLabel, gradeLabel, languageLabel } from '../../i18n/index.js';
import FlashcardsEditor from '../../components/flashcards/FlashcardsEditor.jsx';

export function SettingsModal({ quiz, open, onClose, onSaved, requireAll }) {
  const toast = useToast();
  const { t } = useTranslation('quiz');
  const [f, setF] = useState(quiz);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const { pick, busy: uploading } = useUpload();
  useEffect(() => { if (open) { setF(quiz); setTried(false); } }, [open, quiz]);
  if (!f) return null;
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const cards = quiz.kind === 'flashcards';
  const untitled = cards ? 'Untitled Flashcards' : 'Untitled Quiz';
  const missing = { title: !f.title?.trim() || f.title === untitled, subject: !f.subject, grade: !f.grade };
  const save = async () => {
    setTried(true);
    if (requireAll && (missing.title || missing.subject || missing.grade)) return;
    setBusy(true);
    try {
      const d = await patch(`/quizzes/${quiz.id}`, {
        title: f.title?.trim() || untitled, subject: f.subject, grade: f.grade, language: f.language,
        visibility: f.visibility, cover_image: f.cover_image, teaching_goal: f.teaching_goal,
      });
      onSaved(d.quiz);
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const err = (k, msg) => tried && requireAll && missing[k] && <div className="mt-1 text-xs font-semibold text-red-600">⚠ {msg}</div>;
  return (
    <Modal open={open} onClose={onClose} width="max-w-3xl" title={t(cards ? 'flashcards:settingsTitle' : 'settings.title')} icon={<Settings className="h-5 w-5 text-brand-500" />}
      footer={<><button className="btn-outline" onClick={onClose}>{t('common:actions.cancel')}</button><button className="btn-primary" onClick={save} disabled={busy}>{busy && <Spinner className="h-4 w-4" />}{t('common:actions.save')}</button></>}
    >
      <div className="grid gap-5 md:grid-cols-[1fr_1fr]">
        <div className="space-y-4">
          <div>
            <label className="label">{t('settings.name')}</label>
            <div className="relative">
              <input className={`input pr-14 ${tried && requireAll && missing.title ? 'border-red-400' : ''}`} maxLength={64} value={f.title === untitled ? '' : f.title || ''} placeholder={t('settings.untitled')} onChange={(e) => set('title')(e.target.value)} autoFocus />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">{(f.title === untitled ? '' : f.title || '').length}/64</span>
            </div>
            {err('title', t('settings.nameRequired'))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">{t('settings.subject')}</label><Select value={f.subject} onChange={set('subject')} options={SUBJECTS.map((v) => ({ value: v, label: subjectLabel(v) }))} placeholder={t('settings.select')} icon={BookOpen} error={tried && requireAll && missing.subject} />{err('subject', t('settings.subjectRequired'))}</div>
            <div><label className="label">{t('settings.grade')}</label><Select value={f.grade} onChange={set('grade')} options={GRADES.map((v) => ({ value: v, label: gradeLabel(v) }))} placeholder={t('settings.select')} icon={GraduationCap} error={tried && requireAll && missing.grade} />{err('grade', t('settings.gradeRequired'))}</div>
          </div>
          <div><label className="label">{t('common:language')}</label><Select value={f.language} onChange={(v) => set('language')(v || 'English')} options={LANGUAGES.map((v) => ({ value: v, label: languageLabel(v) }))} placeholder={t('settings.select')} icon={Languages} /></div>
          <div>
            <label className="label">{t('settings.visibility')}</label>
            {[['public', t('settings.public'), t('settings.publicDesc'), Globe], ['private', t('settings.private'), t('settings.privateDesc'), Lock]].map(([v, l, d, I]) => (
              <button key={v} onClick={() => set('visibility')(v)} className={`mb-2 flex w-full items-start gap-3 rounded-lg border p-3 text-left ${f.visibility === v ? 'border-brand-400 bg-brand-50' : 'border-slate-200'}`}>
                <span className={`mt-0.5 grid h-4 w-4 place-items-center rounded-full border-2 ${f.visibility === v ? 'border-slate-800' : 'border-slate-300'}`}>{f.visibility === v && <span className="h-2 w-2 rounded-full bg-slate-800" />}</span>
                <span><span className="flex items-center gap-1 text-sm font-semibold"><I className="h-3.5 w-3.5" />{l}</span><span className="text-xs text-slate-500">{d}</span></span>
              </button>
            ))}
          </div>
          <div>
            <label className="label">{t('settings.teachingGoal')} <span className="font-normal text-slate-400">{t('settings.optional')}</span></label>
            <div className="flex flex-wrap gap-2">{['Teach', 'Review', 'Practice', 'Assess', 'Other'].map((g) => <button key={g} onClick={() => set('teaching_goal')(f.teaching_goal === g ? null : g)} className={`chip ${f.teaching_goal === g ? 'border-slate-800 ring-1 ring-slate-800' : ''}`}>{t(`settings.goals.${g}`)}</button>)}</div>
          </div>
        </div>
        <button onClick={async () => { const url = await pick(); if (url) set('cover_image')(url); }} className="group relative flex min-h-[260px] flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-2 border-dashed border-slate-300 text-slate-500 hover:bg-slate-50">
          {f.cover_image ? <img src={f.cover_image} alt="" className="absolute inset-0 h-full w-full object-cover" /> : (
            <>{uploading ? <Spinner /> : <span className="grid h-9 w-9 place-items-center rounded bg-slate-500 text-white"><ImagePlus className="h-5 w-5" /></span>}<span className="text-sm">{t('settings.coverImage')}</span></>
          )}
          {f.cover_image && <span title={t('settings.removeCover')} onClick={(e) => { e.stopPropagation(); set('cover_image')(null); }} className="absolute right-2 top-2 rounded-full bg-black/60 p-1 text-white"><X className="h-4 w-4" /></span>}
        </button>
      </div>
    </Modal>
  );
}

export async function openPreview(quizId, name = i18n.t('quiz:preview.teacherName')) {
  const w = window.open('', '_blank');
  const { session } = await post('/sessions', { quizId, kind: 'preview' });
  const d = await post(`/join/${session.code}`, { name, avatar: '🧑‍🏫' });
  w.location.href = `/play/${d.token}`;
}

/**
 * Questions of one reading passage share extra.passageId and sit next to each other.
 * Returns the first question id of each run -> { n, size, ex: extra holding the passage }.
 */
function readingGroups(qs) {
  const groups = new Map();
  let cur = null;
  qs.forEach((q, i) => {
    const pid = q.extra?.passageId;
    if (!pid) { cur = null; return; }
    if (!cur || qs[i - 1]?.extra?.passageId !== pid) { cur = { n: groups.size + 1, pid, size: 0, ex: null }; groups.set(q.id, cur); }
    cur.size += 1;
    if (!cur.ex && (q.extra.passage || q.extra.passageTitle || q.extra.passageImage)) cur.ex = q.extra;
  });
  return groups;
}

function ReadingHeader({ r, open, onToggle, onEdit, t }) {
  const ex = r.ex || {};
  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 sm:p-4">
      <div className="flex items-start gap-3">
        {ex.passageImage && <ZoomImage src={ex.passageImage} hint={false} className="h-14 w-20 shrink-0 rounded-lg border border-violet-100 bg-white object-cover" />}
        <div className="min-w-0 flex-1">
          <div className="text-sm leading-snug">
            <span className="inline-flex items-center gap-1 font-bold text-violet-700"><BookOpenText className="h-4 w-4" />{t('editor.readingN', { n: r.n })}</span>
            {ex.passageTitle && <span className="font-semibold text-slate-800"> · {ex.passageTitle}</span>}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">{t('common:count.questions', { count: r.size })}</div>
          {ex.passage && <div className={`mt-1.5 whitespace-pre-wrap break-words text-sm text-slate-600 ${open ? '' : 'line-clamp-2'}`}>{ex.passage}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {ex.passage && (
            <button onClick={onToggle} aria-expanded={open} title={open ? t('editor.hidePassage') : t('editor.showPassage')} className="rounded p-1.5 text-slate-600 hover:bg-white">
              <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
            </button>
          )}
          <button onClick={onEdit} title={t('editor.editPassage')} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold hover:bg-white"><Pencil className="h-3.5 w-3.5" /><span className="hidden sm:inline">{t('editor.editPassage')}</span></button>
        </div>
      </div>
    </div>
  );
}

export default function QuizEditor() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { t } = useTranslation('quiz');
  const [quiz, setQuiz] = useState(null);
  const [editing, setEditing] = useState(null); // {question, position}
  const [picker, setPicker] = useState(null); // position for new question
  const [settings, setSettings] = useState(false);
  const [publishFlow, setPublishFlow] = useState(false);
  const [published, setPublished] = useState(false);
  const [aiBusy, setAiBusy] = useState(null);
  const [aiGen, setAiGen] = useState(false);
  const [translate, setTranslate] = useState(false);
  const [lang, setLang] = useState('Vietnamese');
  const [panel, setPanel] = useState(true);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [openReadings, setOpenReadings] = useState({}); // passageId -> passage text expanded

  const load = useCallback(() => get(`/quizzes/${id}`).then((d) => setQuiz(d.quiz)).catch((e) => toast(e.message, 'error')), [id, toast]);
  useEffect(() => { load(); }, [load]);

  if (!quiz) return <div className="grid h-full place-items-center"><Spinner className="h-8 w-8 text-slate-400" /></div>;
  if (quiz.kind === 'flashcards') return <FlashcardsEditor quiz={quiz} setQuiz={setQuiz} load={load} />;
  const qs = quiz.questions;
  const totalPts = qs.filter((q) => !UNGRADED.includes(q.type)).reduce((a, q) => a + q.points, 0);
  const totalTime = qs.reduce((a, q) => a + q.time_limit, 0);
  const showPicker = qs.length === 0 && !editing;
  const readings = readingGroups(qs);
  const editingPid = editing?.question.extra?.passageId;

  const startNew = (type, position = qs.length) => {
    setPicker(null);
    setEditing({ question: blankQuestion(type), position });
    if (params.get('new')) setParams({});
  };

  const publish = async () => {
    if (!qs.length) return toast(t('editor.addOneQuestion'), 'error');
    if (!quiz.subject || !quiz.grade || !quiz.title || quiz.title === 'Untitled Quiz') { setPublishFlow(true); setSettings(true); return; }
    try {
      const d = await post(`/quizzes/${quiz.id}/publish`);
      setQuiz(d.quiz); setPublished(true);
      setTimeout(() => nav(`/admin/quiz/${quiz.id}`), 1800);
    } catch (e) { toast(e.data?.problems?.slice(0, 3).join(' · ') || e.message, 'error'); }
  };

  const runAI = async (key, fn) => {
    setAiBusy(key);
    try { await fn(); } catch (e) { toast(e.message, 'error'); } finally { setAiBusy(null); }
  };

  const reorder = async (fromId, toId) => {
    if (fromId === toId) return;
    const ids = qs.map((q) => q.id);
    const from = ids.indexOf(fromId); const to = ids.indexOf(toId);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setQuiz({ ...quiz, questions: ids.map((i) => qs.find((q) => q.id === i)) });
    const d = await post(`/quizzes/${quiz.id}/reorder`, { ids });
    setQuiz(d.quiz);
  };

  const doSearch = async (e) => {
    e?.preventDefault();
    const d = await get(`/questions/search?q=${encodeURIComponent(search)}&exclude=${quiz.id}`);
    setFound(d.questions);
  };

  const addFound = async (q) => {
    await post(`/quizzes/${quiz.id}/questions`, { ...q, id: undefined });
    toast(t('editor.questionAdded'), 'success'); load();
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <button onClick={() => nav(quiz.status === 'published' ? `/admin/quiz/${quiz.id}` : '/admin/library')} title={t('editor.back')} className="rounded-lg border border-slate-200 p-2 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" /></button>
        <button onClick={() => setSettings(true)} className="max-w-xs truncate rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold hover:bg-slate-50">{quiz.title}</button>
        {quiz.status === 'draft' && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">{t('editor.draftBadge')}</span>}
        <div className="ml-auto flex items-center gap-2">
          <button className="btn-ghost" onClick={() => setSettings(true)}><Settings className="h-4 w-4" />{t('common:actions.settings')}</button>
          <button className="btn-ghost" disabled={!qs.length} onClick={() => openPreview(quiz.id).catch((e) => toast(e.message, 'error'))}><Play className="h-4 w-4" />{qs.length ? t('editor.previewQuiz') : t('editor.addOneQuestion')}</button>
          <button className="btn-primary" onClick={publish}><Rocket className="h-4 w-4" />{quiz.status === 'published' ? t('editor.saveExit') : t('common:actions.publish')}</button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-4 overflow-hidden bg-white p-4">
        <div className="min-w-0 flex-1 overflow-auto pr-1 scrollbar-thin">
          {showPicker ? (
            <div className="card mx-auto max-w-4xl p-6">
              <form onSubmit={(e) => { e.preventDefault(); setPanel(true); doSearch(); }} className="mb-6 flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-1.5">
                <Search className="h-4 w-4 text-slate-500" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('editor.searchQuizzes')} className="flex-1 py-1.5 text-sm outline-none" />
                <button className="btn-outline btn-sm" disabled={!search}>{t('editor.searchQuizzesBtn')}</button>
              </form>
              <div className="mx-auto max-w-2xl">
                <TypePicker onPick={(t) => startNew(t, 0)} />
                <div className="mt-2 border-t border-slate-100 pt-4 text-center">
                  <button className="btn-violet" onClick={() => setAiGen(true)}><Sparkles className="h-4 w-4" />{t('editor.orGenerate')}</button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-4xl">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <div className="text-lg font-semibold text-slate-700">{t('editor.questions', { count: qs.length })} <span className="mx-1 text-slate-300">•</span> {t('editor.points', { count: totalPts })} <span className="mx-1 text-slate-300">•</span> {fmtShortTime(totalTime)}</div>
                <Menu trigger={<button className="btn-ghost btn-sm">{t('editor.bulkUpdate')}<ChevronDown className="h-3.5 w-3.5" /></button>} align="left">
                  <div className="px-3 py-1 text-xs font-bold uppercase text-slate-400">{t('editor.setEvery')}</div>
                  {[1, 2, 5].map((p) => <MenuItem key={p} onClick={async () => setQuiz((await patch(`/quizzes/${quiz.id}/questions-bulk`, { points: p })).quiz)}>{t('common:count.points', { count: p })}</MenuItem>)}
                  {[20, 30, 60].map((s) => <MenuItem key={s} onClick={async () => setQuiz((await patch(`/quizzes/${quiz.id}/questions-bulk`, { time_limit: s })).quiz)}>{fmtTime(s)}</MenuItem>)}
                </Menu>
                <button className="btn-outline btn-sm ml-auto" onClick={() => setPicker(qs.length)}><Plus className="h-3.5 w-3.5" />{t('editor.createQuestion')}</button>
              </div>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1 text-sm font-semibold text-slate-700"><Sparkles className="h-4 w-4 text-cyan-500" />{t('ai.actions')}</span>
                <button className="chip" disabled={!!aiBusy} onClick={() => runAI('similar', async () => { const d = await api(`/ai/quizzes/${quiz.id}/similar`, { method: 'POST', body: { count: 5 } }); setQuiz(d.quiz); toast(t('ai.addedQuestions', { count: d.added }), 'success'); })}>{aiBusy === 'similar' && <Spinner className="h-3 w-3" />}{t('ai.similar')}</button>
                <button className="chip" disabled={!!aiBusy} onClick={() => runAI('expl', async () => { const d = await api(`/ai/quizzes/${quiz.id}/explanations`, { method: 'POST', body: {} }); setQuiz(d.quiz); toast(t('ai.wroteExplanations', { count: d.updated }), 'success'); })}>{aiBusy === 'expl' && <Spinner className="h-3 w-3" />}<Lightbulb className="h-3 w-3" />{t('ai.explanations')}</button>
                <button className="chip" disabled={!!aiBusy} onClick={() => setTranslate(true)}><Languages className="h-3 w-3" />{t('ai.translate')}</button>
                <button className="chip" disabled={!!aiBusy} onClick={() => setAiGen(true)}><Sparkles className="h-3 w-3" />{t('ai.generateMore')}</button>
                <button className="chip" disabled={!!aiBusy} onClick={() => nav(`/admin/quiz/${quiz.id}/reading`)}><BookOpenText className="h-3 w-3" />{t('ai.reading')}</button>
                <button className="chip" disabled={!!aiBusy} onClick={() => runAI('images', async () => { const d = await api(`/ai/quizzes/${quiz.id}/images`, { method: 'POST', body: {} }); setQuiz(d.quiz); toast(d.illustrated ? t('ai.addedImages', { count: d.illustrated }) : t('ai.noImages'), d.illustrated ? 'success' : 'info'); })}>{aiBusy === 'images' ? <Spinner className="h-3 w-3" /> : <ImagePlus className="h-3 w-3" />}{t('ai.images')}</button>
              </div>

              <div className="space-y-3">
                {qs.map((q, i) => {
                  const T = QTYPES[q.type] || QTYPES.mcq;
                  const pid = q.extra?.passageId;
                  const r = readings.get(q.id);
                  return (
                    <Fragment key={q.id}>
                      {r && (
                        <ReadingHeader
                          r={r} t={t} open={!!openReadings[r.pid]} onEdit={() => setEditing({ question: q })}
                          onToggle={() => setOpenReadings((o) => ({ ...o, [r.pid]: !o[r.pid] }))}
                        />
                      )}
                      <div
                        className={`card group relative p-4 ${pid ? 'ml-3 border-l-4 border-l-violet-300 sm:ml-6' : ''} ${dragId === q.id ? 'opacity-50' : ''}`}
                        draggable onDragStart={() => setDragId(q.id)} onDragEnd={() => setDragId(null)}
                        onDragOver={(e) => e.preventDefault()} onDrop={() => { reorder(dragId, q.id); setDragId(null); }}
                      >
                        <GripVertical className="absolute left-1/2 top-0 h-4 w-4 -translate-x-1/2 rotate-90 cursor-grab text-slate-300" />
                        <div className="mb-2 flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-bold text-slate-700">{String(i + 1).padStart(2, '0')}</span>
                          <T.icon className={`h-3.5 w-3.5 ${T.color}`} />
                          <span className="font-semibold">{QTYPE_UPPER[q.type]}</span>•
                          <Menu align="left" trigger={<button className="hover:text-slate-800">{fmtShortTime(q.time_limit)} ▾</button>}>
                            <div className="max-h-60 overflow-auto">{TIME_OPTIONS.map((s) => <MenuItem key={s} onClick={async () => { await api(`/questions/${q.id}`, { method: 'PUT', body: { time_limit: s } }); load(); }}>{fmtTime(s)}</MenuItem>)}</div>
                          </Menu>•
                          {UNGRADED.includes(q.type) ? <span>{t('common:result.ungraded')}</span> : (
                            <Menu align="left" trigger={<button className="hover:text-slate-800">{t('editor.pt', { count: q.points })} ▾</button>}>
                              <div className="max-h-60 overflow-auto">{Array.from({ length: 20 }, (_, k) => k + 1).map((p) => <MenuItem key={p} onClick={async () => { await api(`/questions/${q.id}`, { method: 'PUT', body: { points: p } }); load(); }}>{t('common:count.points', { count: p })}</MenuItem>)}</div>
                            </Menu>
                          )}
                          <div className="ml-auto flex items-center gap-0.5">
                            <button title={t('common:actions.duplicate')} onClick={async () => { await post(`/questions/${q.id}/duplicate`); load(); }} className="rounded p-1.5 hover:bg-slate-100"><Copy className="h-4 w-4" /></button>
                            <button title={t('common:actions.delete')} onClick={async () => { if (confirm(t('editor.confirmDeleteQuestion'))) { await del(`/questions/${q.id}`); load(); } }} className="rounded p-1.5 hover:bg-slate-100"><Trash2 className="h-4 w-4" /></button>
                            <button title={t('ai.similarTooltip')} disabled={!!aiBusy} onClick={() => runAI(`q${q.id}`, async () => { const d = await api(`/ai/quizzes/${quiz.id}/similar`, { method: 'POST', body: { questionIds: [q.id], count: 2 } }); setQuiz(d.quiz); toast(t('ai.addedSimilar', { count: d.added }), 'success'); })} className="rounded p-1.5 hover:bg-slate-100">{aiBusy === `q${q.id}` ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}</button>
                            <button onClick={() => setEditing({ question: q })} className="ml-1 flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" />{t('common:actions.edit')}</button>
                          </div>
                        </div>
                        <QuestionBody q={q} showPassage={!pid} />
                      </div>
                    </Fragment>
                  );
                })}
              </div>
              <button onClick={() => setPicker(qs.length)} className="mt-3 flex w-full items-center justify-center gap-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold hover:bg-slate-50"><Plus className="h-4 w-4" />{t('editor.addQuestion')}</button>
              <div className="h-10" />
            </div>
          )}
        </div>

        {panel ? (
          <aside className="hidden w-[400px] shrink-0 flex-col rounded-xl border border-slate-200 bg-slate-50/50 lg:flex">
            <div className="flex items-center justify-between p-4">
              <div className="font-semibold">{t('editor.findQuestions')}</div>
              <button onClick={() => setPanel(false)} title={t('editor.collapse')} className="rounded-lg border border-slate-200 bg-white p-1.5"><Minimize2 className="h-4 w-4" /></button>
            </div>
            <form onSubmit={doSearch} className="mx-4 flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2">
              <Search className="h-4 w-4 text-slate-500" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('editor.searchQuestions')} className="flex-1 text-sm outline-none" />
            </form>
            <div className="mt-3 flex-1 space-y-2 overflow-auto px-4 pb-4 scrollbar-thin">
              {found === null ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-slate-600">
                  <BookOpen className="h-10 w-10 text-slate-300" />
                  <div className="font-semibold">{t('editor.findHint')}</div>
                  <div className="text-xs text-slate-400">{t('editor.or')}</div>
                  <button className="btn-brand-outline btn-sm" onClick={() => setAiGen(true)}><Sparkles className="h-3.5 w-3.5" />{t('editor.generateAI')}</button>
                </div>
              ) : found.length === 0 ? <div className="py-10 text-center text-sm text-slate-500">{t('editor.noneFound')}</div> : found.map((q) => (
                <div key={q.id} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-400">
                    <span className="truncate">{QTYPE_UPPER[q.type]} · {q.quiz_title}</span>
                    <button onClick={() => addFound(q)} className="btn-outline btn-sm"><Plus className="h-3 w-3" />{t('common:actions.add')}</button>
                  </div>
                  <QuestionBody q={q} compact />
                </div>
              ))}
            </div>
          </aside>
        ) : (
          <button onClick={() => setPanel(true)} className="hidden h-fit flex-col items-center gap-3 rounded-xl border border-slate-200 p-3 lg:flex" title={t('editor.findQuestions')}>
            <Sparkles className="h-4 w-4" /><Search className="h-4 w-4" /><Maximize2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <Modal open={picker !== null} onClose={() => setPicker(null)} width="max-w-3xl" title={t('editor.newQuestion')}>
        <div className="mb-4 flex flex-wrap gap-2 border-b border-slate-100 pb-4">
          <span className="flex items-center gap-1 text-sm font-semibold"><Sparkles className="h-4 w-4 text-cyan-500" />{t('editor.createWithAI')}</span>
          <button className="chip" onClick={() => { setPicker(null); runAI('similar', async () => { const d = await api(`/ai/quizzes/${quiz.id}/similar`, { method: 'POST', body: { count: 3 } }); setQuiz(d.quiz); toast(t('ai.addedQuestions', { count: d.added }), 'success'); }); }}>{t('editor.generateSimilar')}</button>
          <button className="chip" onClick={() => { setPicker(null); setAiGen(true); }}>{t('editor.generateTopic')}</button>
        </div>
        <TypePicker onPick={(t) => startNew(t, picker)} />
      </Modal>

      {editing && (
        <QuestionEditor
          quizId={quiz.id} question={editing.question} position={editing.position}
          group={editingPid ? qs.filter((x) => x.id !== editing.question.id && x.extra?.passageId === editingPid) : []}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}

      <SettingsModal
        quiz={quiz} open={settings} requireAll={publishFlow}
        onClose={() => { setSettings(false); setPublishFlow(false); }}
        onSaved={async (q) => {
          setQuiz(q); setSettings(false);
          if (publishFlow) {
            setPublishFlow(false);
            try { const d = await post(`/quizzes/${q.id}/publish`); setQuiz(d.quiz); setPublished(true); setTimeout(() => nav(`/admin/quiz/${q.id}`), 1800); } catch (e) { toast(e.data?.problems?.slice(0, 3).join(' · ') || e.message, 'error'); }
          }
        }}
      />

      <Modal open={published} onClose={() => nav(`/admin/quiz/${quiz.id}`)}>
        <div className="flex items-center gap-5 py-2">
          <div className="w-32 shrink-0 rounded-xl border border-slate-200 p-3 shadow-card">
            <div className="mb-6 h-10 rounded bg-slate-100" /><div className="truncate text-xs font-bold">{quiz.title}</div><div className="text-[10px] text-slate-500">{t('common:count.questions', { count: qs.length })}</div>
          </div>
          <div><div className="text-xl font-bold">{t('editor.greatWork')}</div><div className="text-slate-600">{t('editor.savedReady')}</div></div>
        </div>
      </Modal>

      <Modal open={translate} onClose={() => setTranslate(false)} title={t('translate.title')} icon={<Languages className="h-5 w-5 text-violet-600" />}
        footer={<><button className="btn-outline" onClick={() => setTranslate(false)}>{t('common:actions.cancel')}</button><button className="btn-violet" disabled={aiBusy === 'translate'} onClick={() => runAI('translate', async () => { const d = await api(`/ai/quizzes/${quiz.id}/translate`, { method: 'POST', body: { language: lang } }); setTranslate(false); toast(t('translate.done'), 'success'); nav(`/admin/quiz/${d.quiz.id}/edit`); })}>{aiBusy === 'translate' ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}{t('translate.button')}</button></>}
      >
        <p className="mb-3 text-sm text-slate-600">{t('translate.hintOriginal')}</p>
        <Select value={lang} onChange={(v) => setLang(v || 'Vietnamese')} options={LANGUAGES.map((v) => ({ value: v, label: languageLabel(v) }))} icon={Languages} />
      </Modal>

      <AIGenerateModal open={aiGen} onClose={() => setAiGen(false)} quizId={quiz.id} onDone={(q) => setQuiz(q)} />
    </div>
  );
}
