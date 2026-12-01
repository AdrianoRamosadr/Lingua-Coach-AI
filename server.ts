import 'dotenv/config';
import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { Modality } from '@google/genai';
import type { LiveServerMessage, Session } from '@google/genai';
import {
  analyzeSpeechTurn,
  buildLiveSystemInstruction,
  evaluatePronunciationAttempt,
  formatGeminiError,
  generateCoachTextReply,
  generatePronunciationExercise,
  generateSessionReport,
  getGeminiClient,
  processVoiceTurn,
  synthesizeReferenceSpeech,
} from './server/geminiService.ts';
import {
  clearLearnerProfile,
  loadLearnerProfile,
  saveLearnerProfile,
} from './server/storage.ts';
import type {
  LearnerProfileState,
  SessionConfig,
  VoiceName,
} from './src/types.ts';

const VALID_VOICES: VoiceName[] = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];

function sanitizeVoice(voice?: string): VoiceName {
  if (voice && VALID_VOICES.includes(voice as VoiceName)) {
    return voice as VoiceName;
  }
  return 'Zephyr';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    const hasKey =
      Boolean(process.env.GEMINI_API_KEY) &&
      process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY';
    res.json({ ok: true, aiConfigured: hasKey });
  });

  app.post('/api/analyze-speech', async (req, res) => {
    try {
      const { audioBase64, mimeType, transcript, config, recentContext } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        transcript?: string;
        config?: SessionConfig;
        recentContext?: string;
      };

      if (!config || (!transcript?.trim() && !audioBase64)) {
        res.status(400).json({ error: 'Transcrição ou áudio e configuração são obrigatórios.' });
        return;
      }

      const result = await analyzeSpeechTurn({
        audioBase64,
        mimeType: mimeType || 'audio/wav',
        transcript: transcript || '',
        config,
        recentContext,
      });
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/coach/reply', async (req, res) => {
    try {
      const { userText, config, history, recurringDifficulties } = req.body as {
        userText?: string;
        config?: SessionConfig;
        history?: { speaker: 'user' | 'coach'; text: string }[];
        recurringDifficulties?: string[];
      };

      if (!userText?.trim() || !config) {
        res.status(400).json({ error: 'Texto e configuração são obrigatórios.' });
        return;
      }

      const reply = await generateCoachTextReply({
        userText: userText.trim().slice(0, 2000),
        config,
        history: Array.isArray(history) ? history : [],
        recurringDifficulties: Array.isArray(recurringDifficulties)
          ? recurringDifficulties
          : [],
      });

      res.json({ reply });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/voice-turn', async (req, res) => {
    try {
      const { audioBase64, mimeType, config, history, recurringDifficulties } =
        req.body as {
          audioBase64?: string;
          mimeType?: string;
          config?: SessionConfig;
          history?: { speaker: 'user' | 'coach'; text: string }[];
          recurringDifficulties?: string[];
        };

      if (!audioBase64 || !config) {
        res.status(400).json({ error: 'Áudio e configuração são obrigatórios.' });
        return;
      }

      const result = await processVoiceTurn({
        audioBase64,
        mimeType: mimeType || 'audio/wav',
        config,
        history: Array.isArray(history) ? history : [],
        recurringDifficulties: Array.isArray(recurringDifficulties)
          ? recurringDifficulties
          : [],
      });

      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/tts', async (req, res) => {
    try {
      const { text, voiceName, language, variant, slow } = req.body as {
        text?: string;
        voiceName?: string;
        language?: 'pt' | 'en';
        variant?: SessionConfig['targetLanguage'];
        slow?: boolean;
      };

      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Texto para leitura é obrigatório.' });
        return;
      }

      const cleanText = text.trim().slice(0, 600);
      const audioBase64 = await synthesizeReferenceSpeech({
        text: cleanText,
        voiceName: sanitizeVoice(voiceName),
        language: language === 'pt' ? 'pt' : 'en',
        variant,
        slow: Boolean(slow),
      });

      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/pronunciation/next', async (req, res) => {
    try {
      const {
        targetLanguage,
        explanationLanguage,
        level,
        recurringDifficulties,
        completedPhrases,
      } = req.body as {
        targetLanguage?: SessionConfig['targetLanguage'];
        explanationLanguage?: SessionConfig['explanationLanguage'];
        level?: SessionConfig['level'];
        recurringDifficulties?: string[];
        completedPhrases?: string[];
      };

      const exercise = await generatePronunciationExercise({
        targetLanguage: targetLanguage || 'en-US',
        explanationLanguage: explanationLanguage || 'pt',
        level: level || 'intermediate',
        recurringDifficulties: Array.isArray(recurringDifficulties)
          ? recurringDifficulties
          : [],
        completedPhrases: Array.isArray(completedPhrases)
          ? completedPhrases
          : [],
      });

      res.json(exercise);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/pronunciation/evaluate', async (req, res) => {
    try {
      const {
        audioBase64,
        mimeType,
        targetPhrase,
        targetLanguage,
        explanationLanguage,
        level,
      } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        targetPhrase?: string;
        targetLanguage?: SessionConfig['targetLanguage'];
        explanationLanguage?: SessionConfig['explanationLanguage'];
        level?: SessionConfig['level'];
      };

      if (!audioBase64 || !targetPhrase) {
        res.status(400).json({ error: 'Áudio e frase alvo são obrigatórios.' });
        return;
      }

      const evaluation = await evaluatePronunciationAttempt({
        audioBase64,
        mimeType: mimeType || 'audio/wav',
        targetPhrase,
        targetLanguage: targetLanguage || 'en-US',
        explanationLanguage: explanationLanguage || 'pt',
        level: level || 'intermediate',
      });

      res.json(evaluation);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/session/report', async (req, res) => {
    try {
      const {
        transcript,
        corrections,
        durationSeconds,
        config,
        previousOverallScores,
      } = req.body as {
        transcript?: any[];
        corrections?: any[];
        durationSeconds?: number;
        config?: SessionConfig;
        previousOverallScores?: number[];
      };

      if (!config) {
        res.status(400).json({ error: 'Configuração da sessão é obrigatória.' });
        return;
      }

      const report = await generateSessionReport({
        transcript: Array.isArray(transcript) ? transcript : [],
        corrections: Array.isArray(corrections) ? corrections : [],
        durationSeconds: Math.max(0, Number(durationSeconds) || 0),
        config,
        previousOverallScores: Array.isArray(previousOverallScores)
          ? previousOverallScores
          : [],
      });

      res.json(report);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.get('/api/history', (_req, res) => {
    res.json(loadLearnerProfile());
  });

  app.post('/api/history/sync', (req, res) => {
    try {
      const profile = req.body as LearnerProfileState;
      const saved = saveLearnerProfile(profile);
      res.json(saved);
    } catch {
      res.status(400).json({ error: 'Formato de histórico inválido.' });
    }
  });

  app.delete('/api/history', (_req, res) => {
    res.json(clearLearnerProfile());
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs) => {
    let liveSession: Session | null = null;
    let sessionPromise: Promise<Session> | null = null;
    let isClosing = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanupSession = () => {
      if (isClosing) return;
      isClosing = true;
      sessionPromise = null;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: 'start' | 'audio' | 'text' | 'stop';
          config?: SessionConfig;
          recurringDifficulties?: string[];
          data?: string;
          text?: string;
        };

        if (msg.type === 'start' && msg.config) {
          if (liveSession) {
            try {
              liveSession.close();
            } catch {
              // ignore
            }
            liveSession = null;
          }

          const ai = getGeminiClient();
          const systemInstruction = buildLiveSystemInstruction(
            msg.config,
            Array.isArray(msg.recurringDifficulties) ? msg.recurringDifficulties : []
          );

          sessionPromise = ai.live.connect({
            model: 'gemini-3.8-live',
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: sanitizeVoice(msg.config.voiceName),
                  },
                },
              },
              systemInstruction,
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;
                if (content?.inputTranscription?.text) {
                  safeSend({
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }
                if (content?.outputTranscription?.text) {
                  safeSend({
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  });
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend({
                      type: 'audio',
                      data: part.inlineData.data,
                    });
                  }
                }
                if (content?.interrupted) {
                  safeSend({ type: 'interrupted' });
                }
                if (content?.turnComplete) {
                  safeSend({ type: 'turnComplete' });
                }
              },
              onerror: (err: unknown) => {
                const formatted = formatGeminiError(err);
                safeSend({ type: 'error', message: formatted.message });
              },
              onclose: () => {
                if (!isClosing) {
                  safeSend({ type: 'closed' });
                }
              },
            },
          });

          liveSession = await sessionPromise;
          safeSend({ type: 'ready' });
          return;
        }

        if (msg.type === 'audio' && msg.data && sessionPromise) {
          const activeSession = liveSession ?? (await sessionPromise);
          activeSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
          return;
        }

        if (msg.type === 'text' && msg.text && sessionPromise) {
          const activeSession = liveSession ?? (await sessionPromise);
          activeSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
          return;
        }

        if (msg.type === 'stop') {
          cleanupSession();
          safeSend({ type: 'closed' });
        }
      } catch (err) {
        const formatted = formatGeminiError(err);
        safeSend({ type: 'error', message: formatted.message });
      }
    });

    clientWs.on('close', () => {
      cleanupSession();
    });

    clientWs.on('error', () => {
      cleanupSession();
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true' ? { server } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Lingua Coach AI server running at http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
