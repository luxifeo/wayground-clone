import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { one, tx } from '../db.js';
import { requireAuth } from '../auth.js';
import { translate } from '../i18n.js';
import { keepContext, log } from '../log.js';
import { insertQuestions, loadQuiz } from './quizzes.js';
import { BASE_SCHEMA, fromAI, valid } from './ai.js';
import {
  CROP_ROUNDS, MAX_CROP_ROUNDS, convertWorksheet, tidyPassage, createJob, cropFigure, detectPage, getJob, pool, preparePage, saveUpload, step, worksheetFigure, writeFromPhoto,
} from '../reading.js';

export const readingRouter = Router();
// images (or PDF pages) per reading test; a cap stays because the files are held in memory
const MAX_FILES = Math.max(1, parseInt(process.env.READING_MAX_FILES ?? '30', 10) || 30);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: MAX_FILES },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif|bmp|tiff)$/.test(file.mimetype)),
});
const TYPES = ['mcq', 'msq', 'tf', 'fill', 'dropdown', 'dragdrop', 'reorder', 'match', 'open'];
const int = (v, d, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d));

// quiz settings use these exact values (client/src/lib/constants.js)
const SUBJECTS = ['Mathematics', 'English', 'Science', 'Social Studies', 'History', 'Geography', 'Computers', 'World Languages', 'Physics', 'Chemistry', 'Biology', 'Arts', 'Physical Ed', 'Other'];
const SUBJECT_HINTS = [[/math|toán/i, 'Mathematics'], [/english|esl|tiếng anh/i, 'English'], [/physic|vật lý/i, 'Physics'], [/chemi|hoá|hóa/i, 'Chemistry'],
  [/biolog|sinh học/i, 'Biology'], [/history|lịch sử/i, 'History'], [/geograph|địa/i, 'Geography'], [/science|khoa học/i, 'Science'], [/comput|tin học/i, 'Computers'],
  [/art|mỹ thuật|âm nhạc|music/i, 'Arts'], [/social|xã hội/i, 'Social Studies'], [/language|tiếng|ngữ văn|văn|reading/i, 'World Languages']];
const subjectOf = (s) => (!s ? null : SUBJECTS.find((x) => x.toLowerCase() === String(s).toLowerCase()) || SUBJECT_HINTS.find(([re]) => re.test(s))?.[1] || null);
const ordinal = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'} Grade`;
export function gradeOf(g) {
  if (!g) return null;
  if (/^(\d{1,2}(st|nd|rd|th) Grade|Kindergarten|University|Professional Development)$/.test(g)) return g;
  if (/kinder|mẫu giáo|preschool/i.test(g)) return 'Kindergarten';
  if (/univers|college|đại học/i.test(g)) return 'University';
  // only a number that names a grade: "6th-8th Grade" -> 6th, "Lớp 4" -> 4th, "Grade 3" -> 3rd; a course name ("Teens 1A") is no grade
  const m = String(g).match(/(?:grade|lớp|khối|class)\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\b|^\s*(\d{1,2})\s*$/i);
  const n = m ? parseInt(m[1] || m[2] || m[3], 10) : NaN;
  return n >= 1 && n <= 12 ? ordinal(n) : null;
}

readingRouter.get('/ai/reading/config', requireAuth, (_req, res) => {
  res.json({ cropRounds: CROP_ROUNDS, maxCropRounds: MAX_CROP_ROUNDS, maxFiles: MAX_FILES });
});

readingRouter.post('/ai/reading', requireAuth, keepContext(upload.array('files', MAX_FILES)), async (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Upload at least one image' });
  const b = req.body || {};
  if (b.quizId) {
    const quiz = await one('SELECT owner_id FROM quizzes WHERE id=$1', [b.quizId]);
    if (!quiz || quiz.owner_id !== req.user.id) return res.status(404).json({ error: 'Quiz not found' });
  }
  const types = String(b.types || 'mcq,tf,fill').split(',').map((s) => s.trim()).filter((s) => TYPES.includes(s));
  const opts = {
    mode: ['worksheet', 'photo'].includes(b.mode) ? b.mode : 'auto',
    language: String(b.language || '').slice(0, 40) || null,
    grade: String(b.grade || '').slice(0, 40) || null,
    subject: String(b.subject || '').slice(0, 40) || null,
    genre: String(b.genre || 'nonfiction'),
    paragraphs: int(b.paragraphs, 4, 2, 8),
    questions: int(b.questions, 6, 2, 15),
    types: types.length ? types : ['mcq', 'tf', 'fill'],
    words: String(b.words || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20),
    crossword: b.crossword === 'true' || b.crossword === true,
    topic: String(b.topic || '').slice(0, 500),
    cropRounds: int(b.cropRounds, CROP_ROUNDS, 0, MAX_CROP_ROUNDS),
    quizId: b.quizId ? Number(b.quizId) : null,
  };
  const lang = /^vi\b/i.test(String(req.headers['accept-language'] || '')) ? 'vi' : 'en';
  const job = createJob(req.user.id, lang, opts.mode);
  const t0 = Date.now();
  log.info('ai.reading.start', {
    job: job.id, mode: opts.mode, quiz: opts.quizId, files: files.map((f) => ({ name: f.originalname.slice(0, 120), type: f.mimetype, size: f.size })),
  }, req);
  run(job, files.map((f) => f.buffer), opts, req.user.id).then(() => {
    log.info('ai.reading.done', { job: job.id, kind: job.kind, ...job.result, figures: job.figures.map((f) => f.url), ms: Date.now() - t0 }, req);
  }, (e) => {
    log.error('ai.reading.failed', { job: job.id, ms: Date.now() - t0, err: e }, req);
    job.status = 'error';
    job.error = e.message || 'AI request failed';
    job.steps.forEach((s) => { if (s.status === 'running') s.status = 'error'; });
  });
  res.json({ jobId: job.id });
});

readingRouter.get('/ai/jobs/:id', requireAuth, (req, res) => {
  const job = getJob(req.params.id);
  if (!job || job.userId !== req.user.id) return res.status(404).json({ error: 'Job not found' });
  const { userId: _u, created: _c, lang: _l, ...pub } = job;
  res.json({ ...pub, error: job.error && translate(job.error, job.lang) });
});

/** The reading texts a worksheet exercise points at: "textRef" is one id or a list of ids. */
export function textsOf(ps, texts) {
  return [...new Set([ps?.textRef].flat().filter((x) => x != null).map(String))].map((id) => texts.get(id)).filter(Boolean);
}

/** One text as is; several texts each under its printed title ("TEXT A - Hanoi Night Food Market"). */
export function joinTexts(refs) {
  if (refs.length === 1) return String(refs[0].text).trim();
  return refs.map((t) => [String(t.title || '').trim(), String(t.text).trim()].filter(Boolean).join('\n\n')).join('\n\n');
}

/** Short progress texts written by the server, in the teacher's language. */
const say = (job, en, vi) => (job.lang === 'vi' ? vi : en);

async function run(job, buffers, opts, userId) {
  // 1. pages at their original resolution
  step(job, 'upload', 'running');
  const pages = await Promise.all(buffers.map((b) => preparePage(b)));
  step(job, 'upload', 'done', pages.map((p, i) => `${say(job, 'Image', 'Ảnh')} ${i + 1}: ${p.width}×${p.height}px`).join(' · '));

  // 2. worksheet or photo?
  step(job, 'detect', 'running', say(job, 'Looking at the images…', 'Đang xem các ảnh…'));
  const detected = await pool(pages, 3, async (p) => (opts.mode === 'photo' ? { kind: 'photo', figures: [] } : detectPage(p)));
  pages.forEach((p, i) => {
    const d = detected[i] || { kind: 'photo', figures: [] };
    p.kind = opts.mode === 'worksheet' ? 'worksheet' : d.kind === 'worksheet' ? 'worksheet' : 'photo';
    p.figures = p.kind === 'worksheet' ? d.figures || [] : [];
    p.meta = d;
  });
  job.kind = pages.every((p) => p.kind === 'worksheet') ? 'worksheet' : pages.every((p) => p.kind === 'photo') ? 'photo' : 'mixed';
  step(job, 'detect', 'done', pages.map((p, i) => `${say(job, 'Image', 'Ảnh')} ${i + 1}: ${p.kind === 'worksheet'
    ? say(job, `worksheet, ${p.figures.length} figure(s)`, `phiếu bài tập, ${p.figures.length} hình`)
    : say(job, 'photo', 'ảnh thường')}`).join(' · '));

  // 3. crop + review every figure
  const allFigs = pages.flatMap((p, pi) => p.figures.map((f) => ({ page: p, pi, f })));
  if (!allFigs.length) step(job, 'crop', 'skipped');
  else {
    step(job, 'crop', 'running', say(job, `Cropping ${allFigs.length} figure(s)…`, `Đang cắt ${allFigs.length} hình…`));
    await pool(allFigs, 3, async ({ page, pi, f }) => {
      const view = { id: `${pi + 1}-${f.id}`, page: pi + 1, what: f.what, url: null, rounds: [] };
      job.figures.push(view);
      try {
        const out = await cropFigure(page, f, opts.cropRounds, (r) => view.rounds.push({ url: r.url, verdict: r.verdict }));
        f.url = out.url;
        view.url = out.url;
      } catch (e) {
        // pool() swallows errors: without this the figure stays "Cropping…" forever and nothing is logged
        log.warn('ai.reading.crop_failed', { job: job.id, figure: view.id, box: f.box, err: e.message });
        view.failed = true;
      }
    });
    const reviewed = job.figures.reduce((a, f) => a + f.rounds.length, 0);
    step(job, 'crop', 'done', say(job, `${allFigs.length} figure(s), ${reviewed} review round(s)`, `${allFigs.length} hình, ${reviewed} lượt soát`));
  }

  // 4. write passages for photos / convert worksheets
  const photos = pages.filter((p) => p.kind === 'photo');
  if (!photos.length) step(job, 'write', 'skipped');
  step(job, 'questions', 'running');
  const schema = BASE_SCHEMA;
  // all worksheet pages of the upload are one task (a reading text on page 1 serves exercises on later pages),
  // placed where its first page is; each photo is its own task
  const sheets = pages.filter((p) => p.kind === 'worksheet');
  const tasks = pages.flatMap((p) => (p.kind === 'photo' ? [{ pages: [p] }] : p === sheets[0] ? [{ pages: sheets, worksheet: true }] : []));
  const nums = (ps) => ps.map((p) => pages.indexOf(p) + 1).join(', ');
  const convert = async (ps) => {
    step(job, 'questions', 'running', say(job, `Converting the exercises on image(s) ${nums(ps)}…`, `Đang chuyển các bài tập ở ảnh ${nums(ps)}…`));
    return convertWorksheet(ps, { ...opts, schema });
  };
  const results = await pool(tasks, 2, async (tk) => {
    if (tk.worksheet) {
      // a combined request that fails (too long for the model) falls back to one request per page
      const r = await convert(tk.pages).catch((e) => {
        if (tk.pages.length === 1) throw e;
        log.warn('ai.reading.combined_failed', { job: job.id, pages: tk.pages.length, err: e.message });
        return null;
      });
      if (r || tk.pages.length === 1) return [{ pages: tk.pages, r }];
      return pool(tk.pages, 2, async (p) => ({ pages: [p], r: await convert([p]) }));
    }
    const [p] = tk.pages;
    step(job, 'write', 'running', say(job, `Writing a passage about image ${pages.indexOf(p) + 1}…`, `Đang viết bài đọc cho ảnh ${pages.indexOf(p) + 1}…`));
    // the photo itself illustrates its passage
    const small = await sharp(p.buf).resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    p.photoUrl = saveUpload(small);
    return [{ pages: [p], r: await writeFromPhoto(p, { ...opts, language: opts.language || 'English', schema }) }];
  });
  if (photos.length) step(job, 'write', 'done', say(job, `${photos.length} passage(s) written`, `Đã viết ${photos.length} bài đọc`));

  // 5. flatten passages -> questions with passage fields
  const list = [];
  let title = null; let subject = opts.subject; let grade = opts.grade; let language = opts.language;
  let pid = 0;
  const parts = results.flatMap((x) => x || [null]);
  for (const part of parts) {
    const r = part?.r;
    if (!r) continue;
    const [p] = part.pages;
    title ||= r.title || p.meta?.title;
    subject ||= r.subject || p.meta?.subject || null;
    grade ||= r.grade || p.meta?.grade || null;
    language ||= r.language || p.meta?.language || null;
    // a reading text shared by several exercises: one passageId, created when first used and titled after the text.
    // Several texts (Text A/B/C) are one passage per exercise, titled after the exercise: "Text A" would name only one of them
    const texts = new Map((Array.isArray(r.texts) ? r.texts : []).filter((t) => t?.id && String(t.text || '').trim()).map((t) => [String(t.id), t]));
    const passages = (Array.isArray(r.passages) ? r.passages : []).map(tidyPassage);
    const unused = texts.size && !passages.some((ps) => textsOf(ps, texts).length);
    if (unused) log.warn('ai.reading.texts_unreferenced', { job: job.id, texts: texts.size, passages: passages.length });
    const shared = new Map();
    for (const ps of passages) {
      // no exercise points at a text (seen with Text A/B/C asked about together): every exercise without its own text gets all of them
      const refs = textsOf(ps, texts).length ? textsOf(ps, texts) : unused && !String(ps.text || '').trim() ? [...texts.values()] : [];
      let extra;
      if (refs.length) {
        const one = refs.length === 1;
        const key = one ? refs[0].id : ps;
        if (!shared.has(key)) {
          pid += 1;
          const title = one ? refs[0].title : ps.title;
          shared.set(key, { passageId: `p${pid}`, passageTitle: String(title || '').slice(0, 300) || null, passage: joinTexts(refs), passageImage: null });
        }
        extra = shared.get(key);
      } else {
        pid += 1;
        const fig = p.kind === 'worksheet' ? worksheetFigure(part.pages, ps.figure) : null;
        extra = {
          passageId: `p${pid}`, passageTitle: String(ps.title || '').slice(0, 300) || null,
          passage: String(ps.text || '').trim(), passageImage: fig?.url || (p.kind === 'photo' ? p.photoUrl : null) || null,
        };
      }
      for (const raw of Array.isArray(ps.questions) ? ps.questions : []) {
        const q = fromAI(raw);
        q.extra = { ...(q.extra || {}), ...extra };
        if (valid(q)) list.push(q);
      }
    }
  }
  const failed = parts.filter((x) => !x?.r).length;
  if (!list.length) throw new Error('The AI did not return any usable questions. Try again.');
  step(job, 'questions', 'done', say(job, `${list.length} question(s) in ${pid} passage(s)`, `${list.length} câu hỏi trong ${pid} bài đọc`)
    + (failed ? say(job, ` · ${failed} image(s) failed`, ` · ${failed} ảnh bị lỗi`) : ''));

  // 6. save
  step(job, 'save', 'running');
  let quizId = opts.quizId;
  await tx(async (c) => {
    if (!quizId) {
      const r = await c.query(
        'INSERT INTO quizzes(owner_id,title,subject,grade,language,source) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
        [userId, String(title || say(job, 'Reading test', 'Bài thi đọc')).slice(0, 64), subjectOf(subject), gradeOf(grade), language || 'English', 'ai-reading']);
      quizId = r.rows[0].id;
      await insertQuestions(c, quizId, list, 0);
    } else await insertQuestions(c, quizId, list);
  });
  const quiz = await loadQuiz(quizId);
  job.result = { quizId, added: list.length, title: quiz?.title };
  step(job, 'save', 'done', say(job, `${list.length} question(s) saved`, `Đã lưu ${list.length} câu hỏi`));
  job.status = 'done';
}
