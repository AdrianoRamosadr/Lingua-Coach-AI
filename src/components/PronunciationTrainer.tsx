import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';
import { TARGET_LANGUAGE_OPTIONS } from '../constants/languageConfig.ts';
import type {
  CompletedDrill,
  LearnerProfileState,
  PronunciationEvaluation,
  PronunciationExercise,
  SessionConfig,
} from '../types.ts';
import {
  getSpeechRecognitionConstructor,
  playReferenceTts,
  stopAllSpeech,
} from '../utils/audio.ts';
import type { BrowserSpeechRecognition } from '../utils/audio.ts';
import { AudioWaveform } from './AudioWaveform.tsx';

interface PronunciationTrainerProps {
  config: SessionConfig;
  onConfigChange: (next: SessionConfig) => void;
  profile: LearnerProfileState;
  onDrillCompleted: (drill: CompletedDrill) => void;
}

export function PronunciationTrainer({
  config,
  onConfigChange,
  profile,
  onDrillCompleted,
}: PronunciationTrainerProps) {
  const [exercise, setExercise] = useState<PronunciationExercise | null>(null);
  const [isLoadingExercise, setIsLoadingExercise] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isPlayingModel, setIsPlayingModel] = useState(false);
  const [evaluation, setEvaluation] = useState<PronunciationEvaluation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const [liveHeard, setLiveHeard] = useState('');
  const [manualFallbackText, setManualFallbackText] = useState('');

  const speechSupported = Boolean(getSpeechRecognitionConstructor());

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const rmsPeakRef = useRef(0);
  const finalTranscriptRef = useRef('');
  const interimTranscriptRef = useRef('');

  const drillTargetLang =
    config.targetLanguage === 'auto' ? 'en-US' : config.targetLanguage;

  const fetchNextExercise = useCallback(async () => {
    setIsLoadingExercise(true);
    setError(null);
    setEvaluation(null);
    setLiveHeard('');
    setManualFallbackText('');
    try {
      const res = await fetch('/api/pronunciation/next', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetLanguage: drillTargetLang,
          explanationLanguage: config.explanationLanguage,
          level: config.level,
          recurringDifficulties: profile.recurringDifficulties.map(
            (d) => `${d.category}: ${d.pattern}`
          ),
          completedPhrases: profile.completedDrills.map((d) => d.phrase),
        }),
      });
      const data = (await res.json()) as PronunciationExercise & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao gerar exercício.');
      }
      setExercise(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha ao carregar exercício de pronúncia.'
      );
    } finally {
      setIsLoadingExercise(false);
    }
  }, [
    drillTargetLang,
    config.explanationLanguage,
    config.level,
    profile.recurringDifficulties,
    profile.completedDrills,
  ]);

  useEffect(() => {
    if (!exercise) {
      void fetchNextExercise();
    }
  }, [exercise, fetchNextExercise]);

  const stopMicResources = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setAnalyserNode(null);
  }, []);

  useEffect(() => {
    return () => {
      stopMicResources();
      stopAllSpeech();
    };
  }, [stopMicResources]);

  const handleListenModel = async (slow: boolean) => {
    if (!exercise || isPlayingModel) return;
    setIsPlayingModel(true);
    setError(null);
    try {
      const audio = await playReferenceTts({
        text: exercise.phrase,
        voiceName: config.voiceName,
        language: exercise.language,
        variant: drillTargetLang,
        slow,
      });
      audio.onended = () => setIsPlayingModel(false);
      audio.onerror = () => setIsPlayingModel(false);
    } catch (err) {
      setIsPlayingModel(false);
      setError(err instanceof Error ? err.message : 'Erro ao reproduzir áudio.');
    }
  };

  const startRecording = async () => {
    if (isRecording || isEvaluating || !exercise) return;
    setError(null);
    setEvaluation(null);
    setLiveHeard('');
    rmsPeakRef.current = 0;
    finalTranscriptRef.current = '';
    interimTranscriptRef.current = '';

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      setError('Permissão do microfone negada ou dispositivo indisponível.');
      return;
    }

    streamRef.current = stream;
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    setAnalyserNode(analyser);

    const processor = ctx.createScriptProcessor(2048, 1, 1);
    processorRef.current = processor;
    source.connect(processor);
    processor.connect(ctx.destination);

    processor.onaudioprocess = (e) => {
      const raw = e.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < raw.length; i++) {
        sumSq += raw[i] * raw[i];
      }
      const rms = Math.sqrt(sumSq / raw.length);
      if (rms > rmsPeakRef.current) {
        rmsPeakRef.current = rms;
      }
    };

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (RecognitionCtor) {
      const recognition = new RecognitionCtor();
      recognition.lang = drillTargetLang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscriptRef.current = `${finalTranscriptRef.current} ${text}`.trim();
          } else {
            interim = `${interim} ${text}`.trim();
          }
        }
        interimTranscriptRef.current = interim;
        setLiveHeard(`${finalTranscriptRef.current} ${interim}`.trim());
      };

      recognition.onerror = () => {
        // Non-fatal: RMS energy & manual fallback remain available
      };

      try {
        recognition.start();
        recognitionRef.current = recognition;
      } catch {
        recognitionRef.current = null;
      }
    }

    setIsRecording(true);
  };

  const evaluateAttempt = async (spokenOverride?: string) => {
    if (!exercise) return;
    const spoken = (
      spokenOverride ??
      (`${finalTranscriptRef.current} ${interimTranscriptRef.current}`.trim() ||
        manualFallbackText.trim())
    ).trim();

    setIsEvaluating(true);
    setError(null);

    try {
      const res = await fetch('/api/pronunciation/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spokenTranscript: spoken,
          rmsPeak: rmsPeakRef.current,
          targetPhrase: exercise.phrase,
          targetLanguage: drillTargetLang,
          explanationLanguage: config.explanationLanguage,
          level: config.level,
        }),
      });
      const data = (await res.json()) as PronunciationEvaluation & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao avaliar pronúncia.');
      }
      setEvaluation(data);
      if (data.heardClearly) {
        onDrillCompleted({
          id: `comp-${Date.now()}`,
          phrase: exercise.phrase,
          language: exercise.language,
          score: data.score,
          soundsToImprove: data.soundsToImprove.map((s) => s.sound),
          completedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao avaliar tentativa.');
    } finally {
      setIsEvaluating(false);
    }
  };

  const stopAndEvaluate = async () => {
    if (!isRecording || !exercise) return;
    setIsRecording(false);
    stopMicResources();
    await new Promise((r) => setTimeout(r, 180));
    await evaluateAttempt();
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-5 dark:border-slate-800 dark:bg-[#131924]">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100 text-balance">
            Estúdio de Treino de Pronúncia
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Ouça a pronúncia de referência, repita ao microfone e receba análise fonética detalhada dos sons que precisam de ajuste.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          <select
            aria-label="Variante do idioma para treino"
            value={drillTargetLang}
            onChange={(e) => {
              onConfigChange({
                ...config,
                targetLanguage: e.target.value as SessionConfig['targetLanguage'],
              });
              setExercise(null);
            }}
            className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none sm:w-auto dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {TARGET_LANGUAGE_OPTIONS.filter((o) => o.value !== 'auto').map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void fetchNextExercise()}
            disabled={isLoadingExercise || isRecording}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:w-auto dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {isLoadingExercise ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            <span>Novo Exercício</span>
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Target Phrase & Recording Stage */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#131924] lg:col-span-7">
          {isLoadingExercise || !exercise ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center text-slate-500 dark:text-slate-400">
              <Loader2 className="mb-3 h-7 w-7 animate-spin text-blue-600" />
              <p className="text-sm">A preparar exercício progressivo de pronúncia...</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-blue-700 dark:text-blue-400">
                    {exercise.variantLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="break-words">
                    Sons foco: {exercise.focusSounds.join(', ')}
                  </span>
                </div>

                <h2 className="mt-3 break-words font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100 text-balance">
                  “{exercise.phrase}”
                </h2>

                <p className="mt-2 break-words font-mono text-xs text-slate-600 sm:text-sm dark:text-slate-400">
                  {exercise.phoneticGuide}
                </p>

                <p className="mt-2 break-words text-sm text-slate-600 dark:text-slate-300">
                  {exercise.translationOrContext}
                </p>

                {exercise.adaptiveReason && (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Objetivo pedagógico: {exercise.adaptiveReason}
                  </p>
                )}
              </div>

              {/* Step 1: Listen */}
              <div className="flex flex-col gap-2.5 border-t border-slate-100 pt-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => void handleListenModel(false)}
                  disabled={isPlayingModel || isRecording}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:w-auto dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {isPlayingModel ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  )}
                  <span>1. Ouvir Modelo</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleListenModel(true)}
                  disabled={isPlayingModel || isRecording}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:w-auto dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <span>Ouvir Devagar (0.7x)</span>
                </button>
              </div>

              {/* Step 2: Record */}
              <div className="space-y-4 border-t border-slate-100 pt-5 dark:border-slate-800">
                <div className="rounded-lg bg-slate-50 px-4 py-2 dark:bg-slate-900/70">
                  <AudioWaveform
                    analyser={analyserNode}
                    isListening={isRecording}
                    isCoachSpeaking={isPlayingModel}
                  />
                </div>

                {liveHeard && (
                  <p className="break-words text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      Captado até agora:{' '}
                    </span>
                    “{liveHeard}”
                  </p>
                )}

                <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={() => void startRecording()}
                      disabled={isEvaluating}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 sm:w-auto whitespace-nowrap"
                    >
                      {isEvaluating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Mic className="h-4 w-4" />
                      )}
                      <span>
                        {isEvaluating
                          ? 'A analisar a sua pronúncia...'
                          : '2. Repetir ao Microfone'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void stopAndEvaluate()}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-rose-700 sm:w-auto whitespace-nowrap"
                    >
                      <Square className="h-4 w-4 fill-current" />
                      <span>Terminar Gravação e Avaliar</span>
                    </button>
                  )}

                  {evaluation && (
                    <button
                      type="button"
                      onClick={() => {
                        setEvaluation(null);
                        setLiveHeard('');
                      }}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:w-auto dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Tentar Novamente</span>
                    </button>
                  )}
                </div>

                {!speechSupported && (
                  <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Este navegador não disponibiliza reconhecimento automático de voz. Pode escrever abaixo exatamente o que pronunciou para comparar com a frase alvo:
                    </p>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={manualFallbackText}
                        onChange={(e) => setManualFallbackText(e.target.value)}
                        placeholder="Escreva a frase pronunciada..."
                        className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={!manualFallbackText.trim() || isEvaluating}
                        onClick={() => {
                          rmsPeakRef.current = 0.08;
                          void evaluateAttempt(manualFallbackText);
                        }}
                        className="min-h-[42px] rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 dark:bg-blue-600 dark:hover:bg-blue-700 whitespace-nowrap"
                      >
                        Comparar Texto
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right: Evaluation Breakdown */}
        <aside className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#131924] lg:col-span-5">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Análise da Sua Pronúncia
          </h3>

          {!evaluation ? (
            <div className="mt-8 flex min-h-[200px] flex-col items-center justify-center text-center">
              <Mic className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="max-w-xs text-sm text-slate-500 dark:text-slate-400">
                Grave a sua tentativa para ver o que foi reconhecido, os sons bem articulados e onde ajustar a pronúncia.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-5">
              <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Precisão fonética estimada
                  </p>
                  <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">
                    {evaluation.heardClearly
                      ? evaluation.shouldRepeat
                        ? 'Recomendado repetir mais uma vez'
                        : 'Excelente clareza — pronto para avançar'
                      : 'Áudio pouco audível'}
                  </p>
                </div>
                <div className="shrink-0 font-mono text-3xl font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                  {evaluation.score}
                  <span className="text-sm font-normal text-slate-400">/100</span>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  O que foi reconhecido
                </p>
                <p className="mt-1 break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                  “{evaluation.spokenTranscript || '—'}”
                </p>
              </div>

              <p className="break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {evaluation.comparisonSummary}
              </p>

              {evaluation.accurateSounds.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Palavras e sons claros</span>
                  </p>
                  <p className="break-words text-sm text-slate-700 dark:text-slate-300">
                    {evaluation.accurateSounds.join(' · ')}
                  </p>
                </div>
              )}

              {evaluation.soundsToImprove.length > 0 && (
                <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    Pontos que precisam de melhoria
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {evaluation.soundsToImprove.map((item, idx) => (
                      <div key={idx} className="py-3 first:pt-0 last:pb-0">
                        <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {item.sound}
                        </p>
                        <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-400">
                          {item.whatHappened}
                        </p>
                        <p className="mt-1 break-words text-xs font-medium text-blue-700 dark:text-blue-400">
                          Como corrigir: {item.howToFix}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => void fetchNextExercise()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                <span>Avançar para o Próximo Exercício</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
