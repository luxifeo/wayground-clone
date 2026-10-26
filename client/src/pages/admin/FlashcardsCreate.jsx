import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import {
  ArrowLeft, AlignLeft, FileText, PenLine, Globe, Sparkles, Pencil, Upload, X, Image as ImageIcon, SlidersHorizontal, Link2, AlertTriangle,
} from 'lucide-react';
import { api, post } from '../../lib/api.js';
import { GRADES, LANGUAGES, SUBJECTS } from '../../lib/constants.js';
import { Select, useToast } from '../../components/ui.jsx';
import { gradeLabel, languageLabel, subjectLabel } from '../../i18n/index.js';

const TABS = [['paste', AlignLeft], ['document', FileText], ['topic', PenLine], ['article', Globe]];
const COUNTS = ['auto', 10, 15, 20, 30];
const TIPS = ['reading', 'terms', 'writing', 'checking']; // flashcards:create.tips.<key>

export default function FlashcardsCreate() {
  const nav = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const { t } = useTranslation('flashcards');
  const folderId = params.get('folder');
  const [tab, setTab] = useState('paste');
  const [text, setText] = useState('');
  const [topic, setTopic] = useState('');
  const [url, setUrl] = useState('');
  const [files, setFiles] = useState([]);
  const [count, setCount] = useState('auto');
  const [language, setLanguage] = useState('English');
  const [subject, setSubject] = useState(null);
  const [grade, setGrade] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tip, setTip] = useState(0);
  const [status, setStatus] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => { api('/ai/status').then(setStatus).catch(() => setStatus({ ok: false })); }, []);
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(() => setTip((x) => (x + 1) % TIPS.length), 2500);
    return () => clearInterval(timer);
  }, [busy]);

  const scratch = async () => {
    try {
      const { quiz } = await post('/quizzes', { kind: 'flashcards', folder_id: folderId || null });
      nav(`/admin/quiz/${quiz.id}/edit?new=1`);
    } catch (e) { toast(e.message, 'error'); }
  };

  const addFiles = (list) => setFiles((x) => [...x, ...Array.from(list)].slice(0, 10));

  const canGo = { paste: text.trim().length > 1, document: files.length > 0, topic: topic.trim().length > 2, article: /^https?:\/\/\S+\.\S+/.test(url.trim()) }[tab];

  const generate = async () => {
    const form = new FormData();
    if (tab === 'paste') form.append('text', text);
    if (tab === 'topic' || tab === 'document') form.append('topic', topic);
    if (tab === 'article') form.append('url', url.trim());
    if (tab === 'document') files.forEach((f) => form.append('files', f));
    form.append('count', count);
    form.append('language', language);
    if (subject) form.append('subject', subject);
    if (grade) form.append('grade', grade);
    if (folderId) form.append('folderId', folderId);
    setBusy(true);
    try {
      const d = await api('/ai/flashcards', { method: 'POST', form });
      toast(t('create.generated', { count: d.added }), 'success');
      nav(`/admin/quiz/${d.quiz.id}/edit`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };

  const prefs = (
    <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
      <div className="flex flex-wrap items-center gap-3 bg-slate-50 px-4 py-3">
        <span className="flex items-center gap-2 font-semibold"><SlidersHorizontal className="h-4 w-4" />{t('create.prefs')}</span>
        <span className="ml-auto flex items-center gap-2 text-sm text-slate-600">{t('create.outputLanguage')}
          <Select className="w-44" value={language} onChange={(v) => setLanguage(v || 'English')} options={LANGUAGES.map((v) => ({ value: v, label: languageLabel(v) }))} />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-4 py-3">
        <span className="text-sm font-semibold">{t('create.number')}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {COUNTS.map((c) => (
            <button key={c} type="button" onClick={() => setCount(c)} className={`chip min-w-[3rem] justify-center ${count === c ? 'border-violet-450 bg-violet-50 text-violet-700' : ''}`}>{c === 'auto' ? t('create.auto') : c}</button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-4 py-3">
        <span className="text-sm font-semibold">{t('create.subjectGrade')}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Select className="w-48" value={subject} onChange={setSubject} placeholder={t('create.anySubject')} options={SUBJECTS.map((v) => ({ value: v, label: subjectLabel(v) }))} />
          <Select className="w-48" value={grade} onChange={setGrade} placeholder={t('create.anyGrade')} options={GRADES.map((v) => ({ value: v, label: gradeLabel(v) }))} />
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-full flex-col bg-slate-50">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <button onClick={() => nav(-1)} title={t('common:actions.back')} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" /></button>
        <h1 className="font-semibold">{t('create.pageTitle')}</h1>
      </header>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 p-4 md:flex-row">
        <aside className="card h-fit shrink-0 p-4 md:w-64">
          <div className="mb-3 text-lg font-bold">{t('create.title')}</div>
          <div className="flex items-center gap-3 rounded-xl bg-violet-50 px-3 py-3 font-semibold text-slate-800 ring-1 ring-violet-200"><Sparkles className="h-5 w-5 text-violet-600" />{t('create.withAI')}</div>
          <button onClick={scratch} className="mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold text-slate-800 hover:bg-slate-50"><Pencil className="h-5 w-5 text-brand-500" />{t('create.scratch')}</button>
        </aside>

        <section className="card min-w-0 flex-1">
          <div className="flex border-b border-slate-200">
            {TABS.map(([k, I]) => (
              <button key={k} onClick={() => setTab(k)} disabled={busy} className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-3 text-sm font-semibold ${tab === k ? 'border-violet-450 text-violet-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}><I className="h-4 w-4" /><span className="hidden sm:inline">{t(`create.tabs.${k}`)}</span></button>
            ))}
          </div>
          {busy ? (
            <div className="flex flex-col items-center gap-4 py-24">
              <div className="relative h-16 w-16">
                <div className="absolute inset-0 animate-ping rounded-full bg-violet-200" />
                <div className="relative grid h-16 w-16 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-brand-500 text-white"><Sparkles className="h-7 w-7" /></div>
              </div>
              <div className="font-semibold">{t(`create.tips.${TIPS[tip]}`)}</div>
              <div className="text-xs text-slate-500">{t('create.working')}</div>
            </div>
          ) : (
            <div className="p-5 sm:p-6">
              {status && !status.ok && (
                <div className="mb-4 flex gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <div><Trans ns="ai" i18nKey="unreachable" values={{ baseUrl: status.baseUrl, error: status.error }} components={{ b: <b />, code: <code /> }} /></div>
                </div>
              )}
              <div className="mb-3 font-semibold">{t(`create.heading.${tab}`)}</div>
              {tab === 'paste' && (
                <>
                  <textarea className="input min-h-[220px] font-mono text-[13px]" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('create.pastePlaceholder')} />
                  <div className="mt-2 text-xs text-slate-500">{t('create.pasteTip')}</div>
                </>
              )}
              {tab === 'document' && (
                <>
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
                    className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 py-10 text-center"
                  >
                    <Upload className="h-8 w-8 text-slate-400" />
                    <div className="font-semibold">{t('create.drop')}</div>
                    <div className="text-xs text-slate-400">{t('create.or')}</div>
                    <button className="btn-violet" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" />{t('create.uploadDevice')}</button>
                    <div className="mt-1 text-xs text-slate-500">{t('create.formats')}</div>
                    <input ref={fileRef} hidden type="file" multiple accept=".pdf,.docx,.txt,.md,image/*" onChange={(e) => addFiles(e.target.files)} />
                  </div>
                  {files.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {files.map((f, i) => (
                        <li key={i} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                          {f.type.startsWith('image/') ? <ImageIcon className="h-4 w-4 text-violet-500" /> : <FileText className="h-4 w-4 text-violet-500" />}
                          <span className="flex-1 truncate">{f.name}</span>
                          <span className="text-xs text-slate-400">{Math.round(f.size / 1024)} KB</span>
                          <button title={t('create.removeFile')} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="h-4 w-4 text-slate-400" /></button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <input className="input mt-3" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t('create.instructions')} />
                </>
              )}
              {tab === 'topic' && <input className="input py-3" autoFocus value={topic} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && canGo && generate()} placeholder={t('create.topicPlaceholder')} />}
              {tab === 'article' && (
                <div className="relative">
                  <Link2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input className="input py-3 pl-9" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && canGo && generate()} placeholder={t('create.urlPlaceholder')} />
                </div>
              )}
              {prefs}
              <div className="mt-5 flex justify-end">
                <button className="btn-violet px-5 py-2.5" disabled={!canGo} onClick={generate}><Sparkles className="h-4 w-4" />{t('create.generate')}</button>
              </div>
              <div className="mt-6 text-center text-xs text-slate-400">{t('create.poweredBy')}</div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
