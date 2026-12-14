import { Router } from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import pdf from 'pdf-parse/lib/pdf-parse.js';
import { one, many, tx } from '../db.js';
import { requireAuth } from '../auth.js';
import { chatJson, llmStatus, LLMError } from '../llm.js';
import { loadQuiz, insertQuestions, folderTarget } from './quizzes.js';
import { applyGrade } from './sessions.js';
import { computeScore, normalizeQuestion, questionProblems } from '../grading.js';
import { broadcast } from '../realtime.js';
import { searchImages, downloadImage, pool, imageRef } from '../images.js';
import { keepContext, log, redact } from '../log.js';

export const aiRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 10 } });

const MAX_TEXT = 30000;

/** Question shapes the model may answer with, then the notes on them; `type: null` lines apply to every type. */
const SCHEMA_LINES = [
  { type: 'mcq', text: '{"type":"mcq","text":"question","options":["A","B","C","D"],"correct":[index of the right option],"explanation":"why","time_limit":30}' },
  { type: 'msq', text: '{"type":"msq","text":"question (more than one answer)","options":["A","B","C","D"],"correct":[indexes of ALL right options],"explanation":"why","time_limit":45}' },
  { type: 'tf', text: '{"type":"tf","text":"statement","correct":true,"explanation":"why","time_limit":20}' },
  { type: 'fill', text: '{"type":"fill","text":"sentence with a blank shown as ____","accepted":["answer","alternative spelling"],"explanation":"why","time_limit":45}' },
  { type: 'fill', text: '{"type":"fill","text":"question; the student copies a phrase from the text","accepted":["shortest key phrase that must appear"],"match":"contains","explanation":"why","time_limit":60}' },
  { type: 'hottext', text: '{"type":"hottext","text":"instruction, e.g. Click the keywords in the question.","source":"the sentence or text the student clicks in","unit":"word","correct":["each word to select, exactly as in source"],"time_limit":45}' },
  { type: 'open', text: '{"type":"open","text":"open question","sample":"a model answer","time_limit":120}' },
  { type: 'poll', text: '{"type":"poll","text":"opinion question","options":["A","B","C"],"time_limit":20}' },
  { type: 'reorder', text: '{"type":"reorder","text":"Put the words in the correct order to make a sentence.","sentence":"the correct sentence (3-8 words)","explanation":"why","time_limit":60}' },
  { type: 'reorder', text: '{"type":"reorder","text":"put these in the right order","items":["first","second","third","fourth"],"explanation":"why","time_limit":60}' },
  { type: 'match', text: '{"type":"match","text":"match the pairs","pairs":[{"left":"term","right":"definition"}],"explanation":"why","time_limit":60}' },
  { type: 'dropdown', text: '{"type":"dropdown","text":"Sentence where each gap is written as [[1]], [[2]] ...","blanks":[{"options":["right word","wrong","wrong"],"correct":0}],"time_limit":60}' },
  { type: 'dragdrop', text: '{"type":"dragdrop","text":"Sentence where each gap is written as [[1]], [[2]] ...","blanks":["word for gap 1","word for gap 2"],"distractors":["extra wrong word"],"time_limit":60}' },
  { type: 'categorize', text: '{"type":"categorize","text":"Sort the items into the right group","categories":["Group A","Group B"],"items":[{"text":"item","category":0}],"time_limit":60}' },
  { type: 'math', text: '{"type":"math","text":"Simplify 2(x+3)","accepted":["2x+6"],"explanation":"why","time_limit":60}' },
  { type: 'crossword', text: '{"type":"crossword","text":"instruction","words":[{"answer":"word to write in the grid","clue":"clue shown to the student"}]}' },
  { type: null, text: 'Indexes in "correct" are 0-based. Options must be short, plausible and only one correct for mcq.' },
  { type: 'reorder', text: 'For word order give ONLY "sentence" (the correct sentence; we split and shuffle it). Use "items" only to order things that are not one sentence (steps, events, numbers), listed in the CORRECT order.' },
  { type: 'fill', text: '"match":"contains" marks a typed answer right when it holds one of the "accepted" phrases (a few extra words around it are fine); use it when the student copies words from the text. Keep each accepted phrase short (2-6 words) so different ways of copying still contain it.' },
  { type: 'fill', text: '"aiGrade":true on a "fill" lets an AI judge the meaning of an answer that matches none of the "accepted" phrases; use it when students answer in their own words.' },
  { type: 'hottext', text: 'For "hottext" use "unit":"sentence" to make the student pick whole sentences of "source" instead of words.' },
];

/** Schema with only the given types (all when omitted): the model uses any shape it is shown, whatever the instructions say. */
export function schemaFor(types) {
  const lines = SCHEMA_LINES.filter((l) => !types || l.type === null || types.includes(l.type));
  return ['Each question is a JSON object using ONE of these shapes:', ...lines.map((l) => l.text)].join('\n');
}

/** Every shape (shared with the reading test generator). */
export const BASE_SCHEMA = schemaFor();

const ILLUSTRATION_SCHEMA = `Every question also has "illustration": a picture that shows the situation of the question, described as
{"object":"main concrete thing (noun)","action":"what it is doing (verb-ing) or null","setting":"where, or null","avoid":["ENGLISH words of the correct answer"],"queries":["most specific","more general","most general"]}
"queries" are 1-4 ENGLISH words each (nouns, adjectives, -ing verbs; no articles, no question words, no abstract words), built from object + action + setting; add "diagram" or "map" only when that fits better than a photo. The picture must NEVER show or name the correct answer (for "Which animal changes colour?" use "rainforest branch", not "chameleon"). Use "illustration": null when no real picture would help (pure arithmetic, grammar rules, abstract definitions).
Example: "Nam đang đá bóng ở đâu?" (answer "sân trường") -> "illustration":{"object":"boy","action":"kicking football","setting":null,"avoid":["school","yard"],"queries":["boy kicking football","children playing football","football"]}`;

const QUESTION_SCHEMA = `${BASE_SCHEMA}\n${ILLUSTRATION_SCHEMA}`;

export const SYSTEM = 'You are an expert teacher who writes high quality assessment questions. You always answer with valid JSON only, no markdown, no commentary.';

const TYPE_NAMES = {
  mcq: 'multiple choice', msq: 'multi-select', tf: 'true/false', fill: 'fill in the blank',
  open: 'open ended', poll: 'poll', reorder: 'reorder', match: 'match',
  dropdown: 'dropdown blanks', dragdrop: 'drag and drop blanks', categorize: 'categorize', math: 'math response',
  crossword: 'crossword', hottext: 'select words',
};

/** Same split as the editor's tokenizeHot (client/src/components/editor/bodies.jsx): unit ids u0, u1 ... */
export const hotUnits = (source, unit) => (unit === 'sentence' ? source.split(/(?<=[.!?])\s+/) : source.split(/\s+/))
  .filter(Boolean).map((t, i) => ({ id: `u${i}`, text: t }));
const HOT_STOP = new Set(['a', 'an', 'the', 'in', 'on', 'at', 'to', 'of', 'for', 'with', 'by', 'from', 'and', 'or', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'his', 'her', 'their', 'its']);
const hotKey = (s) => String(s).toLowerCase().replace(/[‘’ʼ`]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim();

function rid() { return Math.random().toString(36).slice(2, 8); }

/** "You should clean your room." -> words; the final punctuation is dropped, it would give the last word away. */
export const splitSentence = (s) => String(s).trim().replace(/[.!?…]+$/, '').split(/\s+/).filter(Boolean);

/** Convert the compact AI shape into our question format. */
export function fromAI(raw) {
  const type = TYPE_NAMES[raw?.type] ? raw.type : 'mcq';
  const base = {
    type, text: String(raw.text || raw.question || '').trim(), explanation: raw.explanation || null,
    time_limit: parseInt(raw.time_limit, 10) || ({ open: 120, reorder: 60, match: 60, msq: 45, fill: 45, tf: 20, poll: 20 }[type] || 30),
    points: parseInt(raw.points, 10) || 1,
    // raw illustration plan from the generator; parsed by toPlan() in attachImages
    imagePlan: raw.illustration === null ? { queries: null }
      : raw.illustration && typeof raw.illustration === 'object' ? raw.illustration
        : typeof raw.image_query === 'string' ? { queries: [raw.image_query] } : null,
  };
  const toIdx = (c, opts) => {
    if (typeof c === 'number') return c;
    if (typeof c === 'string') {
      if (/^\d+$/.test(c)) return parseInt(c, 10);
      const i = opts.findIndex((o) => String(o).trim().toLowerCase() === c.trim().toLowerCase());
      if (i >= 0) return i;
      if (/^[A-Z]$/i.test(c)) return c.toUpperCase().charCodeAt(0) - 65;
    }
    return -1;
  };
  if (['mcq', 'msq', 'poll'].includes(type)) {
    const opts = (raw.options || []).map((o) => (typeof o === 'object' ? o.text : o)).map(String);
    const options = opts.map((t) => ({ id: rid(), text: t }));
    let correct = Array.isArray(raw.correct) ? raw.correct : raw.correct !== undefined ? [raw.correct] : [];
    correct = correct.map((c) => toIdx(c, opts)).filter((i) => i >= 0 && i < options.length);
    if (type === 'mcq' && correct.length > 1) base.type = 'msq';
    return { ...base, options, answer: type === 'poll' ? null : correct.map((i) => options[i].id) };
  }
  if (type === 'tf') {
    const c = raw.correct;
    const isTrue = Array.isArray(c) ? String(c[0]).toLowerCase() === 'true' || c[0] === 0 : String(c).toLowerCase() === 'true';
    return { ...base, answer: [isTrue ? 'true' : 'false'] };
  }
  if (type === 'dropdown') {
    let i = 0; const ids = [];
    const text = base.text.replace(/\[\[[^\]]*\]\]|_{3,}/g, () => { const id = `b${++i}`; ids.push(id); return `[[${id}]]`; });
    const options = ids.map((id, k) => {
      const b = (raw.blanks || [])[k] || {};
      const choices = (b.options || []).map((t) => ({ id: rid(), text: String(t) }));
      const ci = toIdx(b.correct ?? 0, b.options || []);
      return { id, choices, correct: choices[ci >= 0 ? ci : 0]?.id };
    });
    return { ...base, text, options };
  }
  if (type === 'dragdrop') {
    let i = 0; const ids = [];
    const text = base.text.replace(/\[\[[^\]]*\]\]|_{3,}/g, () => { const id = `b${++i}`; ids.push(id); return `[[${id}]]`; });
    return { ...base, text, options: ids.map((id, k) => ({ id, answer: String((raw.blanks || [])[k] ?? '') })), extra: { distractors: (raw.distractors || []).map(String) } };
  }
  if (type === 'categorize') {
    const cats = (raw.categories || []).map((n) => ({ id: rid(), name: String(n) }));
    const options = (raw.items || []).map((it) => ({ id: rid(), text: String(it.text ?? it), cat: cats[toIdx(it.category ?? 0, (raw.categories || []))]?.id || cats[0]?.id }));
    return { ...base, options, extra: { categories: cats } };
  }
  if (type === 'math') {
    const acc = raw.accepted || raw.correct || [];
    return { ...base, answer: { accepted: (Array.isArray(acc) ? acc : [acc]).map(String) } };
  }
  if (type === 'fill') {
    const acc = raw.accepted || raw.answers || raw.correct || [];
    const out = { ...base, answer: { accepted: (Array.isArray(acc) ? acc : [acc]).map(String) } };
    if (raw.match === 'contains') out.extra = { match: 'contains' };
    if (raw.aiGrade === true) out.extra = { ...out.extra, aiGrade: true };
    // several gaps in one answer box: students separate the words with "/" or "-" as often as with a space
    if (raw.separators === true || (String(base.text).match(/_{2,}/g) || []).length >= 2) out.extra = { ...out.extra, separators: true };
    return out;
  }
  if (type === 'hottext') {
    const unit = raw.unit === 'sentence' ? 'sentence' : 'word';
    const source = String(raw.source || '').trim();
    const options = hotUnits(source, unit);
    const keys = options.map((u) => hotKey(u.text));
    const picked = new Set();
    // each wanted word/sentence selects the first unit with the same text that is not selected yet ("nine o'clock" -> 2 words)
    const wanted = (Array.isArray(raw.correct) ? raw.correct : [raw.correct]).filter((x) => x != null).map(hotKey).filter(Boolean);
    // keywords from a phrase ("washes the dishes") lose their function words; a lone function word stays
    const words = wanted.flatMap((s) => s.split(' '));
    const content = words.filter((w) => !HOT_STOP.has(w));
    for (const w of unit === 'word' ? (content.length ? content : words) : wanted) {
      const i = keys.findIndex((k, j) => !picked.has(j) && (k === w || (unit === 'sentence' && (k.includes(w) || w.includes(k)))));
      if (i >= 0) picked.add(i);
    }
    return {
      ...base, text: base.text || source, options, answer: [...picked].sort((a, b) => a - b).map((i) => options[i].id), extra: { source, unit },
    };
  }
  if (type === 'open') return { ...base, answer: { sample: raw.sample || null } };
  if (type === 'reorder') {
    // word order comes as the correct sentence: models tend to scramble "items" themselves
    const words = typeof raw.sentence === 'string' ? splitSentence(raw.sentence) : [];
    const items = words.length >= 2 ? words : (raw.items || raw.options || []);
    return { ...base, options: items.map((t) => ({ id: rid(), text: String(t) })) };
  }
  if (type === 'match') {
    return { ...base, options: (raw.pairs || []).map((p) => ({ id: rid(), left: String(p.left ?? ''), right: String(p.right ?? '') })) };
  }
  if (type === 'crossword') {
    const list = Array.isArray(raw.words) ? raw.words : Array.isArray(raw.entries) ? raw.entries : [];
    return { ...base, options: list.map((w) => ({ id: rid(), answer: String(w.answer ?? w.word ?? ''), clue: String(w.clue ?? '') })) };
  }
  return base;
}

/** Turn a stored question back into the compact AI shape (for context). */
function toAI(q) {
  const out = { type: q.type, text: q.text };
  if (['mcq', 'msq', 'poll'].includes(q.type)) {
    out.options = q.options.map((o) => o.text);
    if (q.type !== 'poll') out.correct = q.options.map((o, i) => ((q.answer || []).includes(o.id) ? i : -1)).filter((i) => i >= 0);
  }
  if (q.type === 'tf') out.correct = (q.answer || [])[0] === 'true';
  if (q.type === 'fill') {
    out.accepted = q.answer?.accepted || [];
    if (q.extra?.match === 'contains') out.match = 'contains';
    if (q.extra?.aiGrade) out.aiGrade = true;
    if (q.extra?.separators) out.separators = true;
  }
  if (q.type === 'hottext') {
    out.source = q.extra?.source || '';
    out.unit = q.extra?.unit || 'word';
    out.correct = (q.options || []).filter((u) => (q.answer || []).includes(u.id)).map((u) => u.text);
  }
  if (q.type === 'open') out.sample = q.answer?.sample || '';
  if (q.type === 'reorder') out.items = q.options.map((o) => o.text);
  if (q.type === 'match') out.pairs = q.options.map((p) => ({ left: p.left, right: p.right }));
  if (q.type === 'crossword') out.words = (q.options || []).map((w) => ({ answer: w.answer, clue: w.clue }));
  if (q.type === 'math') out.accepted = q.answer?.accepted || [];
  if (q.type === 'dropdown') out.blanks = q.options.map((b) => ({ options: b.choices.map((c) => c.text), correct: b.choices.findIndex((c) => c.id === b.correct) }));
  if (q.type === 'dragdrop') { out.blanks = q.options.map((b) => b.answer); out.distractors = q.extra?.distractors || []; }
  if (q.type === 'categorize') {
    const cats = q.extra?.categories || [];
    out.categories = cats.map((c) => c.name);
    out.items = q.options.map((i) => ({ text: i.text, category: cats.findIndex((c) => c.id === i.cat) }));
  }
  if (q.extra?.passage) out.passage = q.extra.passage;
  if (q.explanation) out.explanation = q.explanation;
  return out;
}

export const valid = (q) => { const n = normalizeQuestion(q); return n.text.trim() && questionProblems(n).length === 0; };

async function extractSources(files = [], url) {
  const texts = []; const images = [];
  for (const f of files) {
    const name = f.originalname.toLowerCase();
    if (f.mimetype.startsWith('image/')) {
      images.push(`data:${f.mimetype};base64,${f.buffer.toString('base64')}`);
    } else if (name.endsWith('.pdf') || f.mimetype === 'application/pdf') {
      const data = await pdf(f.buffer);
      if (!data.text.trim()) throw new LLMError(`"${f.originalname}" looks like a scanned PDF with no text. Upload page images instead.`);
      texts.push(`# ${f.originalname}\n${data.text}`);
    } else if (name.endsWith('.docx')) {
      const r = await mammoth.extractRawText({ buffer: f.buffer });
      texts.push(`# ${f.originalname}\n${r.value}`);
    } else if (/\.(txt|md|csv|json|html?)$/.test(name) || f.mimetype.startsWith('text/')) {
      texts.push(`# ${f.originalname}\n${f.buffer.toString('utf8')}`);
    } else {
      throw new LLMError(`Unsupported file type: ${f.originalname}. Use PDF, DOCX, TXT or images.`);
    }
  }
  if (url) {
    let r;
    try { r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 WaygroundClone' } }); } catch (e) {
      throw new LLMError(`Could not fetch ${url}: ${e.message}`);
    }
    const html = await r.text();
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    texts.push(`# ${url}\n${text}`);
  }
  return { text: texts.join('\n\n').slice(0, MAX_TEXT), images };
}

function wrap(fn) {
  return async (req, res) => {
    try { await fn(req, res); } catch (e) {
      if (e instanceof LLMError) {
        log.warn('ai.failed', { url: redact(req.originalUrl), err: e.message }, req);
        return res.status(502).json({ error: e.message });
      }
      log.error('ai.failed', { url: redact(req.originalUrl), err: e }, req);
      res.status(500).json({ error: e.message || 'AI request failed' });
    }
  };
}

aiRouter.get('/ai/status', requireAuth, async (_req, res) => res.json(await llmStatus()));

const usable = (out) => (Array.isArray(out) ? out : out?.questions || []).map(fromAI).filter(valid);

/**
 * Ask for `count` questions of the given types. Questions of other types are dropped (mcq may become msq),
 * and one more call asks for the ones still missing. `rules` are the prompt parts shared by both calls.
 * Returns the first reply (title, subject) and the questions, at most `count`.
 */
export async function draftQuestions({ count, types, rules, images = [] }, chat = chatJson) {
  const ofTypes = (q) => types.includes(q.type) || (q.type === 'msq' && types.includes('mcq'));
  const out = await chat({
    purpose: 'generate', system: SYSTEM, images,
    prompt: [
      `Create an assessment of exactly ${count} questions.`, ...rules,
      'Respond with JSON: {"title":"short quiz title","subject":"one of Mathematics, English, Science, Social Studies, History, Geography, Computers, World Languages, Arts, Physics, Chemistry, Biology, Other","grade":"grade if known","questions":[...]}',
    ].filter(Boolean).join('\n\n'),
  });
  const first = usable(out);
  const list = first.filter(ofTypes);
  const stray = first.length - list.length;
  let topUp = 0;
  if (list.length && list.length < count) {
    const missing = count - list.length;
    try {
      const more = await chat({
        purpose: 'generate.topup', system: SYSTEM, images,
        prompt: [
          `An assessment already has these ${list.length} questions:\n${JSON.stringify(list.map((q) => q.text))}`,
          `Write exactly ${missing} MORE questions for it. Do not repeat or rephrase the questions above.`, ...rules,
          'Respond with JSON: {"questions":[...]}',
        ].filter(Boolean).join('\n\n'),
      });
      const extra = usable(more).filter(ofTypes).slice(0, missing);
      topUp = extra.length;
      list.push(...extra);
    } catch (e) {
      // best effort: the first reply is still worth saving
      log.warn('ai.generate.topup_failed', { missing, err: e.message });
    }
  }
  // the model ignored the types altogether: better its questions than none
  return { out, list: (list.length ? list : first).slice(0, count), stray, topUp };
}

/** Generate a brand new quiz (or append to quizId) from a topic, pasted text, files, url. */
aiRouter.post('/ai/generate', requireAuth, keepContext(upload.array('files', 10)), wrap(async (req, res) => {
  const b = req.body || {};
  const count = Math.min(30, Math.max(1, parseInt(b.count, 10) || 10));
  let types = b.types;
  if (typeof types === 'string') types = types.split(',').filter(Boolean);
  if (!Array.isArray(types) || !types.length) types = ['mcq'];
  const language = b.language || 'English';
  const { text, images } = await extractSources(req.files, b.url);
  const topic = String(b.topic || '').trim();
  if (!topic && !text && !images.length) return res.status(400).json({ error: 'Enter a topic, paste text or upload a file' });

  const rules = [
    topic && `Topic / instructions: ${topic}`,
    b.grade && `Grade level: ${b.grade}.`,
    b.difficulty && `Difficulty: ${b.difficulty}.`,
    `Write everything in ${language}.`,
    `Use only these question types: ${types.map((t) => `${t} (${TYPE_NAMES[t] || t})`).join(', ')}. Mix them if more than one.`,
    text && `Base the questions strictly on this source material:\n"""\n${text}\n"""`,
    images.length ? 'Base the questions on the attached image(s): read any text, diagrams, charts or worksheet content in them.' : '',
    `${schemaFor(types)}\n${ILLUSTRATION_SCHEMA}`,
  ];
  const { out, list, stray, topUp } = await draftQuestions({ count, types, rules, images });
  if (!list.length) return res.status(502).json({ error: 'The AI did not return any usable questions. Try again.' });
  const illustrated = b.images === 'false' ? 0 : await attachImages(list, { subject: out.subject, topic, req });
  const done = (quizId) => log.info('ai.generate', {
    quiz: quizId, asked: count, added: list.length, stray, topUp, illustrated, topic: topic.slice(0, 200) || undefined,
    files: (req.files || []).map((f) => f.originalname.slice(0, 120)), url: b.url || undefined,
  }, req);

  if (b.quizId) {
    const quiz = await one('SELECT * FROM quizzes WHERE id=$1 AND owner_id=$2', [b.quizId, req.user.id]);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    await tx((c) => insertQuestions(c, quiz.id, list));
    done(quiz.id);
    return res.json({ quiz: await loadQuiz(quiz.id), added: list.length, illustrated });
  }
  const folderId = (await folderTarget(req.user.id, b.folderId)) || null;
  const quizId = await tx(async (c) => {
    const r = await c.query(
      'INSERT INTO quizzes(owner_id,title,subject,grade,language,source,folder_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [req.user.id, String(out.title || topic || 'AI generated quiz').slice(0, 64), out.subject || null,
        b.grade || out.grade || null, language, (req.files?.length || b.url) ? 'ai-upload' : 'ai-prompt', folderId]);
    await insertQuestions(c, r.rows[0].id, list, 0);
    return r.rows[0].id;
  });
  done(quizId);
  res.json({ quiz: await loadQuiz(quizId), added: list.length, illustrated });
}));

const NO_AUTO_IMAGE = ['labeling', 'hotspot', 'draw'];

const IMAGE_SYSTEM = 'You turn quiz questions into short keyword queries for stock photo and Wikimedia image search engines. You always answer with valid JSON only.';
const PLAN_BATCH = 12;
const MAX_QUERIES = 3;

/** Text of the correct answer(s), so the illustration never gives it away. */
function answerTexts(q) {
  const opts = q.options || [];
  const ids = new Set(Array.isArray(q.answer) ? q.answer : []);
  switch (q.type) {
    case 'mcq': case 'msq': return opts.filter((o) => ids.has(o.id)).map((o) => o.text);
    case 'fill': case 'math': return q.answer?.accepted || [];
    case 'dropdown': return opts.map((b) => (b.choices || []).find((c) => c.id === b.correct)?.text);
    case 'dragdrop': return opts.map((b) => b.answer);
    default: return [];
  }
}

const words = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4);

const STOP = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'with', 'and', 'is', 'are', 'what', 'which', 'who', 'how', 'image', 'picture', 'photo']);

/** Keep queries short and keyword-like: "girl watering plants", not a sentence. */
function cleanQuery(s, avoid) {
  const q = String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s-]+/gu, ' ').split(/\s+/)
    .filter((w) => w && !STOP.has(w)).slice(0, 5).join(' ');
  if (!q || words(q).some((w) => avoid.includes(w))) return null;
  return q;
}

/** Compact view of a question for the query planner (no answer key). */
function brief(q, i) {
  const out = { i, type: q.type, question: String(q.text || '').replace(/\[\[[^\]]+\]\]/g, '___').slice(0, 400) };
  if (['mcq', 'msq', 'poll'].includes(q.type)) out.options = (q.options || []).map((o) => o.text);
  if (q.extra?.passage) out.passage = String(q.extra.passage).slice(0, 300);
  const ans = answerTexts(q).filter(Boolean);
  if (ans.length) out.answer = ans;
  return out;
}

/**
 * Turn a raw illustration plan ({object, action, setting, avoid, queries}) into search queries.
 * Returns {queries: []} when the model said no picture helps, null when the plan is unusable.
 */
function toPlan(raw, q) {
  if (!raw || typeof raw !== 'object') return null;
  const avoid = [...new Set([...words(answerTexts(q).join(' ')), ...words((Array.isArray(raw.avoid) ? raw.avoid : []).join(' '))])];
  if (raw.queries === null) return { queries: [], avoid, looking: null };
  if (!Array.isArray(raw.queries)) return null;
  const queries = [...new Set(raw.queries.map((s) => cleanQuery(s, avoid)).filter(Boolean))].slice(0, MAX_QUERIES);
  if (!queries.length) return null;
  const looking = [raw.object, raw.action, raw.setting && `in ${raw.setting}`].filter((x) => typeof x === 'string' && x.trim()).join(' ');
  return { queries, avoid, looking: looking || queries[0] };
}

/**
 * Ask the model what each question is about visually (object, action, setting) and turn that into
 * 1-3 English search queries ordered from specific to general. Questions the model skips get no image.
 */
async function planImageQueries(targets, { subject, topic } = {}) {
  const plans = targets.map(() => null);
  const starts = [];
  for (let k = 0; k < targets.length; k += PLAN_BATCH) starts.push(k);
  await pool(starts, 2, async (start) => {
    const batch = targets.slice(start, start + PLAN_BATCH).map((q, k) => brief(q, start + k));
    const out = await chatJson({
      purpose: 'image.plan',
      system: IMAGE_SYSTEM,
      temperature: 0.2,
      prompt: [
        subject || topic ? `Quiz context: ${[subject, topic].filter(Boolean).join(' - ')}` : '',
        `For each question, imagine ONE picture that shows the situation of the question to a student, then describe it:
- "object": the main concrete thing in the picture (a noun: person, animal, object, place, landmark, artwork ...)
- "action": what the object is doing, as a verb ending in -ing, or null
- "setting": where it happens, or null
- "avoid": English words of the correct "answer" (the picture must NOT show or name the answer)
- "queries": ${MAX_QUERIES} ENGLISH search queries of 1-4 words built from object + action + setting, ordered from most specific to most general. Only nouns, adjectives and -ing verbs. No question words, no articles, no abstract words like "concept", "question", "example". Add "diagram" or "map" only when a diagram or map fits better than a photo.
Use "queries": null when no real picture would help (pure arithmetic, grammar rules, definitions of abstract words).
Questions may be in any language; queries are always English.`,
        `Examples:
{"i":0,"question":"What is the boy doing in the park?","answer":["flying a kite"]} -> {"i":0,"object":"boy","action":null,"setting":"park","avoid":["kite","flying"],"queries":["boy standing park","child in park","city park"]}
{"i":1,"question":"Nam đang đá bóng ở đâu?","answer":["sân trường"]} -> {"i":1,"object":"boy","action":"kicking football","setting":null,"avoid":["school","yard"],"queries":["boy kicking football","children playing football","football"]}
{"i":2,"question":"Who painted the Mona Lisa?","answer":["Leonardo da Vinci"]} -> {"i":2,"object":"Mona Lisa painting","action":null,"setting":"museum","avoid":["leonardo","vinci"],"queries":["mona lisa painting","louvre museum gallery","renaissance portrait"]}
{"i":3,"question":"Solve 2x + 3 = 7"} -> {"i":3,"queries":null}`,
        JSON.stringify(batch),
        'Respond with JSON: {"items":[{"i":<question index>,"object":"...","action":"... or null","setting":"... or null","avoid":["..."],"queries":["...","...","..."] or null}]}',
      ].filter(Boolean).join('\n\n'),
    });
    for (const it of out.items || []) {
      const i = Number(it.i);
      if (i >= start && i < start + batch.length) plans[i] = toPlan(it, targets[i]);
    }
  });
  return plans.map((p, i) => p || { queries: [], avoid: words(answerTexts(targets[i]).join(' ')), looking: null });
}

/** Search the planned queries in order (specific first) until there are enough candidates. */
async function findCandidates(plan, want = 6) {
  const seen = new Set(); const out = [];
  for (const query of plan.queries) {
    const results = await searchImages(query, { limit: want });
    for (const r of results) {
      // drop images whose title names the answer
      if (seen.has(r.url) || words(r.title).some((w) => plan.avoid.includes(w))) continue;
      seen.add(r.url); out.push({ ...r, query });
    }
    if (out.length >= want) break;
  }
  return out.slice(0, 8);
}

/** Find an illustration for every question that has none yet (in place). Returns how many got one. */
async function attachImages(list, ctx = {}) {
  const all = list.filter((q) => !q.image && !NO_AUTO_IMAGE.includes(q.type));
  if (!all.length) return 0;
  // use the plan the generator wrote; only ask the planner for questions without a usable one
  const allPlans = all.map((q) => toPlan(q.imagePlan, q));
  const missing = all.filter((_, i) => !allPlans[i]);
  if (missing.length) {
    const planned = await planImageQueries(missing, ctx);
    missing.forEach((q, k) => { allPlans[all.indexOf(q)] = planned[k]; });
  }
  if (process.env.DEBUG_IMAGES) {
    all.forEach((q, i) => console.log('[images]', missing.includes(q) ? 'planner ' : 'generator', JSON.stringify(String(q.text).slice(0, 60)), '->', allPlans[i].queries));
  }
  const targets = all.filter((_, i) => allPlans[i].queries.length);
  const plans = allPlans.filter((p) => p.queries.length);
  if (!targets.length) return 0;
  const cands = await pool(plans, 4, (p) => findCandidates(p));
  // let the model pick the most relevant candidate by its title (keyword search alone is noisy)
  let picks = targets.map(() => 0);
  try {
    const out = await chatJson({
      purpose: 'image.pick',
      system: SYSTEM,
      prompt: [
        'Pick the best illustration for each quiz question from the candidate image titles. Choose the image whose title best matches "looking_for" and the question. It must not show or name the answer. Use -1 when no candidate fits.',
        JSON.stringify(targets.map((q, i) => ({
          i, question: q.text, looking_for: plans[i].looking,
          candidates: (cands[i] || []).map((c, k) => `${k}: ${c.title || 'untitled'} (query "${c.query}", ${c.source})`),
        }))),
        'Respond with JSON: {"picks":[{"i":<question index>,"pick":<candidate index or -1>}]}',
      ].join('\n\n'),
    });
    picks = targets.map((_, i) => {
      const p = (out.picks || []).find((x) => Number(x.i) === i);
      return p ? Number(p.pick) : 0;
    });
  } catch { /* fall back to the first candidate */ }
  const found = await pool(targets, 4, async (q, i) => {
    const c = (cands[i] || [])[picks[i]];
    if (!c) return null;
    for (const src of [c.url, c.thumb].filter(Boolean)) {
      try { return { url: await downloadImage(src), credit: { title: c.title, creator: c.creator, license: c.license, source: c.source, landing: c.landing } }; } catch { /* next */ }
    }
    return null;
  });
  let n = 0;
  targets.forEach((q, i) => {
    const f = found[i];
    if (f) { q.image = f.url; q.extra = { ...(q.extra || {}), imageCredit: f.credit }; n++; }
    const c = (cands[i] || [])[picks[i]];
    log.info('image.auto', {
      question: String(q.text).slice(0, 120), queries: plans[i].queries, candidates: (cands[i] || []).map((x) => x.title),
      pick: picks[i], chosen: c ? imageRef(c) : null, file: f?.url || null,
    }, ctx.req);
  });
  return n;
}

async function myQuiz(req, res) {
  const quiz = await loadQuiz(req.params.id);
  if (!quiz || quiz.owner_id !== req.user.id) { res.status(404).json({ error: 'Quiz not found' }); return null; }
  return quiz;
}

/** Add questions similar to the given ones (or to the whole quiz). */
aiRouter.post('/ai/quizzes/:id/similar', requireAuth, wrap(async (req, res) => {
  const quiz = await myQuiz(req, res); if (!quiz) return;
  const ids = (req.body.questionIds || []).map(Number);
  const base = ids.length ? quiz.questions.filter((q) => ids.includes(q.id)) : quiz.questions;
  if (!base.length) return res.status(400).json({ error: 'Add a question first' });
  const count = Math.min(20, Math.max(1, parseInt(req.body.count, 10) || (ids.length ? 2 * base.length : 5)));
  const prompt = [
    `Here are existing questions of the quiz "${quiz.title}" (${quiz.subject || 'general'}, ${quiz.grade || 'any grade'}):`,
    JSON.stringify(base.slice(0, 15).map(toAI)),
    `Write ${count} NEW questions that test the same concepts at the same difficulty, using the same question types and language. Do not repeat the existing questions.`,
    QUESTION_SCHEMA,
    'Respond with JSON: {"questions":[...]}',
  ].join('\n\n');
  const out = await chatJson({ purpose: 'similar', system: SYSTEM, prompt });
  const list = (Array.isArray(out) ? out : out.questions || []).map(fromAI).filter(valid);
  if (!list.length) return res.status(502).json({ error: 'The AI did not return any usable questions. Try again.' });
  let pos = null;
  if (ids.length === 1) {
    pos = base[0].position + 1;
    await many('UPDATE questions SET position=position+$3 WHERE quiz_id=$1 AND position>=$2', [quiz.id, pos, list.length]);
  }
  if (req.body.images !== false) await attachImages(list, { subject: quiz.subject, topic: quiz.title });
  await tx((c) => insertQuestions(c, quiz.id, list, pos));
  res.json({ quiz: await loadQuiz(quiz.id), added: list.length });
}));

/** Write answer explanations for questions that miss one (or all with overwrite). */
aiRouter.post('/ai/quizzes/:id/explanations', requireAuth, wrap(async (req, res) => {
  const quiz = await myQuiz(req, res); if (!quiz) return;
  const targets = quiz.questions.filter((q) => !['poll', 'open', 'draw'].includes(q.type) && (req.body.overwrite || !q.explanation));
  if (!targets.length) return res.json({ quiz, updated: 0 });
  const prompt = [
    `Write a short, student friendly explanation (1-3 sentences, in ${quiz.language || 'the question language'}) of why the correct answer is right for each question.`,
    JSON.stringify(targets.map((q) => ({ id: q.id, ...toAI(q) }))),
    'Respond with JSON: {"explanations":[{"id":<question id>,"explanation":"..."}]}',
  ].join('\n\n');
  const out = await chatJson({ purpose: 'explanations', system: SYSTEM, prompt });
  let n = 0;
  for (const e of out.explanations || []) {
    if (targets.some((q) => q.id === Number(e.id)) && e.explanation) {
      await one('UPDATE questions SET explanation=$2 WHERE id=$1 RETURNING id', [Number(e.id), String(e.explanation)]);
      n++;
    }
  }
  res.json({ quiz: await loadQuiz(quiz.id), updated: n });
}));

/** Translate the quiz into another language as a new copy. */
aiRouter.post('/ai/quizzes/:id/translate', requireAuth, wrap(async (req, res) => {
  const quiz = await myQuiz(req, res); if (!quiz) return;
  const language = String(req.body.language || '').trim();
  if (!language) return res.status(400).json({ error: 'Choose a language' });
  const prompt = [
    `Translate this quiz into ${language}. Keep the same JSON structure, the same number of questions, options and correct indexes. Only translate human readable text (title, text, options, items, pairs, accepted answers, sample, explanation).`,
    JSON.stringify({ title: quiz.title, questions: quiz.questions.map(toAI) }),
    'Respond with JSON: {"title":"...","questions":[...]}',
  ].join('\n\n');
  const out = await chatJson({ purpose: 'translate', system: SYSTEM, prompt });
  const translated = (out.questions || []).map(fromAI);
  // keep media / points / timers from the source
  const list = quiz.questions.map((q, i) => ({ ...(translated[i] || {}), image: q.image, points: q.points, time_limit: q.time_limit }))
    .filter(valid);
  const newId = await tx(async (c) => {
    const r = await c.query(
      `INSERT INTO quizzes(owner_id,title,subject,grade,language,visibility,cover_image,source) VALUES($1,$2,$3,$4,$5,$6,$7,'translate') RETURNING id`,
      [req.user.id, String(out.title || `${quiz.title} (${language})`).slice(0, 64), quiz.subject, quiz.grade, language, quiz.visibility, quiz.cover_image]);
    await insertQuestions(c, r.rows[0].id, list, 0);
    return r.rows[0].id;
  });
  res.json({ quiz: await loadQuiz(newId) });
}));

/** Rewrite a single question (not saved — the editor applies it). */
aiRouter.post('/ai/questions/:qid/enhance', requireAuth, wrap(async (req, res) => {
  const q = req.params.qid === 'new'
    ? await one('SELECT owner_id, language FROM quizzes WHERE id=$1', [req.body.quizId])
    : await one('SELECT x.*, q.owner_id, q.language FROM questions x JOIN quizzes q ON q.id=x.quiz_id WHERE x.id=$1', [req.params.qid]);
  if (!q || q.owner_id !== req.user.id) return res.status(404).json({ error: 'Question not found' });
  const draft = req.body.question || q;
  const actions = {
    easier: 'Make this question easier while testing the same concept.',
    harder: 'Make this question harder while testing the same concept.',
    rephrase: 'Rephrase the question to be clearer and more engaging. Keep the same answers.',
    fix: 'Fix grammar, spelling and any factual mistakes. Keep it otherwise identical.',
    distractors: 'Improve the wrong options so they are plausible distractors. Keep the correct answer.',
    explanation: 'Keep the question identical but add a short explanation of the correct answer.',
  };
  const prompt = [
    actions[req.body.action] || actions.rephrase,
    `Keep the same question type and language (${q.language || 'same as input'}).`,
    JSON.stringify(toAI({ ...q, ...draft })),
    QUESTION_SCHEMA,
    'Respond with JSON: {"question":{...}}',
  ].join('\n\n');
  const out = await chatJson({ purpose: 'enhance', system: SYSTEM, prompt });
  const nq = fromAI(out.question || out);
  if (!valid(nq)) return res.status(502).json({ error: 'The AI returned an unusable question. Try again.' });
  res.json({ question: { ...nq, image: draft.image || null, points: draft.points, time_limit: draft.time_limit } });
}));

/** Grade open-ended / fill responses of a session with the model. */
aiRouter.post('/ai/sessions/:id/grade', requireAuth, wrap(async (req, res) => {
  const s = await one('SELECT * FROM sessions WHERE id=$1', [req.params.id]);
  if (!s || s.host_id !== req.user.id) return res.status(404).json({ error: 'Session not found' });
  const qid = req.body.questionId ? Number(req.body.questionId) : null;
  const rows = await many(
    `SELECT * FROM responses WHERE session_id=$1 AND status='ungraded' AND ($2::int IS NULL OR question_id=$2)`, [s.id, qid]);
  const byQ = new Map();
  for (const r of rows) {
    const q = s.quiz_snapshot.questions.find((x) => x.id === r.question_id);
    if (!q || q.type !== 'open') continue;
    if (!byQ.has(q.id)) byQ.set(q.id, { q, rs: [] });
    byQ.get(q.id).rs.push(r);
  }
  let graded = 0;
  for (const { q, rs } of byQ.values()) {
    const prompt = [
      `Grade student answers to this open question. Give each a score from 0 to 1 (0, 0.5 or 1) and one sentence of feedback addressed to the student.`,
      `Question: ${q.text}`,
      q.answer?.sample ? `Model answer: ${q.answer.sample}` : 'There is no model answer; use your expert judgement.',
      JSON.stringify(rs.map((r) => ({ id: r.id, answer: typeof r.answer === 'string' ? r.answer : JSON.stringify(r.answer) }))),
      'Respond with JSON: {"grades":[{"id":<response id>,"score":0..1,"feedback":"..."}]}',
    ].join('\n\n');
    const out = await chatJson({ purpose: 'grade', system: SYSTEM, prompt });
    for (const g of out.grades || []) {
      const r = rs.find((x) => x.id === Number(g.id));
      if (!r) continue;
      const fraction = Math.max(0, Math.min(1, Number(g.score) || 0));
      const status = fraction >= 1 ? 'correct' : fraction > 0 ? 'partial' : 'incorrect';
      const score = computeScore({ q, fraction, timeMs: 0, timerOn: false, streak: 0, gameType: s.game_type, scoring: s.settings?.scoring });
      await applyGrade(r, { status, fraction, score, feedback: g.feedback });
      graded++;
    }
  }
  broadcast(s.id);
  res.json({ graded });
}));

/** Find illustrations for questions that have no image yet. */
aiRouter.post('/ai/quizzes/:id/images', requireAuth, wrap(async (req, res) => {
  const quiz = await myQuiz(req, res); if (!quiz) return;
  const targets = quiz.questions.filter((q) => !q.image && !NO_AUTO_IMAGE.includes(q.type));
  if (!targets.length) return res.json({ quiz, illustrated: 0 });
  // copies, so attachImages can set image / extra in place
  const items = targets.map((q) => ({ ...q, extra: { ...(q.extra || {}) } }));
  const n = await attachImages(items, { subject: quiz.subject, topic: quiz.title, req });
  for (const it of items.filter((x) => x.image)) {
    await one('UPDATE questions SET image=$2, extra=$3 WHERE id=$1 RETURNING id', [it.id, it.image, JSON.stringify(it.extra)]);
    log.info('question.image', { quiz: quiz.id, question: it.id, from: null, to: it.image, credit: it.extra.imageCredit }, req);
  }
  res.json({ quiz: await loadQuiz(quiz.id), illustrated: n });
}));

// ---------------------------------------------------------------- flashcards

const CARD_SYSTEM = 'You are an expert teacher who writes clear, accurate study flashcards. You always answer with valid JSON only, no markdown, no commentary.';
const CARD_SCHEMA = `Each flashcard is {"front":"term, word, concept or short question","back":"definition, meaning or answer"}.
Keep the front short (a few words). The back is one or two short sentences a student can recall. One fact per card, no duplicates.`;
const MAX_CARDS = 50;

/** {front, back} from the model -> flashcard question (null when a side is empty). */
function toCard(raw) {
  const front = String(raw?.front ?? raw?.term ?? '').trim();
  const back = String(raw?.back ?? raw?.definition ?? '').trim();
  if (!front || !back) return null;
  return { type: 'flashcard', text: front.slice(0, 500), extra: { back: back.slice(0, 1000) }, points: 1, time_limit: 30 };
}

const cardOf = (q) => ({ front: q.text, back: q.extra?.back || '' });

/**
 * Pasted "term - definition" lines become cards without the model.
 * Every non-empty line needs a separator (tab, " - ", " – ", ": ", " = "), and there must be at least 2 lines.
 */
export function parseCardLines(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const cards = [];
  for (const line of lines) {
    const m = line.match(/^(.+?)(?:\t+|\s+[-–—=]\s+|\s*:\s+)(.+)$/);
    if (!m) return null;
    cards.push(toCard({ front: m[1], back: m[2] }));
  }
  return cards.every(Boolean) ? cards.slice(0, MAX_CARDS) : null;
}

async function myCards(req, res) {
  const quiz = await loadQuiz(req.params.id);
  if (!quiz || quiz.owner_id !== req.user.id) { res.status(404).json({ error: 'Quiz not found' }); return null; }
  if (quiz.kind !== 'flashcards') { res.status(400).json({ error: 'Not a flashcard set' }); return null; }
  return quiz;
}

/** Create a flashcard set (or add to quizId) from pasted text, a topic, files or a link. */
aiRouter.post('/ai/flashcards', requireAuth, keepContext(upload.array('files', 10)), wrap(async (req, res) => {
  const b = req.body || {};
  const auto = !b.count || b.count === 'auto';
  const count = auto ? null : Math.min(MAX_CARDS, Math.max(1, parseInt(b.count, 10) || 15));
  const language = b.language || 'English';
  const topic = String(b.topic || '').trim();
  const pasted = String(b.text || '').trim();
  const { text, images } = await extractSources(req.files, b.url);
  if (!topic && !pasted && !text && !images.length) return res.status(400).json({ error: 'Enter a topic, paste text, upload a file or add a link' });

  let cards = !topic && !text && !images.length ? parseCardLines(pasted) : null;
  let out = {};
  const parsed = !!cards;
  if (!cards) {
    const prompt = [
      count ? `Create exactly ${count} flashcards.` : 'Create a set of flashcards that covers the key terms and facts (usually 10 to 20 cards, fewer for a short source).',
      topic && `Topic / instructions: ${topic}`,
      pasted && `Use this pasted content. It may be a list of "term and definition" lines, a list of words (write the definitions yourself), or paragraphs (pick the key terms):\n"""\n${pasted.slice(0, MAX_TEXT)}\n"""`,
      text && `Base the flashcards strictly on this source material:\n"""\n${text}\n"""`,
      images.length ? 'Base the flashcards on the attached image(s): read any text, diagrams or worksheet content in them.' : '',
      b.subject && `Subject: ${b.subject}.`,
      b.grade && `Grade level: ${b.grade}.`,
      `Write every card in ${language}.`,
      CARD_SCHEMA,
      'Respond with JSON: {"title":"short title for the set","subject":"one of Mathematics, English, Science, Social Studies, History, Geography, Computers, World Languages, Arts, Physics, Chemistry, Biology, Other","grade":"grade if known","cards":[...]}',
    ].filter(Boolean).join('\n\n');
    out = await chatJson({ purpose: 'flashcards', system: CARD_SYSTEM, prompt, images });
    cards = (Array.isArray(out) ? out : out.cards || out.flashcards || []).map(toCard).filter(Boolean).slice(0, count || MAX_CARDS);
  }
  if (!cards.length) return res.status(502).json({ error: 'The AI did not return any usable flashcards. Try again.' });
  const done = (quizId) => log.info('ai.flashcards', {
    quiz: quizId, added: cards.length, parsed, topic: topic.slice(0, 200) || undefined,
    files: (req.files || []).map((f) => f.originalname.slice(0, 120)), url: b.url || undefined,
  }, req);

  if (b.quizId) {
    const quiz = await one("SELECT * FROM quizzes WHERE id=$1 AND owner_id=$2 AND kind='flashcards'", [b.quizId, req.user.id]);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    await tx((c) => insertQuestions(c, quiz.id, cards));
    done(quiz.id);
    return res.json({ quiz: await loadQuiz(quiz.id), added: cards.length });
  }
  const folderId = (await folderTarget(req.user.id, b.folderId)) || null;
  const firstLine = (topic || pasted).split(/\r?\n/)[0];
  const quizId = await tx(async (c) => {
    const r = await c.query(
      "INSERT INTO quizzes(owner_id,title,subject,grade,language,source,folder_id,kind) VALUES($1,$2,$3,$4,$5,$6,$7,'flashcards') RETURNING id",
      [req.user.id, String(out.title || (parsed ? '' : firstLine) || 'Untitled Flashcards').slice(0, 64), b.subject || out.subject || null,
        b.grade || out.grade || null, language, (req.files?.length || b.url) ? 'ai-upload' : 'ai-prompt', folderId]);
    await insertQuestions(c, r.rows[0].id, cards, 0);
    return r.rows[0].id;
  });
  done(quizId);
  res.json({ quiz: await loadQuiz(quizId), added: cards.length });
}));

/** Add cards on the same subject as the set (or like cardIds, inserted after the first of them). */
aiRouter.post('/ai/flashcards/:id/similar', requireAuth, wrap(async (req, res) => {
  const quiz = await myCards(req, res); if (!quiz) return;
  const ids = (req.body.cardIds || []).map(Number);
  const base = ids.length ? quiz.questions.filter((q) => ids.includes(q.id)) : quiz.questions;
  if (!base.length) return res.status(400).json({ error: 'Add at least one flashcard' });
  const count = Math.min(20, Math.max(1, parseInt(req.body.count, 10) || (ids.length ? base.length : 5)));
  const prompt = [
    `Flashcards of the set "${quiz.title}" (${quiz.subject || 'general'}, ${quiz.grade || 'any grade'}):`,
    JSON.stringify(quiz.questions.slice(0, 40).map(cardOf)),
    ids.length ? `Write ${count} NEW flashcards like these ones: ${JSON.stringify(base.map(cardOf))}` : `Write ${count} NEW flashcards on the same subject.`,
    `Same style, level and language (${quiz.language || 'same as the cards'}). Do not repeat any existing card.`,
    CARD_SCHEMA,
    'Respond with JSON: {"cards":[...]}',
  ].join('\n\n');
  const out = await chatJson({ purpose: 'flashcards.similar', system: CARD_SYSTEM, prompt });
  const cards = (out.cards || []).map(toCard).filter(Boolean).slice(0, count);
  if (!cards.length) return res.status(502).json({ error: 'The AI did not return any usable flashcards. Try again.' });
  let pos = null;
  if (ids.length === 1) {
    pos = base[0].position + 1;
    await many('UPDATE questions SET position=position+$3 WHERE quiz_id=$1 AND position>=$2', [quiz.id, pos, cards.length]);
  }
  await tx((c) => insertQuestions(c, quiz.id, cards, pos));
  log.info('ai.flashcards.similar', { quiz: quiz.id, from: ids.length ? ids : 'all', added: cards.length }, req);
  res.json({ quiz: await loadQuiz(quiz.id), added: cards.length });
}));

/**
 * Rewrite cards in place: action fix (grammar / spelling), translate (language), similar (replace with a new card)
 * or custom (prompt). cardIds limits it to some cards.
 */
aiRouter.post('/ai/flashcards/:id/rewrite', requireAuth, wrap(async (req, res) => {
  const quiz = await myCards(req, res); if (!quiz) return;
  const ids = (req.body.cardIds || []).map(Number);
  const targets = ids.length ? quiz.questions.filter((q) => ids.includes(q.id)) : quiz.questions;
  if (!targets.length) return res.status(400).json({ error: 'Add at least one flashcard' });
  const language = String(req.body.language || '').trim();
  const custom = String(req.body.prompt || '').trim().slice(0, 1000);
  const actions = {
    fix: 'Fix grammar, spelling and punctuation, and any factual mistake. Keep the meaning, language and length.',
    translate: `Translate both sides into ${language || 'English'}.`,
    similar: 'Replace each card with a NEW card on a related fact of the same subject, at the same level and in the same language. Do not repeat any existing card.',
    custom: `Change each card as asked: ${custom}`,
  };
  const action = actions[req.body.action] ? req.body.action : 'fix';
  if (action === 'translate' && !language) return res.status(400).json({ error: 'Choose a language' });
  const prompt = [
    actions[action],
    action === 'similar' && `Existing cards of the set: ${JSON.stringify(quiz.questions.slice(0, 40).map(cardOf))}`,
    `Cards to rewrite: ${JSON.stringify(targets.map((q) => ({ id: q.id, ...cardOf(q) })))}`,
    CARD_SCHEMA,
    'Respond with JSON: {"cards":[{"id":<same id>,"front":"...","back":"..."}]}',
  ].filter(Boolean).join('\n\n');
  const out = await chatJson({ purpose: `flashcards.${action}`, system: CARD_SYSTEM, prompt });
  let n = 0;
  for (const c of out.cards || []) {
    const q = targets.find((x) => x.id === Number(c.id));
    const card = toCard(c);
    if (!q || !card) continue;
    await one('UPDATE questions SET text=$2, extra=$3 WHERE id=$1 RETURNING id', [q.id, card.text, JSON.stringify({ ...(q.extra || {}), back: card.extra.back })]);
    n++;
  }
  if (!n) return res.status(502).json({ error: 'The AI did not return any usable flashcards. Try again.' });
  if (action === 'translate' && !ids.length) await one('UPDATE quizzes SET language=$2 WHERE id=$1 RETURNING id', [quiz.id, language]);
  await one('UPDATE quizzes SET updated_at=now() WHERE id=$1 RETURNING id', [quiz.id]);
  log.info('ai.flashcards.rewrite', { quiz: quiz.id, action, language: language || undefined, cards: ids.length ? ids : 'all', updated: n }, req);
  res.json({ quiz: await loadQuiz(quiz.id), updated: n });
}));
