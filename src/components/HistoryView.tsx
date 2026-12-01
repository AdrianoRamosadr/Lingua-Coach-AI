import { useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  History,
  Loader2,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  CATEGORY_META,
  LEARNING_MODE_OPTIONS,
  TARGET_LANGUAGE_OPTIONS,
} from '../constants/languageConfig.ts';
import type { LearnerProfileState, SessionConfig } from '../types.ts';
import { playReferenceTts } from '../utils/audio.ts';
import { CorrectionCard } from './CorrectionCard.tsx';

interface HistoryViewProps {
  profile: LearnerProfileState;
  config: SessionConfig;
  onOpenReport: (sessionId: string) => void;
  onClearHistory: () => void;
}

export function HistoryView({
  profile,
  config,
  onOpenReport,
  onClearHistory,
}: HistoryViewProps) {
  const [tab, setTab] = useState<
    'sessions' | 'difficulties' | 'vocabulary' | 'drills'
  >('sessions');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handlePlayTerm = async (id: string, text: string, language: 'pt' | 'en') => {
    if (playingId) return;
    setPlayingId(id);
    try {
      const audio = await playReferenceTts({
        text,
        voiceName: config.voiceName,
        language,
        variant: config.targetLanguage,
      });
      audio.onended = () => setPlayingId(null);
      audio.onerror = () => setPlayingId(null);
    } catch {
      setPlayingId(null);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(profile, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lingua-coach-progresso-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-5 dark:border-slate-800 dark:bg-[#131924]">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100 text-balance">
            Histórico e Personalização
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            O Lingua Coach utiliza automaticamente as suas dificuldades recorrentes para adaptar os próximos diálogos e exercícios.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar Progresso</span>
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Limpar Histórico</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmReset(false);
                }}
                className="min-h-[42px] rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap"
              >
                Confirmar Limpeza
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[42px] rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap"
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Segmented Navigation */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-1 dark:border-slate-800 dark:bg-[#131924]">
        <button
          type="button"
          onClick={() => setTab('sessions')}
          className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm whitespace-nowrap ${
            tab === 'sessions'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Conversas ({profile.sessions.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('difficulties')}
          className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm whitespace-nowrap ${
            tab === 'difficulties'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Dificuldades ({profile.recurringDifficulties.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('vocabulary')}
          className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm whitespace-nowrap ${
            tab === 'vocabulary'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Vocabulário ({profile.learnedVocabulary.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('drills')}
          className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm whitespace-nowrap ${
            tab === 'drills'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Pronúncia ({profile.completedDrills.length})
        </button>
      </div>

      {/* Tab Content */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#131924]">
        {tab === 'sessions' &&
          (profile.sessions.length === 0 ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center text-center">
              <History className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
                Nenhuma conversa guardada ainda. Finalize uma sessão para arquivar a transcrição e os erros corrigidos.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {profile.sessions.map((session) => {
                const isExpanded = expandedSessionId === session.id;
                const langLabel =
                  TARGET_LANGUAGE_OPTIONS.find(
                    (o) => o.value === session.targetLanguage
                  )?.label || session.targetLanguage;
                const modeLabel =
                  LEARNING_MODE_OPTIONS.find(
                    (m) => m.value === session.learningMode
                  )?.label || session.learningMode;

                return (
                  <div key={session.id} className="py-5 first:pt-1 last:pb-1">
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          <span>{modeLabel}</span>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono text-blue-700 dark:text-blue-400">
                            {session.scores.overall}/100
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span>
                            {new Date(session.createdAt).toLocaleString('pt-PT')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{langLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{session.wordsSpoken} palavras</span>
                          <span aria-hidden="true">·</span>
                          <span>{session.errorCount} correções</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenReport(session.id)}
                          className="min-h-[38px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          Ver Relatório
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSessionId(isExpanded ? null : session.id)
                          }
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          <span>{isExpanded ? 'Ocultar' : 'Detalhes'}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-4 space-y-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                        <div>
                          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                            Transcrição da Conversa
                          </h3>
                          <div className="mt-2 space-y-2">
                            {session.transcript.map((m) => (
                              <p
                                key={m.id}
                                className="break-words text-sm text-slate-700 dark:text-slate-300"
                              >
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {m.speaker === 'user' ? 'Você: ' : 'Professor: '}
                                </span>
                                {m.text}
                              </p>
                            ))}
                          </div>
                        </div>

                        {session.corrections.length > 0 && (
                          <div>
                            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                              Correções Registadas
                            </h3>
                            <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                              {session.corrections.map((c) => (
                                <CorrectionCard
                                  key={c.id}
                                  correction={c}
                                  voiceName={config.voiceName}
                                  targetLanguage={session.targetLanguage}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

        {tab === 'difficulties' &&
          (profile.recurringDifficulties.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Ainda não foram registadas dificuldades recorrentes. Conforme concluir sessões, os padrões repetidos aparecerão aqui.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {profile.recurringDifficulties.map((d, idx) => {
                const normalizedCat = String(d.category || 'grammar').toLowerCase() as keyof typeof CATEGORY_META;
                const meta = CATEGORY_META[normalizedCat] || CATEGORY_META.grammar;
                return (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-4 py-4 first:pt-1 last:pb-1"
                  >
                    <div className="min-w-0">
                      <span className={`text-xs font-semibold ${meta.textClass}`}>
                        {meta.label}
                      </span>
                      <p className="mt-1 break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                        {d.pattern}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Último registo: {new Date(d.lastSeen).toLocaleDateString('pt-PT')}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                      {d.occurrences}×
                    </span>
                  </div>
                );
              })}
            </div>
          ))}

        {tab === 'vocabulary' &&
          (profile.learnedVocabulary.length === 0 ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center text-center">
              <BookOpen className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
                As expressões e palavras novas sugeridas durante as sessões serão guardadas aqui.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {profile.learnedVocabulary.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.term}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {item.language === 'pt' ? 'Português' : 'English'} · {item.meaning}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-300">
                      “{item.naturalUsage}”
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handlePlayTerm(
                        item.id,
                        item.naturalUsage || item.term,
                        item.language
                      )
                    }
                    disabled={playingId !== null}
                    className="inline-flex min-h-[38px] shrink-0 self-start items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    {playingId === item.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    <span>Ouvir</span>
                  </button>
                </div>
              ))}
            </div>
          ))}

        {tab === 'drills' &&
          (profile.completedDrills.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Ainda não concluiu nenhum exercício no Estúdio de Pronúncia.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {profile.completedDrills.map((drill) => (
                <div
                  key={drill.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-1 last:pb-1"
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                      “{drill.phrase}”
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {drill.language === 'pt' ? 'Português' : 'English'} ·{' '}
                      {new Date(drill.completedAt).toLocaleString('pt-PT')}
                      {drill.soundsToImprove.length > 0 &&
                        ` · Foco: ${drill.soundsToImprove.join(', ')}`}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                    {drill.score}/100
                  </span>
                </div>
              ))}
            </div>
          ))}
      </section>
    </div>
  );
}
