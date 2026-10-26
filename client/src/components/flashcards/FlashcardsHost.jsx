import { useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, ChevronUp, Home, ChartPie, RotateCcw, Users, RefreshCcw } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Menu, MenuItem, useToast } from '../ui.jsx';
import { FlashCard, Key } from './FlashCard.jsx';

/** Teacher-led flashcards on the projected screen: flip with Space, move with the arrows; students follow. */
export default function FlashcardsHost({ data, setData, topBar, floating }) {
  const nav = useNavigate();
  const toast = useToast();
  const { t } = useTranslation('flashcards');
  const s = data.session;
  const cards = data.questions;
  const index = Math.max(0, s.current_index);
  const flipped = s.phase === 'back';

  const show = useCallback(async (body) => {
    try { setData(await api(`/sessions/${s.id}/card`, { method: 'POST', body })); } catch (e) { toast(e.message, 'error'); }
  }, [s.id, setData, toast]);

  useEffect(() => {
    if (s.status !== 'running') return undefined;
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === ' ') { e.preventDefault(); show({ flipped: !flipped }); }
      if (e.key === 'ArrowRight' && index < cards.length - 1) show({ index: index + 1 });
      if (e.key === 'ArrowLeft' && index > 0) show({ index: index - 1 });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s.status, flipped, index, cards.length, show]);

  if (s.status === 'ended') {
    return (
      <div className="flex min-h-full flex-col bg-black">
        {topBar}
        <div className="flex flex-1 flex-col items-center justify-center gap-6 px-4 pb-10 text-white">
          <h1 className="font-game text-4xl font-bold">{t('host.thankYou')}</h1>
          <div className="flex flex-wrap justify-center gap-3">
            <button onClick={() => nav('/admin')} className="flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-5 py-2.5 font-semibold hover:bg-white/20"><Home className="h-4 w-4" />{t('host.home')}</button>
            <button onClick={() => nav(`/admin/reports/${s.id}`)} className="flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-5 py-2.5 font-semibold hover:bg-white/20"><ChartPie className="h-4 w-4" />{t('host.viewReport')}</button>
            <button onClick={() => nav(`/admin/quiz/${s.quiz_id}/start?pace=teacher`)} className="flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-5 py-2.5 font-semibold hover:bg-white/20"><RotateCcw className="h-4 w-4" />{t('host.restart')}</button>
          </div>
          <div className="grid w-full max-w-xl place-items-center rounded-2xl bg-white/10 py-14">
            <div className="relative h-32 w-48">
              <div className="absolute inset-0 translate-x-2 translate-y-2 rotate-6 rounded-xl bg-fuchsia-900" />
              <div className="absolute inset-0 translate-x-1 translate-y-1 rotate-3 rounded-xl bg-fuchsia-800" />
              <div className="absolute inset-0 grid place-items-center rounded-xl bg-fuchsia-600 p-3 text-center font-game font-bold">{s.title}</div>
            </div>
            <div className="mt-6 text-sm text-white/70">{t('count', { count: cards.length })} · {t('host.studied', { count: data.players.length })}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-full flex-col bg-black">
      {topBar}
      <div className="relative mx-3 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-[#4a0b3f] via-[#3a0832] to-[#24051f] px-4 py-6">
        <FlashCard
          card={cards[index]} flipped={flipped} onFlip={() => show({ flipped: !flipped })} theme="violet" className="h-[52vh] max-h-[520px] max-w-3xl"
          hint={<span>{t('hint.flipNavigate.0')}<Key>Space</Key>{t('hint.flipNavigate.1')}<Key>←</Key><Key>→</Key>{t('hint.flipNavigate.2')}</span>}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-white">
        <span className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 font-game font-bold" title={t('host.participants')}><Users className="h-4 w-4" />{data.players.length}</span>
        <button onClick={() => show({ flipped: !flipped })} className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"><RefreshCcw className="h-4 w-4" />{t('flip')}</button>
        <div className="ml-auto flex items-center gap-2">
          <Menu align="right" trigger={<button className="flex items-center gap-1.5 rounded-lg px-3 py-2 font-game font-bold hover:bg-white/10">{t('host.position', { n: index + 1, total: cards.length })}<ChevronUp className="h-4 w-4" /></button>}>
            <div className="max-h-72 overflow-auto scrollbar-thin">
              {cards.map((c, i) => <MenuItem key={c.id} onClick={() => show({ index: i })}><span className={`block max-w-xs truncate ${i === index ? 'font-bold text-brand-600' : ''}`}>{i + 1}. {c.text || t('host.imageCard')}</span></MenuItem>)}
            </div>
          </Menu>
          <button disabled={index === 0} onClick={() => show({ index: index - 1 })} title={t('previous')} className="rounded-lg bg-white/10 p-2 hover:bg-white/20 disabled:opacity-30"><ChevronLeft className="h-5 w-5" /></button>
          <button disabled={index >= cards.length - 1} onClick={() => show({ index: index + 1 })} title={t('next')} className="rounded-lg bg-white/10 p-2 hover:bg-white/20 disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
        </div>
      </div>
      {floating}
    </div>
  );
}
