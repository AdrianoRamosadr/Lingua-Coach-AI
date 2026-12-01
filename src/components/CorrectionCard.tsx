import { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Loader2,
  Sparkles,
  Volume2,
  Waves,
} from 'lucide-react';
import { CATEGORY_META } from '../constants/languageConfig.ts';
import type { CorrectionCategory, CorrectionItem, TargetLanguage, VoiceName } from '../types.ts';
import { playReferenceTts } from '../utils/audio.ts';

interface CorrectionCardProps {
  correction: CorrectionItem;
  voiceName: VoiceName;
  targetLanguage: TargetLanguage;
}

function CategoryIcon({ category }: { category: CorrectionCategory }) {
  switch (category) {
    case 'pronunciation':
      return <Waves className="h-3.5 w-3.5 shrink-0" />;
    case 'grammar':
      return <AlertCircle className="h-3.5 w-3.5 shrink-0" />;
    case 'vocabulary':
      return <BookOpen className="h-3.5 w-3.5 shrink-0" />;
    case 'fluency':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />;
    case 'naturalness':
      return <Sparkles className="h-3.5 w-3.5 shrink-0" />;
  }
}

export function CorrectionCard({
  correction,
  voiceName,
  targetLanguage,
}: CorrectionCardProps) {
  const [playingTarget, setPlayingTarget] = useState<'corrected' | 'natural' | 'slow' | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const normalizedCategory = (
    typeof correction.category === 'string'
      ? correction.category.toLowerCase()
      : 'grammar'
  ) as CorrectionCategory;
  const meta = CATEGORY_META[normalizedCategory] || CATEGORY_META.grammar;

  const handlePlay = async (
    text: string,
    key: 'corrected' | 'natural' | 'slow',
    slow = false
  ) => {
    if (!text.trim() || playingTarget) return;
    setAudioError(null);
    setPlayingTarget(key);
    try {
      const audio = await playReferenceTts({
        text,
        voiceName,
        language: correction.detectedLanguage,
        variant: targetLanguage,
        slow,
      });
      audio.onended = () => setPlayingTarget(null);
      audio.onerror = () => setPlayingTarget(null);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Falha ao reproduzir áudio');
      setPlayingTarget(null);
    }
  };

  return (
    <article className="py-5 first:pt-2 last:pb-2">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className={`flex items-center gap-1.5 text-xs font-semibold ${meta.textClass}`}>
          <CategoryIcon category={normalizedCategory} />
          <span>{meta.label}</span>
          <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">
            ·
          </span>
          <span className="font-normal text-slate-500 dark:text-slate-400">
            {correction.detectedLanguage === 'pt' ? 'Português' : 'English'}
          </span>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {correction.severity === 'important'
            ? 'Prioridade alta'
            : correction.severity === 'moderate'
              ? 'Ajuste recomendado'
              : 'Detalhe fino'}
        </span>
      </div>

      <div className="space-y-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            O que disse
          </p>
          <p className="mt-0.5 break-words text-sm text-rose-700 line-through decoration-rose-400/70 dark:text-rose-300">
            “{correction.spokenText}”
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Forma correta
            </p>
            <p className="mt-0.5 break-words text-sm font-semibold text-emerald-800 dark:text-emerald-300">
              “{correction.correctedText}”
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:pt-3">
            <button
              type="button"
              onClick={() => void handlePlay(correction.correctedText, 'corrected', false)}
              disabled={playingTarget !== null}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              title="Ouvir pronúncia correta"
            >
              {playingTarget === 'corrected' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
              <span>Ouvir</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePlay(correction.correctedText, 'slow', true)}
              disabled={playingTarget !== null}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
              title="Ouvir devagar"
            >
              {playingTarget === 'slow' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <span>0.7x</span>
              )}
            </button>
          </div>
        </div>

        {correction.naturalAlternative &&
          correction.naturalAlternative.toLowerCase().trim() !==
            correction.correctedText.toLowerCase().trim() && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Alternativa mais natural
                </p>
                <p className="mt-0.5 break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                  “{correction.naturalAlternative}”
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handlePlay(correction.naturalAlternative, 'natural', false)}
                disabled={playingTarget !== null}
                className="inline-flex min-h-[38px] shrink-0 self-start items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 sm:mt-3 whitespace-nowrap"
              >
                {playingTarget === 'natural' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
                <span>Ouvir</span>
              </button>
            </div>
          )}

        {correction.phoneticTip && (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            <span className="font-semibold">Foco fonético: </span>
            <span className="break-words font-mono">{correction.phoneticTip}</span>
          </div>
        )}

        <p className="break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {correction.explanation}
        </p>

        {correction.example && (
          <p className="break-words text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">Exemplo: </span>
            {correction.example}
          </p>
        )}

        {audioError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{audioError}</p>
        )}
      </div>
    </article>
  );
}
