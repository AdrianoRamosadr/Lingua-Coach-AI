import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Check,
  CheckCircle2,
  FileBarChart2,
  Loader2,
  Mic,
  MicOff,
  Send,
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
  Pcm24kPlayer,
  encodeWavBase64FromInt16Chunks,
  float32ToInt16Pcm,
  int16ToBase64,
  playReferenceTts,
  resampleFloat32,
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

export function LiveSessionStudio({
  config,
  onConfigChange,
  profile,
  onSaveVocabulary,
  onSessionCompleted,
}: LiveSessionStudioProps) {
  const [connState, setConnState] = useState<ConnectionState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptMessage[]>([]);
  const [corrections, setCorrections] = useState<CorrectionItem[]>([]);
  const [sessionVocab, setSessionVocab] = useState<VocabularyItem[]>([]);
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [liveCoachDraft, setLiveCoachDraft] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [activeRightTab, setActiveRightTab] = useState<'corrections' | 'vocabulary'>('corrections');
  const [categoryFilter, setCategoryFilter] = useState<CorrectionCategory | 'all'>('all');
  const [textInput, setTextInput] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const [playingCoachMsgId, setPlayingCoachMsgId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playerRef = useRef<Pcm24kPlayer | null>(null);
  const htmlAudioRef = useRef<HTMLAudioElement | null>(null);
  const turnAudioChunksRef = useRef<Int16Array[]>([]);
  const userDraftRef = useRef('');
  const coachDraftRef = useRef('');
  const isFinalizingUserTurnRef = useRef(false);
  const transcriptRef = useRef<TranscriptMessage[]>([]);
  const configRef = useRef<SessionConfig>(config);
  const timerRef = useRef<number | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const transportModeRef = useRef<'ws-live' | 'http-turns'>('ws-live');
  const wsEstablishedRef = useRef(false);
  const voiceActiveRef = useRef(false);
  const hasSpeechInTurnRef = useRef(false);
  const lastVoiceAtRef = useRef(0);
  const isSubmittingTurnRef = useRef(false);
  const [transportMode, setTransportMode] = useState<'ws-live' | 'http-turns'>('ws-live');

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    transcriptRef.current = transcript;
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, liveUserDraft, liveCoachDraft]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const teardownAudioAndWs = useCallback(() => {
    voiceActiveRef.current = false;
    hasSpeechInTurnRef.current = false;
    isSubmittingTurnRef.current = false;
    stopTimer();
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

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    if (htmlAudioRef.current) {
      try {
        htmlAudioRef.current.pause();
      } catch {
        // ignore
      }
      htmlAudioRef.current = null;
    }

    if (playerRef.current) {
      playerRef.current.close();
      playerRef.current = null;
    }
  }, [stopTimer]);

  useEffect(() => {
    return () => {
      teardownAudioAndWs();
    };
  }, [teardownAudioAndWs]);

  const analyzeUtterance = useCallback(
    async (spokenText: string, userMsgId: string, wavBase64?: string) => {
      const clean = spokenText.trim();
      if (!clean && !wavBase64) return;
      setIsAnalyzing(true);
      try {
        const recentContext = transcriptRef.current
          .slice(-6)
          .map((m) => `${m.speaker === 'user' ? 'Aluno' : 'Professor'}: ${m.text}`)
          .join('\n');

        const res = await fetch('/api/analyze-speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: wavBase64,
            mimeType: wavBase64 ? 'audio/wav' : undefined,
            transcript: clean,
            config: configRef.current,
            recentContext,
          }),
        });

        if (!res.ok) return;
        const analysis = (await res.json()) as SpeechAnalysisResult;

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
      } catch {
        // Non-blocking enrichment failure
      } finally {
        setIsAnalyzing(false);
      }
    },
    [onSaveVocabulary]
  );

  const commitUserTurnIfPending = useCallback(() => {
    if (isFinalizingUserTurnRef.current) return;
    const text = userDraftRef.current.trim();
    const chunks = turnAudioChunksRef.current;
    if (!text && chunks.length === 0) return;
    if (!text) {
      turnAudioChunksRef.current = [];
      return;
    }

    isFinalizingUserTurnRef.current = true;
    userDraftRef.current = '';
    setLiveUserDraft('');

    const wavBase64 =
      chunks.length > 0 ? encodeWavBase64FromInt16Chunks(chunks, 16000) : undefined;
    turnAudioChunksRef.current = [];

    const msgId = `msg-u-${Date.now()}`;
    const userMsg: TranscriptMessage = {
      id: msgId,
      speaker: 'user',
      text,
      timestamp: Date.now(),
    };
    setTranscript((prev) => [...prev, userMsg]);
    void analyzeUtterance(text, msgId, wavBase64);
    isFinalizingUserTurnRef.current = false;
  }, [analyzeUtterance]);

  const commitCoachTurnIfPending = useCallback(() => {
    const text = coachDraftRef.current.trim();
    if (!text) return;
    coachDraftRef.current = '';
    setLiveCoachDraft('');
    const coachMsg: TranscriptMessage = {
      id: `msg-c-${Date.now()}`,
      speaker: 'coach',
      text,
      timestamp: Date.now(),
    };
    setTranscript((prev) => [...prev, coachMsg]);
  }, []);

  const submitHttpVoiceTurn = useCallback(async (force = false) => {
    if (isSubmittingTurnRef.current || (!voiceActiveRef.current && !force)) return;
    const chunks = turnAudioChunksRef.current;
    if (chunks.length < 3) {
      turnAudioChunksRef.current = [];
      hasSpeechInTurnRef.current = false;
      return;
    }

    isSubmittingTurnRef.current = true;
    hasSpeechInTurnRef.current = false;
    turnAudioChunksRef.current = [];
    setConnState('processing');
    setIsAnalyzing(true);

    try {
      const wavBase64 = encodeWavBase64FromInt16Chunks(chunks, 16000);
      const recurring = profile.recurringDifficulties.map(
        (d) => `${d.category}: ${d.pattern}`
      );
      const res = await fetch('/api/voice-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: wavBase64,
          mimeType: 'audio/wav',
          config: configRef.current,
          history: transcriptRef.current.slice(-8).map((m) => ({
            speaker: m.speaker,
            text: m.text,
          })),
          recurringDifficulties: recurring,
        }),
      });

      const data = (await res.json()) as {
        analysis?: SpeechAnalysisResult;
        coachReply?: string;
        coachAudioBase64?: string;
        error?: string;
      };

      if (!res.ok || !data.analysis) {
        throw new Error(data.error || 'Erro ao processar fala.');
      }

      const analysis = data.analysis;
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

      if (analysis.accurateTranscript?.trim()) {
        setTranscript((prev) => [
          ...prev,
          {
            id: `msg-u-${Date.now()}`,
            speaker: 'user',
            text: analysis.accurateTranscript,
            detectedLanguage: analysis.detectedLanguage,
            isUnclear: analysis.needsClarification,
            isCorrectAsSpoken:
              analysis.isAlreadyNaturalAndCorrect && newCorrections.length === 0,
            correctionIds: newCorrections.map((c) => c.id),
            timestamp: Date.now(),
          },
        ]);
      }

      if (newCorrections.length > 0) {
        setCorrections((prev) => [...newCorrections, ...prev]);
      }
      if (newVocab.length > 0) {
        setSessionVocab((prev) => [...newVocab, ...prev]);
        onSaveVocabulary(newVocab);
      }

      if (data.coachReply) {
        setTranscript((prev) => [
          ...prev,
          {
            id: `msg-c-${Date.now()}`,
            speaker: 'coach',
            text: data.coachReply!,
            timestamp: Date.now(),
          },
        ]);
      }

      if (data.coachAudioBase64) {
        setConnState('speaking');
        const audio = new Audio(`data:audio/wav;base64,${data.coachAudioBase64}`);
        htmlAudioRef.current = audio;
        audio.onended = () => {
          htmlAudioRef.current = null;
          setConnState(voiceActiveRef.current ? 'listening' : 'idle');
        };
        audio.onerror = () => {
          htmlAudioRef.current = null;
          setConnState(voiceActiveRef.current ? 'listening' : 'idle');
        };
        await audio.play().catch(() => {
          setConnState(voiceActiveRef.current ? 'listening' : 'idle');
        });
      } else {
        setConnState(voiceActiveRef.current ? 'listening' : 'idle');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Erro ao analisar fala.'
      );
      setConnState(voiceActiveRef.current ? 'listening' : 'idle');
    } finally {
      isSubmittingTurnRef.current = false;
      setIsAnalyzing(false);
    }
  }, [onSaveVocabulary, profile.recurringDifficulties]);

  const startLiveSession = async () => {
    if (voiceActiveRef.current || connState === 'connecting' || connState === 'listening' || connState === 'speaking') {
      return;
    }

    setErrorMessage(null);
    setConnState('connecting');
    wsEstablishedRef.current = false;
    transportModeRef.current = 'ws-live';
    setTransportMode('ws-live');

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
        'Não foi possível aceder ao microfone. Verifique as permissões do navegador e tente novamente, ou utilize o campo de texto abaixo para praticar.'
      );
      return;
    }

    mediaStreamRef.current = stream;
    voiceActiveRef.current = true;

    try {
      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputAudioCtxRef.current = inputCtx;
      if (inputCtx.state === 'suspended') {
        await inputCtx.resume();
      }

      const source = inputCtx.createMediaStreamSource(stream);
      const analyser = inputCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      setAnalyserNode(analyser);

      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      source.connect(processor);
      processor.connect(inputCtx.destination);

      playerRef.current = new Pcm24kPlayer((speaking) => {
        setConnState((prev) => {
          if (prev === 'idle' || prev === 'error') return prev;
          return speaking ? 'speaking' : 'listening';
        });
      });

      const activateHttpTurnFallback = () => {
        if (!voiceActiveRef.current) return;
        if (transportModeRef.current === 'http-turns') return;
        transportModeRef.current = 'http-turns';
        setTransportMode('http-turns');
        wsRef.current = null;
        setErrorMessage(null);
        setConnState('listening');
        if (timerRef.current === null) {
          timerRef.current = window.setInterval(() => {
            setElapsedSeconds((s) => s + 1);
          }, 1000);
        }
      };

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      const handshakeTimeout = window.setTimeout(() => {
        if (!wsEstablishedRef.current && voiceActiveRef.current) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          activateHttpTurnFallback();
        }
      }, 3500);

      ws.onopen = () => {
        const recurring = profile.recurringDifficulties.map(
          (d) => `${d.category}: ${d.pattern}`
        );
        ws.send(
          JSON.stringify({
            type: 'start',
            config: configRef.current,
            recurringDifficulties: recurring,
          })
        );
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          data?: string;
          text?: string;
          message?: string;
        };

        if (msg.type === 'ready') {
          window.clearTimeout(handshakeTimeout);
          wsEstablishedRef.current = true;
          setConnState('listening');
          if (timerRef.current === null) {
            timerRef.current = window.setInterval(() => {
              setElapsedSeconds((s) => s + 1);
            }, 1000);
          }
          return;
        }

        if (msg.type === 'inputTranscript' && msg.text) {
          userDraftRef.current = (userDraftRef.current + ' ' + msg.text).trim();
          setLiveUserDraft(userDraftRef.current);
          return;
        }

        if (msg.type === 'outputTranscript' && msg.text) {
          commitUserTurnIfPending();
          coachDraftRef.current = (coachDraftRef.current + ' ' + msg.text).trim();
          setLiveCoachDraft(coachDraftRef.current);
          return;
        }

        if (msg.type === 'audio' && msg.data) {
          commitUserTurnIfPending();
          playerRef.current?.enqueue(msg.data);
          return;
        }

        if (msg.type === 'interrupted') {
          playerRef.current?.interrupt();
          commitCoachTurnIfPending();
          setConnState('listening');
          return;
        }

        if (msg.type === 'turnComplete') {
          commitUserTurnIfPending();
          commitCoachTurnIfPending();
          setConnState((prev) => (prev === 'speaking' ? 'speaking' : 'listening'));
          return;
        }

        if (msg.type === 'error') {
          window.clearTimeout(handshakeTimeout);
          if (!wsEstablishedRef.current) {
            activateHttpTurnFallback();
          } else {
            setErrorMessage(msg.message || 'Erro na ligação em tempo real.');
            setConnState('error');
            teardownAudioAndWs();
          }
        }
      };

      ws.onerror = () => {
        window.clearTimeout(handshakeTimeout);
        if (!wsEstablishedRef.current && voiceActiveRef.current) {
          activateHttpTurnFallback();
        } else {
          setErrorMessage('Falha na ligação WebSocket com o servidor de áudio.');
          setConnState('error');
          teardownAudioAndWs();
        }
      };

      ws.onclose = () => {
        window.clearTimeout(handshakeTimeout);
        if (!wsEstablishedRef.current && voiceActiveRef.current) {
          activateHttpTurnFallback();
          return;
        }
        if (transportModeRef.current === 'ws-live') {
          commitUserTurnIfPending();
          commitCoachTurnIfPending();
          setConnState((prev) => (prev === 'error' ? 'error' : 'idle'));
        }
      };

      processor.onaudioprocess = (e) => {
        if (!voiceActiveRef.current) return;
        const raw = e.inputBuffer.getChannelData(0);
        const resampled = resampleFloat32(raw, inputCtx.sampleRate, 16000);
        const int16 = float32ToInt16Pcm(resampled);

        let sumSq = 0;
        for (let i = 0; i < resampled.length; i++) {
          sumSq += resampled[i] * resampled[i];
        }
        const rms = Math.sqrt(sumSq / resampled.length);

        if (transportModeRef.current === 'ws-live') {
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
          if (rms > 0.012 && turnAudioChunksRef.current.length < 95) {
            turnAudioChunksRef.current.push(int16);
          }
          const b64 = int16ToBase64(int16);
          wsRef.current.send(JSON.stringify({ type: 'audio', data: b64 }));
        } else {
          // Automatic turn-based voice mode (serverless / Vercel compatible)
          if (isSubmittingTurnRef.current || htmlAudioRef.current) return;
          const now = Date.now();
          if (rms > 0.015) {
            hasSpeechInTurnRef.current = true;
            lastVoiceAtRef.current = now;
          }
          if (hasSpeechInTurnRef.current && turnAudioChunksRef.current.length < 85) {
            turnAudioChunksRef.current.push(int16);
          }
          if (
            hasSpeechInTurnRef.current &&
            now - lastVoiceAtRef.current > 1400 &&
            turnAudioChunksRef.current.length >= 4
          ) {
            void submitHttpVoiceTurn();
          }
        }
      };
    } catch (err) {
      teardownAudioAndWs();
      setConnState('error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Erro ao iniciar captura de áudio.'
      );
    }
  };

  const pauseLiveSession = () => {
    const hasPendingTurn =
      transportModeRef.current === 'http-turns' &&
      hasSpeechInTurnRef.current &&
      turnAudioChunksRef.current.length >= 4;
    if (hasPendingTurn) {
      void submitHttpVoiceTurn(true);
    }
    commitUserTurnIfPending();
    commitCoachTurnIfPending();
    teardownAudioAndWs();
    if (!hasPendingTurn) {
      setConnState('idle');
    }
  };

  const handleSendTextMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    setTextInput('');
    setErrorMessage(null);

    const userMsgId = `msg-u-${Date.now()}`;
    const userMsg: TranscriptMessage = {
      id: userMsgId,
      speaker: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };
    setTranscript((prev) => [...prev, userMsg]);

    // Always run 5-category linguistic analysis
    void analyzeUtterance(trimmed, userMsgId);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
      return;
    }

    // Direct server text+voice coach reply when live mic stream is idle
    setConnState('processing');
    try {
      const recurring = profile.recurringDifficulties.map(
        (d) => `${d.category}: ${d.pattern}`
      );
      const res = await fetch('/api/coach/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userText: trimmed,
          config,
          history: transcriptRef.current.slice(-8).map((m) => ({
            speaker: m.speaker,
            text: m.text,
          })),
          recurringDifficulties: recurring,
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Não foi possível obter resposta do professor.');
      }

      const coachMsgId = `msg-c-${Date.now()}`;
      setTranscript((prev) => [
        ...prev,
        {
          id: coachMsgId,
          speaker: 'coach',
          text: data.reply!,
          timestamp: Date.now(),
        },
      ]);
      setConnState('idle');
    } catch (err) {
      setConnState('idle');
      setErrorMessage(
        err instanceof Error ? err.message : 'Erro ao comunicar com o professor.'
      );
    }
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
    commitUserTurnIfPending();
    commitCoachTurnIfPending();
    teardownAudioAndWs();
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
          label: 'A ligar ao professor de voz...',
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
          label: 'Ligação interrompida',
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
    <div className="space-y-6">
      {/* Workspace Configuration Strip */}
      <section
        aria-label="Configuração da sessão"
        className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#131924]"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="block">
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
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {TARGET_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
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
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {EXPLANATION_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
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
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {LEARNING_LEVEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} ({opt.cefr})
                </option>
              ))}
            </select>
          </label>

          <label className="block">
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
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {LEARNING_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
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
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {CORRECTION_TIMING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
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
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {VOICE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} — {opt.tone}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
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
          <div className="flex-1">{errorMessage}</div>
        </div>
      )}

      {/* Two-Zone Pedagogical Studio */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Zone: Live Voice Console & Transcript */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924] lg:col-span-7">
          {/* Voice Control Header */}
          <div className="border-b border-slate-100 p-6 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className={`flex items-center gap-2 text-sm font-semibold ${statusInfo.tone}`}>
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
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{activeLangMeta.shortLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>Voz {config.voiceName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatDuration(elapsedSeconds)}</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                {!isActiveLive ? (
                  <button
                    type="button"
                    onClick={startLiveSession}
                    className="inline-flex items-center gap-2.5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0"
                  >
                    <Mic className="h-4 w-4" />
                    <span>Iniciar Conversa por Voz</span>
                  </button>
                ) : (
                  <>
                    {transportMode === 'http-turns' && connState === 'listening' && (
                      <button
                        type="button"
                        onClick={() => void submitHttpVoiceTurn()}
                        className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
                      >
                        <Send className="h-4 w-4" />
                        <span>Enviar Fala</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={pauseLiveSession}
                      className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-rose-700 whitespace-nowrap shrink-0"
                    >
                      <Square className="h-4 w-4 fill-current" />
                      <span>Parar Microfone</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleFinishSession}
                  disabled={isGeneratingReport || transcript.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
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

            <div className="mt-5 rounded-lg bg-slate-50 px-4 py-2 dark:bg-slate-900/70">
              <AudioWaveform
                analyser={analyserNode}
                isListening={connState === 'listening'}
                isCoachSpeaking={connState === 'speaking'}
              />
            </div>
          </div>

          {/* Live Transcript Stream */}
          <div className="flex-1 overflow-y-auto px-6 py-5" style={{ minHeight: '340px', maxHeight: '480px' }}>
            {transcript.length === 0 && !liveUserDraft && !liveCoachDraft ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
                  <MicOff className="h-5 w-5" />
                </div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Comece a falar em Português ou Inglês
                </h2>
                <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  Prima <span className="font-medium text-slate-700 dark:text-slate-300">Iniciar Conversa por Voz</span> para dialogar em tempo real com o professor ou escreva uma frase abaixo para testar a análise imediata.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {transcript.map((msg) => (
                  <div key={msg.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="mb-1.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs">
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
                          onClick={() => handlePlayCoachMessage(msg)}
                          disabled={playingCoachMsgId !== null}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-blue-600 disabled:opacity-40 dark:text-slate-400 dark:hover:text-blue-400"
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

                    <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      {msg.text}
                    </p>
                  </div>
                ))}

                {liveUserDraft && (
                  <div className="py-4">
                    <div className="mb-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Você · <span className="font-normal text-blue-600 dark:text-blue-400">a transcrever...</span>
                    </div>
                    <p className="text-sm italic text-slate-600 dark:text-slate-300">
                      {liveUserDraft}
                    </p>
                  </div>
                )}

                {liveCoachDraft && (
                  <div className="py-4">
                    <div className="mb-1 text-xs font-semibold text-blue-700 dark:text-blue-400">
                      Lingua Coach · <span className="font-normal">a responder...</span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-200">
                      {liveCoachDraft}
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
            className="flex items-center gap-2 border-t border-slate-100 p-4 dark:border-slate-800"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder='Escreva ou teste uma frase (ex.: "I have 20 years and I live in Angola.")'
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!textInput.trim() || connState === 'processing'}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              <span>Enviar</span>
            </button>
          </form>
        </section>

        {/* Right Zone: Pedagogical Corrections & Vocabulary Panel */}
        <aside className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924] lg:col-span-5">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setActiveRightTab('corrections')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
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

          <div className="flex-1 overflow-y-auto px-5 py-4" style={{ minHeight: '420px', maxHeight: '610px' }}>
            {activeRightTab === 'corrections' ? (
              hideCorrectionsUntilEnd ? (
                <div className="flex h-full min-h-[280px] flex-col items-center justify-center text-center">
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
                <div className="flex h-full min-h-[280px] flex-col items-center justify-center text-center">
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
              <div className="flex h-full min-h-[280px] flex-col items-center justify-center text-center">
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
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.term}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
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
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Ouvir</span>
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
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
