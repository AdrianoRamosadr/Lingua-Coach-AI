import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileBarChart2,
  Loader2,
  Mic,
  MicOff,
  Send,
  SlidersHorizontal,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  CATEGORY_META,
  CORRECTION_TIMING_OPTIONS,
  EXPLANATION_LANGUAGE_OPTIONS,
  LEARNING_LEVEL_OPTIONS,
  LEARNING_MODE_OPTIONS,
  TARGET_LANGUAGE_OPTIONS,
  VOICE_OPTIONS,
} from '../constants/languageConfig.ts';
import type {
  CorrectionCategory,
  CorrectionItem,
  LearnerProfileState,
  SessionConfig,
  SessionReport,
  SpeechAnalysisResult,
  TranscriptMessage,
  VocabularyItem,
} from '../types.ts';
import {
  getSpeechRecognitionConstructor,
  playReferenceTts,
  stopAllSpeech,
} from '../utils/audio.ts';
import type {
  BrowserSpeechRecognition,
  SpeechPlaybackHandle,
} from '../utils/audio.ts';
import { AudioWaveform } from './AudioWaveform.tsx';
import { CorrectionCard } from './CorrectionCard.tsx';

interface LiveSessionStudioProps {
  config: SessionConfig;
  onConfigChange: (next: SessionConfig) => void;
  profile: LearnerProfileState;
  onSaveVocabulary: (items: VocabularyItem[]) => void;
  onSessionCompleted: (report: SessionReport) => void;
}

type ConnectionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'error';

const QUICK_TEST_PHRASES = [
  'I have 20 years and I live in Angola.',
  'I am 20 years old and I live in Angola.',
  'Para mim fazer esse exercício é difícil.',
];

export function LiveSessionStudio({
  config,
  onConfigChange,
  profile,
  onSaveVocabulary,
  onSessionCompleted,
}: LiveSessionStudioProps) {
  const [connState, setConnState] = useState<ConnectionState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptMessage[]>([]);
  const [corrections, setCorrections] = useState<CorrectionItem[]>([]);
  const [sessionVocab, setSessionVocab] = useState<VocabularyItem[]>([]);
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [activeRightTab, setActiveRightTab] = useState<'corrections' | 'vocabulary'>('corrections');
  const [categoryFilter, setCategoryFilter] = useState<CorrectionCategory | 'all'>('all');
  const [textInput, setTextInput] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const [playingCoachMsgId, setPlayingCoachMsgId] = useState<string | null>(null);
  const [showMobileConfig, setShowMobileConfig] = useState(false);
  const [autoMicLang, setAutoMicLang] = useState<'en-US' | 'pt-PT'>('en-US');

  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const speechHandleRef = useRef<SpeechPlaybackHandle | null>(null);

  const userDraftRef = useRef('');
  const pendingFinalRef = useRef('');
  const pauseCountRef = useRef(0);
  const wasSpeakingRef = useRef(false);
  const silenceTimerRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const transcriptRef = useRef<TranscriptMessage[]>([]);
  const configRef = useRef<SessionConfig>(config);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const correctionsPanelRef = useRef<HTMLElement | null>(null);
  const voiceActiveRef = useRef(false);
  const coachSpeakingRef = useRef(false);
  const isSubmittingTurnRef = useRef(false);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    transcriptRef.current = transcript;
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, liveUserDraft]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopRecognition = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
  }, []);

  const teardownAudio = useCallback(() => {
    voiceActiveRef.current = false;
    coachSpeakingRef.current = false;
    isSubmittingTurnRef.current = false;
    stopTimer();
    stopRecognition();
    stopAllSpeech();

    if (speechHandleRef.current) {
      speechHandleRef.current.stop();
      speechHandleRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== 'closed') {
      void inputAudioCtxRef.current.close();
      inputAudioCtxRef.current = null;
    }
    setAnalyserNode(null);
  }, [stopRecognition, stopTimer]);

  useEffect(() => {
    return () => {
      teardownAudio();
    };
  }, [teardownAudio]);

  const speakCoachReply = useCallback(
    async (text: string, detectedUserLang?: 'pt' | 'en' | 'unknown') => {
      if (!text.trim()) return;
      coachSpeakingRef.current = true;
      setConnState('speaking');

      const lang: 'pt' | 'en' =
        configRef.current.explanationLanguage === 'pt'
          ? 'pt'
          : detectedUserLang === 'pt'
            ? 'pt'
            : configRef.current.targetLanguage.startsWith('pt')
              ? 'pt'
              : 'en';

      try {
        const handle = await playReferenceTts({
          text,
          voiceName: configRef.current.voiceName,
          language: lang,
          variant: configRef.current.targetLanguage,
        });
        speechHandleRef.current = handle;
        handle.onended = () => {
          speechHandleRef.current = null;
          coachSpeakingRef.current = false;
          setConnState(voiceActiveRef.current ? 'listening' : 'idle');
        };
        handle.onerror = () => {
          speechHandleRef.current = null;
          coachSpeakingRef.current = false;
          setConnState(voiceActiveRef.current ? 'listening' : 'idle');
        };
      } catch {
        coachSpeakingRef.current = false;
        setConnState(voiceActiveRef.current ? 'listening' : 'idle');
      }
    },
    []
  );

  const processUserUtterance = useCallback(
    async (spokenText: string, options: { speakReply: boolean; pauseCount?: number }) => {
      const clean = spokenText.trim();
      if (!clean || isSubmittingTurnRef.current) return;

      isSubmittingTurnRef.current = true;
      setErrorMessage(null);
      setIsAnalyzing(true);
      setConnState('processing');

      const userMsgId = `msg-u-${Date.now()}`;
      setTranscript((prev) => [
        ...prev,
        {
          id: userMsgId,
          speaker: 'user',
          text: clean,
          timestamp: Date.now(),
        },
      ]);

      try {
        const recentContext = transcriptRef.current
          .slice(-6)
          .map((m) => `${m.speaker === 'user' ? 'Aluno' : 'Professor'}: ${m.text}`)
          .join('\n');

        const recurring = profile.recurringDifficulties.map(
          (d) => `${d.category}: ${d.pattern}`
        );

        const [analysisRes, replyRes] = await Promise.all([
          fetch('/api/analyze-speech', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              transcript: clean,
              config: configRef.current,
              recentContext,
              pauseCount: options.pauseCount ?? 0,
            }),
          }),
          fetch('/api/coach/reply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userText: clean,
              config: configRef.current,
              history: transcriptRef.current.slice(-8).map((m) => ({
                speaker: m.speaker,
                text: m.text,
              })),
              recurringDifficulties: recurring,
            }),
          }),
        ]);

        let detectedLang: 'pt' | 'en' | 'unknown' = 'unknown';

        if (analysisRes.ok) {
          const analysis = (await analysisRes.json()) as SpeechAnalysisResult;
          detectedLang = analysis.detectedLanguage;

          const newCorrections: CorrectionItem[] = (analysis.corrections || []).map(
            (c, idx) => ({
              ...c,
              id: `corr-${Date.now()}-${idx}`,
              timestamp: Date.now(),
            })
          );

          const newVocab: VocabularyItem[] = (analysis.suggestedVocabulary || []).map(
            (v, idx) => ({
              ...v,
              id: `voc-${Date.now()}-${idx}`,
              learnedAt: Date.now(),
            })
          );

          setTranscript((prev) =>
            prev.map((msg) =>
              msg.id === userMsgId
                ? {
                    ...msg,
                    text: analysis.accurateTranscript || msg.text,
                    detectedLanguage: analysis.detectedLanguage,
                    isUnclear: analysis.needsClarification,
                    isCorrectAsSpoken:
                      analysis.isAlreadyNaturalAndCorrect && newCorrections.length === 0,
                    correctionIds: newCorrections.map((c) => c.id),
                  }
                : msg
            )
          );

          if (newCorrections.length > 0) {
            setCorrections((prev) => [...newCorrections, ...prev]);
          }
          if (newVocab.length > 0) {
            setSessionVocab((prev) => [...newVocab, ...prev]);
            onSaveVocabulary(newVocab);
          }
        }

        const replyData = (await replyRes.json()) as { reply?: string; error?: string };
        if (!replyRes.ok || !replyData.reply) {
          throw new Error(replyData.error || 'Não foi possível obter resposta do professor.');
        }

        setTranscript((prev) => [
          ...prev,
          {
            id: `msg-c-${Date.now()}`,
            speaker: 'coach',
            text: replyData.reply!,
            timestamp: Date.now(),
          },
        ]);

        if (options.speakReply) {
          await speakCoachReply(replyData.reply, detectedLang);
        } else {
          setConnState(voiceActiveRef.current ? 'listening' : 'idle');
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Erro ao processar a frase.'
        );
        setConnState(voiceActiveRef.current ? 'listening' : 'idle');
      } finally {
        isSubmittingTurnRef.current = false;
        setIsAnalyzing(false);
      }
    },
    [onSaveVocabulary, profile.recurringDifficulties, speakCoachReply]
  );

  const flushSpeechDraft = useCallback(
    (force = false) => {
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      const pending = (pendingFinalRef.current || userDraftRef.current).trim();
      if (!pending || (!voiceActiveRef.current && !force)) return;
      pendingFinalRef.current = '';
      userDraftRef.current = '';
      setLiveUserDraft('');
      const pauses = pauseCountRef.current;
      pauseCountRef.current = 0;
      void processUserUtterance(pending, { speakReply: true, pauseCount: pauses });
    },
    [processUserUtterance]
  );

  const startRecognitionInstance = useCallback(
    (langCode: string) => {
      const RecognitionCtor = getSpeechRecognitionConstructor();
      if (!RecognitionCtor) return false;

      stopRecognition();
      const recognition = new RecognitionCtor();
      recognition.lang = langCode;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        if (!voiceActiveRef.current || coachSpeakingRef.current) return;

        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            pendingFinalRef.current = `${pendingFinalRef.current} ${text}`.trim();
          } else {
            interim = `${interim} ${text}`.trim();
          }
        }

        const combined = `${pendingFinalRef.current} ${interim}`.trim();
        userDraftRef.current = combined;
        setLiveUserDraft(combined);

        if (silenceTimerRef.current !== null) {
          window.clearTimeout(silenceTimerRef.current);
        }
        if (combined) {
          silenceTimerRef.current = window.setTimeout(() => {
            if (pendingFinalRef.current.trim() || userDraftRef.current.trim()) {
              flushSpeechDraft();
            }
          }, 1350);
        }
      };

      recognition.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setErrorMessage(
            'Permissão do microfone ou reconhecimento de voz bloqueada no navegador.'
          );
        }
      };

      recognition.onend = () => {
        if (voiceActiveRef.current) {
          try {
            recognition.start();
          } catch {
            // ignore restart race
          }
        }
      };

      try {
        recognition.start();
        recognitionRef.current = recognition;
        return true;
      } catch {
        return false;
      }
    },
    [flushSpeechDraft, stopRecognition]
  );

  const startLiveSession = async () => {
    if (
      voiceActiveRef.current ||
      connState === 'connecting' ||
      connState === 'listening' ||
      connState === 'speaking'
    ) {
      return;
    }

    setErrorMessage(null);
    setInfoNotice(null);
    setConnState('connecting');
    pauseCountRef.current = 0;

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
      setConnState('error');
      setErrorMessage(
        'Não foi possível aceder ao microfone. Verifique as permissões do navegador ou utilize o campo de texto abaixo para praticar.'
      );
      return;
    }

    mediaStreamRef.current = stream;
    voiceActiveRef.current = true;

    try {
      const inputCtx = new AudioContext();
      inputAudioCtxRef.current = inputCtx;
      if (inputCtx.state === 'suspended') {
        await inputCtx.resume();
      }

      const source = inputCtx.createMediaStreamSource(stream);
      const analyser = inputCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      setAnalyserNode(analyser);

      const processor = inputCtx.createScriptProcessor(2048, 1, 1);
      processorRef.current = processor;
      source.connect(processor);
      processor.connect(inputCtx.destination);

      let silenceFrames = 0;
      processor.onaudioprocess = (e) => {
        if (!voiceActiveRef.current || coachSpeakingRef.current) return;
        const raw = e.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < raw.length; i++) {
          sumSq += raw[i] * raw[i];
        }
        const rms = Math.sqrt(sumSq / raw.length);
        if (rms > 0.018) {
          wasSpeakingRef.current = true;
          silenceFrames = 0;
        } else if (wasSpeakingRef.current) {
          silenceFrames += 1;
          if (silenceFrames === 12) {
            pauseCountRef.current += 1;
            wasSpeakingRef.current = false;
          }
        }
      };

      const recognitionLang =
        configRef.current.targetLanguage === 'auto'
          ? autoMicLang
          : configRef.current.targetLanguage;

      const started = startRecognitionInstance(recognitionLang);
      if (!started) {
        setInfoNotice(
          'O microfone está ativo para monitorização, mas este navegador não suporta transcrição automática de voz. Use o campo de texto abaixo ou experimente no Chrome/Edge.'
        );
      }

      setConnState('listening');
      if (timerRef.current === null) {
        timerRef.current = window.setInterval(() => {
          setElapsedSeconds((s) => s + 1);
        }, 1000);
      }
    } catch (err) {
      teardownAudio();
      setConnState('error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Erro ao iniciar captura de áudio.'
      );
    }
  };

  const pauseLiveSession = () => {
    const hasPending = Boolean((pendingFinalRef.current || userDraftRef.current).trim());
    if (hasPending) {
      flushSpeechDraft(true);
    }
    teardownAudio();
    if (!hasPending) {
      setConnState('idle');
    }
  };

  const toggleAutoMicLanguage = () => {
    const nextLang = autoMicLang === 'en-US' ? 'pt-PT' : 'en-US';
    setAutoMicLang(nextLang);
    if (voiceActiveRef.current) {
      startRecognitionInstance(nextLang);
    }
  };

  const handleSendTextMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    setTextInput('');
    await processUserUtterance(trimmed, { speakReply: false });
  };

  const handlePlayCoachMessage = async (msg: TranscriptMessage) => {
    if (playingCoachMsgId) return;
    setPlayingCoachMsgId(msg.id);
    try {
      const lang: 'pt' | 'en' =
        config.explanationLanguage === 'pt' || config.targetLanguage.startsWith('pt')
          ? 'pt'
          : 'en';
      const audio = await playReferenceTts({
        text: msg.text,
        voiceName: config.voiceName,
        language: lang,
        variant: config.targetLanguage,
      });
      audio.onended = () => setPlayingCoachMsgId(null);
      audio.onerror = () => setPlayingCoachMsgId(null);
    } catch {
      setPlayingCoachMsgId(null);
    }
  };

  const handleFinishSession = async () => {
    teardownAudio();
    setConnState('idle');

    if (transcriptRef.current.length === 0) {
      setErrorMessage(
        'Fale ou escreva pelo menos uma frase antes de gerar o relatório da sessão.'
      );
      return;
    }

    setIsGeneratingReport(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/session/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: transcriptRef.current,
          corrections,
          durationSeconds: Math.max(elapsedSeconds, transcriptRef.current.length * 12),
          config,
          previousOverallScores: profile.sessions
            .slice(-5)
            .map((s) => s.scores.overall),
        }),
      });
      const report = (await res.json()) as SessionReport & { error?: string };
      if (!res.ok) {
        throw new Error(report.error || 'Erro ao gerar relatório.');
      }
      onSessionCompleted(report);
      setTranscript([]);
      setCorrections([]);
      setSessionVocab([]);
      setElapsedSeconds(0);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Falha ao gerar relatório da sessão.'
      );
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const isActiveLive =
    voiceActiveRef.current ||
    connState === 'connecting' ||
    connState === 'listening' ||
    connState === 'speaking';

  const activeModeMeta =
    LEARNING_MODE_OPTIONS.find((m) => m.value === config.learningMode) ||
    LEARNING_MODE_OPTIONS[0];

  const activeLangMeta =
    TARGET_LANGUAGE_OPTIONS.find((l) => l.value === config.targetLanguage) ||
    TARGET_LANGUAGE_OPTIONS[0];

  const filteredCorrections =
    categoryFilter === 'all'
      ? corrections
      : corrections.filter((c) => c.category === categoryFilter);

  const hideCorrectionsUntilEnd =
    config.correctionTiming === 'end_of_session' && isActiveLive;

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const statusDescriptor = () => {
    switch (connState) {
      case 'connecting':
        return {
          label: 'A iniciar microfone...',
          tone: 'text-amber-700 dark:text-amber-300',
          icon: <Loader2 className="h-4 w-4 animate-spin" />,
        };
      case 'listening':
        return {
          label: 'A ouvir a sua fala',
          tone: 'text-blue-700 dark:text-blue-300',
          icon: <Mic className="h-4 w-4" />,
        };
      case 'processing':
        return {
          label: 'A processar análise...',
          tone: 'text-indigo-700 dark:text-indigo-300',
          icon: <Loader2 className="h-4 w-4 animate-spin" />,
        };
      case 'speaking':
        return {
          label: 'Professor a falar',
          tone: 'text-sky-700 dark:text-sky-300',
          icon: <Volume2 className="h-4 w-4" />,
        };
      case 'error':
        return {
          label: 'Microfone indisponível',
          tone: 'text-rose-700 dark:text-rose-300',
          icon: <XCircle className="h-4 w-4" />,
        };
      default:
        return {
          label: 'Pronto para iniciar',
          tone: 'text-slate-600 dark:text-slate-400',
          icon: <Mic className="h-4 w-4" />,
        };
    }
  };

  const statusInfo = statusDescriptor();

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Workspace Configuration Strip (Collapsible on narrow mobile screens) */}
      <section
        aria-label="Configuração da sessão"
        className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 dark:border-slate-800 dark:bg-[#131924]"
      >
        <div className="flex items-center justify-between gap-3 sm:hidden">
          <div className="min-w-0 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {activeLangMeta.shortLabel}
            </span>
            <span className="mx-1.5 text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="truncate">{activeModeMeta.label}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowMobileConfig((v) => !v)}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Configurar</span>
            {showMobileConfig ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div
          className={`${
            showMobileConfig ? 'mt-3 grid' : 'hidden sm:grid'
          } grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6`}
        >
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Idioma de prática (PT / EN)
            </span>
            <select
              value={config.targetLanguage}
              disabled={isActiveLive}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  targetLanguage: e.target.value as SessionConfig['targetLanguage'],
                })
              }
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {TARGET_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Explicações em
            </span>
            <select
              value={config.explanationLanguage}
              disabled={isActiveLive}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  explanationLanguage: e.target
                    .value as SessionConfig['explanationLanguage'],
                })
              }
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {EXPLANATION_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Nível de aprendizagem
            </span>
            <select
              value={config.level}
              disabled={isActiveLive}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  level: e.target.value as SessionConfig['level'],
                })
              }
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {LEARNING_LEVEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} ({opt.cefr})
                </option>
              ))}
            </select>
          </label>

          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Modo de aprendizagem
            </span>
            <select
              value={config.learningMode}
              disabled={isActiveLive}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  learningMode: e.target.value as SessionConfig['learningMode'],
                })
              }
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {LEARNING_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Momento da correção
            </span>
            <select
              value={config.correctionTiming}
              disabled={isActiveLive}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  correctionTiming: e.target
                    .value as SessionConfig['correctionTiming'],
                })
              }
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {CORRECTION_TIMING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Voz do professor
            </span>
            <select
              value={config.voiceName}
              disabled={isActiveLive}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  voiceName: e.target.value as SessionConfig['voiceName'],
                })
              }
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {VOICE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} — {opt.tone}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-3 hidden flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 sm:flex dark:border-slate-800 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {activeModeMeta.label}
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeModeMeta.description}</span>
          </div>
          <span className="text-slate-500 dark:text-slate-400">
            Idiomas ativos: Português e Inglês ({activeLangMeta.variantNote})
          </span>
        </div>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1 break-words">{errorMessage}</div>
        </div>
      )}

      {infoNotice && (
        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1 break-words">{infoNotice}</div>
        </div>
      )}

      {/* Two-Zone Pedagogical Studio */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Zone: Live Voice Console & Transcript */}
        <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924] lg:col-span-7">
          {/* Voice Control Header */}
          <div className="border-b border-slate-100 p-4 sm:p-6 dark:border-slate-800">
            <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className={`flex flex-wrap items-center gap-2 text-sm font-semibold ${statusInfo.tone}`}>
                  {statusInfo.icon}
                  <span>{statusInfo.label}</span>
                  {isAnalyzing && (
                    <>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                        A analisar frase...
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{activeLangMeta.shortLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>Voz {config.voiceName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatDuration(elapsedSeconds)}</span>
                  {config.targetLanguage === 'auto' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={toggleAutoMicLanguage}
                        className="font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-400"
                      >
                        Mic: {autoMicLang === 'en-US' ? 'Inglês' : 'Português'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
                {!isActiveLive ? (
                  <button
                    type="button"
                    onClick={() => void startLiveSession()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:w-auto whitespace-nowrap shrink-0"
                  >
                    <Mic className="h-4 w-4" />
                    <span>Iniciar Conversa por Voz</span>
                  </button>
                ) : (
                  <>
                    {connState === 'listening' && liveUserDraft.trim() && (
                      <button
                        type="button"
                        onClick={() => flushSpeechDraft(true)}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 sm:w-auto whitespace-nowrap shrink-0"
                      >
                        <Send className="h-4 w-4" />
                        <span>Enviar Fala</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={pauseLiveSession}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-rose-700 sm:w-auto whitespace-nowrap shrink-0"
                    >
                      <Square className="h-4 w-4 fill-current" />
                      <span>Parar Microfone</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void handleFinishSession()}
                  disabled={isGeneratingReport || transcript.length === 0}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 sm:w-auto dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {isGeneratingReport ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileBarChart2 className="h-4 w-4" />
                  )}
                  <span>Finalizar e Avaliar</span>
                </button>
              </div>
            </div>

            <div className="mt-4 rounded-lg bg-slate-50 px-3 py-2 sm:mt-5 sm:px-4 dark:bg-slate-900/70">
              <AudioWaveform
                analyser={analyserNode}
                isListening={connState === 'listening'}
                isCoachSpeaking={connState === 'speaking'}
              />
            </div>

            {corrections.length > 0 && (
              <div className="mt-3 flex justify-end lg:hidden">
                <button
                  type="button"
                  onClick={() =>
                    correctionsPanelRef.current?.scrollIntoView({ behavior: 'smooth' })
                  }
                  className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                >
                  Ver {corrections.length} {corrections.length === 1 ? 'correção' : 'correções'} abaixo ↓
                </button>
              </div>
            )}
          </div>

          {/* Live Transcript Stream */}
          <div className="min-h-[260px] max-h-[52vh] flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 lg:min-h-[340px] lg:max-h-[480px]">
            {transcript.length === 0 && !liveUserDraft ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
                  <MicOff className="h-5 w-5" />
                </div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 text-balance">
                  Comece a falar em Português ou Inglês
                </h2>
                <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  Prima <span className="font-medium text-slate-700 dark:text-slate-300">Iniciar Conversa por Voz</span> ou escreva uma frase abaixo. Experimente um exemplo rápido:
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {QUICK_TEST_PHRASES.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      onClick={() =>
                        void processUserUtterance(phrase, { speakReply: false })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-700"
                    >
                      “{phrase}”
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {transcript.map((msg) => (
                  <div key={msg.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            msg.speaker === 'user'
                              ? 'text-slate-900 dark:text-slate-100'
                              : 'text-blue-700 dark:text-blue-400'
                          }`}
                        >
                          {msg.speaker === 'user' ? 'Você' : 'Lingua Coach'}
                        </span>
                        {msg.detectedLanguage && msg.detectedLanguage !== 'unknown' && (
                          <>
                            <span className="text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              {msg.detectedLanguage === 'pt' ? 'PT' : 'EN'}
                            </span>
                          </>
                        )}
                        {msg.isCorrectAsSpoken && (
                          <>
                            <span className="text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Frase correta e natural
                            </span>
                          </>
                        )}
                        {msg.isUnclear && (
                          <>
                            <span className="text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-medium text-amber-700 dark:text-amber-400">
                              Áudio pouco claro — repita se necessário
                            </span>
                          </>
                        )}
                      </div>

                      {msg.speaker === 'coach' && (
                        <button
                          type="button"
                          onClick={() => void handlePlayCoachMessage(msg)}
                          disabled={playingCoachMsgId !== null}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:text-blue-600 disabled:opacity-40 dark:text-slate-400 dark:hover:text-blue-400"
                        >
                          {playingCoachMsgId === msg.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" />
                          )}
                          <span>Ouvir</span>
                        </button>
                      )}
                    </div>

                    <p className="break-words text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      {msg.text}
                    </p>
                  </div>
                ))}

                {liveUserDraft && (
                  <div className="py-4">
                    <div className="mb-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Você · <span className="font-normal text-blue-600 dark:text-blue-400">a transcrever...</span>
                    </div>
                    <p className="break-words text-sm italic text-slate-600 dark:text-slate-300">
                      {liveUserDraft}
                    </p>
                  </div>
                )}

                <div ref={transcriptEndRef} />
              </div>
            )}
          </div>

          {/* Text / Practice Fallback Input */}
          <form
            onSubmit={handleSendTextMessage}
            className="flex items-center gap-2 border-t border-slate-100 p-3 sm:p-4 dark:border-slate-800"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder='Escreva uma frase em PT ou EN (ex.: "I have 20 years...")'
              className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!textInput.trim() || connState === 'processing'}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-40 sm:px-4 dark:bg-blue-600 dark:hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Enviar</span>
            </button>
          </form>
        </section>

        {/* Right Zone: Pedagogical Corrections & Vocabulary Panel */}
        <aside
          ref={correctionsPanelRef}
          className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924] lg:col-span-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setActiveRightTab('corrections')}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeRightTab === 'corrections'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Correções ({corrections.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveRightTab('vocabulary')}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeRightTab === 'vocabulary'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Vocabulário ({sessionVocab.length})
              </button>
            </div>

            {activeRightTab === 'corrections' && !hideCorrectionsUntilEnd && (
              <select
                aria-label="Filtrar por categoria"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(e.target.value as CorrectionCategory | 'all')
                }
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none sm:w-auto dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">Todas as categorias</option>
                {Object.entries(CATEGORY_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="min-h-[280px] max-h-[55vh] flex-1 overflow-y-auto px-4 py-4 sm:px-5 lg:min-h-[420px] lg:max-h-[600px]">
            {activeRightTab === 'corrections' ? (
              hideCorrectionsUntilEnd ? (
                <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center">
                  <Check className="mb-3 h-8 w-8 text-blue-600 dark:text-blue-400" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Modo “Correção no final” ativo
                  </h3>
                  <p className="mt-1.5 max-w-xs text-sm text-slate-500 dark:text-slate-400">
                    Estamos a analisar a conversa sem o interromper. Observações registadas até agora:{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {corrections.length}
                    </span>
                    . Prima “Finalizar e Avaliar” para ver o relatório completo.
                  </p>
                </div>
              ) : filteredCorrections.length === 0 ? (
                <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center">
                  <CheckCircle2 className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Nenhuma correção registada ainda
                  </h3>
                  <p className="mt-1.5 max-w-xs text-sm text-slate-500 dark:text-slate-400">
                    Quando ocorrer algum erro de pronúncia, gramática, vocabulário, fluência ou naturalidade, verá aqui a explicação e como falar melhor.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredCorrections.map((corr) => (
                    <CorrectionCard
                      key={corr.id}
                      correction={corr}
                      voiceName={config.voiceName}
                      targetLanguage={config.targetLanguage}
                    />
                  ))}
                </div>
              )
            ) : sessionVocab.length === 0 ? (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center">
                <BookMarked className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Expressões e vocabulário útil
                </h3>
                <p className="mt-1.5 max-w-xs text-sm text-slate-500 dark:text-slate-400">
                  Novas expressões usadas por falantes nativos surgirão aqui automaticamente durante a conversa e ficam guardadas no seu histórico.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sessionVocab.map((item) => (
                  <div key={item.id} className="py-4 first:pt-1 last:pb-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.term}
                        </p>
                        <p className="mt-0.5 break-words text-xs text-slate-500 dark:text-slate-400">
                          {item.language === 'pt' ? 'Português' : 'English'} · {item.meaning}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void playReferenceTts({
                            text: item.naturalUsage || item.term,
                            voiceName: config.voiceName,
                            language: item.language,
                            variant: config.targetLanguage,
                          })
                        }
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Ouvir</span>
                      </button>
                    </div>
                    <p className="mt-2 break-words text-xs text-slate-600 dark:text-slate-300">
                      “{item.naturalUsage}”
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
