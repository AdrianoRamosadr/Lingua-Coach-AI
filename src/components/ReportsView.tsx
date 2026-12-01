import { useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Loader2,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import {
  CATEGORY_META,
  LEARNING_MODE_OPTIONS,
  TARGET_LANGUAGE_OPTIONS,
} from '../constants/languageConfig.ts';
import type { SessionConfig, SessionReport } from '../types.ts';
import { playReferenceTts } from '../utils/audio.ts';

interface ReportsViewProps {
  sessions: SessionReport[];
  selectedSessionId: string | null;
  onSelectSession: (id: string) => void;
  config: SessionConfig;
  onGoToLive: () => void;
}

export function ReportsView({
  sessions,
  selectedSessionId,
  onSelectSession,
  config,
  onGoToLive,
}: ReportsViewProps) {
  const [playingWord, setPlayingWord] = useState<string | null>(null);

  if (sessions.length === 0) {
    return (
      <section className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#131924]">
        <BarChart3 className="mb-3 h-10 w-10 text-slate-300 dark:text-slate-600" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Ainda não existem relatórios de sessão
        </h2>
        <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Inicie uma conversa na aba Sessão ao Vivo e clique em “Finalizar e Avaliar” para receber pontuações detalhadas em Pronúncia, Gramática, Vocabulário, Fluência e Naturalidade.
        </p>
        <button
          type="button"
          onClick={onGoToLive}
          className="mt-6 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
        >
          Ir para Sessão ao Vivo
        </button>
      </section>
    );
  }

  const activeReport =
    sessions.find((s) => s.id === selectedSessionId) || sessions[0];

  const chronological = [...sessions].slice(0, 10).reverse();

  const scoreMetrics = [
    { label: 'Pronúncia', value: activeReport.scores.pronunciation },
    { label: 'Gramática', value: activeReport.scores.grammar },
    { label: 'Vocabulário', value: activeReport.scores.vocabulary },
    { label: 'Fluência', value: activeReport.scores.fluency },
    { label: 'Naturalidade', value: activeReport.scores.naturalness },
  ];

  const langLabel =
    TARGET_LANGUAGE_OPTIONS.find((o) => o.value === activeReport.targetLanguage)
      ?.label || activeReport.targetLanguage;
  const modeLabel =
    LEARNING_MODE_OPTIONS.find((m) => m.value === activeReport.learningMode)
      ?.label || activeReport.learningMode;

  const handlePlayWord = async (word: string, lang: 'pt' | 'en') => {
    if (playingWord) return;
    setPlayingWord(word);
    try {
      const audio = await playReferenceTts({
        text: word,
        voiceName: config.voiceName,
        language: lang,
        variant: activeReport.targetLanguage,
        slow: true,
      });
      audio.onended = () => setPlayingWord(null);
      audio.onerror = () => setPlayingWord(null);
    } catch {
      setPlayingWord(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Session Switcher */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Relatório de Desempenho e Evolução
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{new Date(activeReport.createdAt).toLocaleString('pt-PT')}</span>
            <span aria-hidden="true">·</span>
            <span>{langLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{modeLabel}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Selecionar sessão avaliada"
            value={activeReport.id}
            onChange={(e) => onSelectSession(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {sessions.map((s, idx) => (
              <option key={s.id} value={s.id}>
                Sessão #{sessions.length - idx} · {new Date(s.createdAt).toLocaleDateString('pt-PT')} ({s.scores.overall}/100)
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Overall + 5 Independent Category Scores */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#131924] lg:col-span-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Pontuação Geral da Sessão
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-5xl font-semibold tabular-nums text-blue-700 dark:text-blue-400">
              {activeReport.scores.overall}
            </span>
            <span className="font-mono text-lg text-slate-400">/100</span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Estimativa educativa para acompanhamento do progresso — não constitui certificação oficial de proficiência.
          </p>

          <div className="mt-6 grid grid-cols-3 gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Palavras</p>
              <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {activeReport.wordsSpoken}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Erros</p>
              <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {activeReport.errorCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Duração</p>
              <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {Math.max(1, Math.round(activeReport.durationSeconds / 60))}m
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#131924] lg:col-span-8">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Pontuações por Competência
          </h2>
          <div className="mt-5 space-y-4">
            {scoreMetrics.map((metric) => (
              <div key={metric.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {metric.label}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {metric.value}/100
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-300 dark:bg-blue-500"
                    style={{ width: `${metric.value}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Evolution Summary & Multi-Session Trend */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#131924] lg:col-span-6">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Evolução ao Longo das Sessões
            </h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {activeReport.evolutionSummary}
          </p>

          {chronological.length > 1 && (
            <div className="mt-5">
              <div className="flex h-32 items-end gap-3 border-b border-slate-100 pb-2 dark:border-slate-800">
                {chronological.map((s, idx) => (
                  <div key={s.id} className="flex flex-1 flex-col items-center gap-1.5">
                    <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {s.scores.overall}
                    </span>
                    <div
                      className={`w-full max-w-[36px] rounded-t-md transition-all ${
                        s.id === activeReport.id
                          ? 'bg-blue-600 dark:bg-blue-500'
                          : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                      style={{ height: `${Math.max(12, s.scores.overall * 0.85)}px` }}
                    />
                    <span className="font-mono text-[11px] text-slate-400">
                      S{idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#131924] lg:col-span-6">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Recomendações Personalizadas
          </h2>
          <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {activeReport.recommendations.map((rec, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 py-3 text-sm text-slate-700 first:pt-0 last:pb-0 dark:text-slate-300"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <span>{rec}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Frequent Errors & Words to Practice */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#131924] lg:col-span-6">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Erros Mais Frequentes
          </h2>
          {activeReport.frequentErrors.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              Excelente sessão — nenhum padrão de erro recorrente identificado.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {activeReport.frequentErrors.map((err, idx) => {
                const normalizedCat = String(err.category || 'grammar').toLowerCase() as keyof typeof CATEGORY_META;
                const meta = CATEGORY_META[normalizedCat] || CATEGORY_META.grammar;
                return (
                  <div key={idx} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-semibold ${meta.textClass}`}>
                        {meta.label}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {err.count}×
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                      {err.pattern}
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      {err.tip}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#131924] lg:col-span-6">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Palavras e Sons para Treinar
          </h2>
          {activeReport.wordsToPractice.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              Nenhuma palavra crítica sinalizada nesta sessão.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {activeReport.wordsToPractice.map((item, idx) => (
                <div key={idx} className="flex items-start justify-between gap-3 py-3.5 first:pt-0 last:pb-0">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.word}
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {item.phoneticFocus}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      {item.reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handlePlayWord(item.word, item.language === 'pt' ? 'pt' : 'en')}
                    disabled={playingWord !== null}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {playingWord === item.word ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    <span>Ouvir</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
