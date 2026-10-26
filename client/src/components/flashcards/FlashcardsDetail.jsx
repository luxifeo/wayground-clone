import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import {
  Share2, Download, Eye, EllipsisVertical, Bookmark, Pencil, Clock, Play, ChevronDown, Copy, Trash2, Sparkles, Languages, Link2,
  ChartPie, Archive, Users, Layers, Rocket, Info,
} from 'lucide-react';
import AdminLayout from '../AdminLayout.jsx';
import { shareWithStudents } from '../InvitePanel.jsx';
import { api, post, del, patch } from '../../lib/api.js';
import { LANGUAGES } from '../../lib/constants.js';
import { Menu, MenuItem, Modal, QuizThumb, Select, Spinner, useToast } from '../ui.jsx';
import { openPreview } from '../../pages/admin/QuizEditor.jsx';
import { CardRow } from './FlashcardsEditor.jsx';
import { fmtDate, subjectLabel, gradeLabel, languageLabel } from '../../i18n/index.js';

export default function FlashcardsDetail({ quiz, setQuiz, isOwner, sessions }) {
  const nav = useNavigate();
  const toast = useToast();
  const { t } = useTranslation('flashcards');
  const [aiBusy, setAiBusy] = useState(null);
  const [translate, setTranslate] = useState(false);
  const [lang, setLang] = useState('Vietnamese');
  const cards = quiz.questions;
  const draft = quiz.status === 'draft';

  const copyToLibrary = async () => {
    const d = await post(`/quizzes/${quiz.id}/duplicate`);
    toast(t('quiz:detail.copiedToLibrary'), 'success');
    nav(`/admin/quiz/${d.quiz.id}/edit`);
  };
  const ai = async (key, fn) => { setAiBusy(key); try { await fn(); } catch (e) { toast(e.message, 'error'); } finally { setAiBusy(null); } };
  const publish = async () => {
    try { setQuiz((await post(`/quizzes/${quiz.id}/publish`)).quiz); toast(t('editor.published'), 'success'); } catch (e) {
      toast(e.data?.problems?.slice(0, 3).join(' · ') || e.message, 'error');
      nav(`/admin/quiz/${quiz.id}/edit`);
    }
  };
  const shareLink = `${window.location.origin}/admin/quiz/${quiz.id}`;

  return (
    <AdminLayout compact>
      <div className="mx-auto w-full max-w-5xl px-6 py-6">
        <div className="flex items-start gap-4">
          <QuizThumb quiz={quiz} size={64} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-2xl font-bold">{quiz.title}</h1>
              {draft && <span className="rounded bg-amber-100 px-2 text-xs font-bold text-amber-700">{t('quiz:detail.draftBadge')}</span>}
              {quiz.visibility === 'private' && <span className="rounded bg-slate-100 px-2 text-xs font-bold">{t('quiz:detail.privateBadge')}</span>}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span className="flex items-center gap-1"><Layers className="h-4 w-4 text-violet-600" />{t('kind')}</span>•
              <span>{quiz.owner_name}</span>{quiz.language && <>•<span>{languageLabel(quiz.language)}</span></>}
              {quiz.subject && <>•<span>{subjectLabel(quiz.subject)}</span></>}{quiz.grade && <>•<span>{gradeLabel(quiz.grade)}</span></>}
              {quiz.plays > 0 && <>•<span>{t('plays', { count: quiz.plays })}</span></>}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-5">
          <Menu align="left" trigger={<button className="btn-outline"><Share2 className="h-4 w-4" />{t('common:actions.share')}<ChevronDown className="h-4 w-4" /></button>}>
            {!draft && <MenuItem icon={Users} onClick={async () => { try { const s = await shareWithStudents(quiz.id); nav(`/admin/reports/${s.id}`); } catch (e) { toast(e.message, 'error'); } }}>{t('quiz:detail.shareWithStudents')}</MenuItem>}
            <MenuItem icon={Link2} onClick={() => { navigator.clipboard.writeText(shareLink); toast(t('quiz:detail.linkCopied'), 'success'); }}>{t('quiz:detail.copyLink')}</MenuItem>
          </Menu>
          {!draft && <Link to={`/admin/quiz/${quiz.id}/worksheet`} className="btn-outline"><Download className="h-4 w-4" />{t('quiz:detail.worksheet')}</Link>}
          {!draft && <button className="btn-outline" disabled={!cards.length} onClick={() => openPreview(quiz.id).catch((e) => toast(e.message, 'error'))}><Eye className="h-4 w-4" />{t('common:actions.preview')}</button>}
          <Menu align="left" trigger={<button className="btn-outline px-2.5"><EllipsisVertical className="h-4 w-4" /></button>}>
            <MenuItem icon={Copy} onClick={copyToLibrary}>{t('common:actions.duplicate')}</MenuItem>
            {isOwner && <MenuItem icon={Archive} onClick={async () => { await patch(`/quizzes/${quiz.id}`, { status: 'archived' }); toast(t('quiz:detail.archived')); nav('/admin/library'); }}>{t('common:actions.archive')}</MenuItem>}
            {isOwner && <MenuItem icon={Trash2} danger onClick={async () => { if (confirm(t('confirmDeleteSet'))) { await del(`/quizzes/${quiz.id}`); nav('/admin/library'); } }}>{t('common:actions.delete')}</MenuItem>}
          </Menu>
          <div className="ml-auto flex flex-wrap gap-2">
            {!isOwner && <button className="btn-outline" onClick={copyToLibrary}><Bookmark className="h-4 w-4" />{t('common:actions.save')}</button>}
            {isOwner && <Link to={`/admin/quiz/${quiz.id}/edit`} className="btn-outline"><Pencil className="h-4 w-4" />{t('common:actions.edit')}</Link>}
            {draft ? (
              isOwner && <button className="btn-primary" onClick={publish}><Rocket className="h-4 w-4" />{t('common:actions.publish')}</button>
            ) : (
              <>
                <button className="btn-brand-outline" onClick={() => nav(`/admin/quiz/${quiz.id}/start?kind=homework`)}><Clock className="h-4 w-4" />{t('common:actions.assign')}</button>
                <button className="btn-primary" onClick={() => nav(`/admin/quiz/${quiz.id}/start?pace=teacher`)}><Play className="h-4 w-4" />{t('startNow')}</button>
              </>
            )}
          </div>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.15fr]">
          <div className="space-y-5">
            {draft && (
              <div className="card flex gap-2 p-4 text-sm">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div><div className="font-semibold">{t('draftTitle')}</div><div className="text-slate-500">{t('draftText')}</div></div>
              </div>
            )}
            {!draft && (
              <div className="card overflow-hidden">
                <div className="border-b border-slate-100 px-4 py-3 font-semibold">{t('quiz:detail.studentPreview')}</div>
                <div className="relative m-3 grid h-56 place-items-center overflow-hidden rounded-xl game-bg">
                  <div className="absolute inset-x-10 top-6 bottom-14 rotate-[-3deg] rounded-xl bg-black/40" />
                  <div className="absolute inset-x-12 top-8 bottom-12 rounded-xl bg-neutral-950 ring-1 ring-white/15" />
                  <button onClick={() => openPreview(quiz.id).catch((e) => toast(e.message, 'error'))} className="relative flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold shadow-lg"><Play className="h-4 w-4" />{t('playAsStudent')}</button>
                </div>
              </div>
            )}
            {isOwner && (
              <div className="card divide-y divide-slate-100">
                <div className="flex items-center gap-2 px-4 py-3 font-semibold"><Sparkles className="h-4 w-4 text-cyan-500" />{t('ai.actions')}</div>
                {[
                  ['similar', t('ai.similar'), Sparkles, async () => { const d = await api(`/ai/flashcards/${quiz.id}/similar`, { method: 'POST', body: { count: 5 } }); setQuiz(d.quiz); toast(t('ai.added', { count: d.added }), 'success'); }],
                  ['fix', t('ai.fixAll'), Pencil, async () => { const d = await api(`/ai/flashcards/${quiz.id}/rewrite`, { method: 'POST', body: { action: 'fix' } }); setQuiz(d.quiz); toast(t('ai.fixed', { count: d.updated }), 'success'); }],
                  ['translate', t('ai.translate'), Languages, async () => setTranslate(true)],
                ].map(([k, label, I, fn]) => (
                  <button key={k} disabled={!!aiBusy || !cards.length} onClick={() => ai(k, fn)} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">
                    {aiBusy === k ? <Spinner className="h-4 w-4" /> : <I className="h-4 w-4" />}{label}
                  </button>
                ))}
              </div>
            )}
            {sessions.length > 0 && (
              <div>
                <div className="mb-2 text-sm font-semibold text-slate-600">{t('quiz:detail.pastSessions')}</div>
                <div className="card divide-y divide-slate-100">
                  {sessions.slice(0, 5).map((s) => (
                    <Link key={s.id} to={`/admin/reports/${s.id}`} className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-slate-50">
                      <ChartPie className="h-4 w-4 text-slate-400" />
                      <span className="flex-1">{fmtDate(s.created_at)} · {s.kind === 'homework' ? t('common:session.homework') : t('common:session.live')}</span>
                      <span className="text-slate-500">{t('quiz:detail.players', { count: s.participants })}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="card h-fit">
            <div className="border-b border-slate-100 px-4 py-3 text-sm text-slate-600">{t('count', { count: cards.length })}</div>
            <div className="divide-y divide-slate-100">
              {cards.map((q, i) => (
                <div key={q.id} className="px-4 py-3">
                  <div className="mb-2 text-xs font-semibold uppercase text-slate-400">{i + 1}. {t('card')}</div>
                  <CardRow q={q} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <Modal open={translate} onClose={() => setTranslate(false)} title={t('ai.translateTitle')} icon={<Languages className="h-5 w-5 text-violet-600" />}
        footer={<><button className="btn-outline" onClick={() => setTranslate(false)}>{t('common:actions.cancel')}</button><button className="btn-violet" disabled={aiBusy === 'tr'} onClick={() => ai('tr', async () => { const d = await api(`/ai/flashcards/${quiz.id}/rewrite`, { method: 'POST', body: { action: 'translate', language: lang } }); setQuiz(d.quiz); setTranslate(false); toast(t('ai.translated'), 'success'); })}>{aiBusy === 'tr' ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}{t('ai.translateBtn')}</button></>}
      >
        <p className="mb-3 text-sm text-slate-600">{t('ai.translateHint')}</p>
        <Select value={lang} onChange={(v) => setLang(v || 'Vietnamese')} options={LANGUAGES.map((v) => ({ value: v, label: languageLabel(v) }))} icon={Languages} />
      </Modal>
    </AdminLayout>
  );
}
