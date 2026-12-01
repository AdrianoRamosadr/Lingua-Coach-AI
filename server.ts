import 'dotenv/config';
import http from 'http';
import path from 'path';
import express from 'express';
import {
  analyzeSpeechTurn,
  evaluatePronunciationAttempt,
  generateCoachTextReply,
  generatePronunciationExercise,
  generateSessionReport,
} from './server/linguisticEngine.ts';
import {
  clearLearnerProfile,
  loadLearnerProfile,
  saveLearnerProfile,
} from './server/storage.ts';
import type { LearnerProfileState, SessionConfig } from './src/types.ts';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: 'local-linguistic-engine' });
  });

  app.post('/api/analyze-speech', async (req, res) => {
    try {
      const { transcript, config, recentContext, pauseCount, durationMs } = req.body as {
        transcript?: string;
        config?: SessionConfig;
        recentContext?: string;
        pauseCount?: number;
        durationMs?: number;
      };

      if (!config || typeof transcript !== 'string') {
        res.status(400).json({ error: 'Transcrição e configuração são obrigatórios.' });
        return;
      }

      const result = await analyzeSpeechTurn({
        transcript,
        config,
        recentContext,
        pauseCount,
        durationMs,
      });
      res.json(result);
    } catch {
      res.status(500).json({ error: 'Erro interno ao analisar a frase.' });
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
    } catch {
      res.status(500).json({ error: 'Erro interno ao gerar resposta do professor.' });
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
    } catch {
      res.status(500).json({ error: 'Erro ao gerar exercício de pronúncia.' });
    }
  });

  app.post('/api/pronunciation/evaluate', async (req, res) => {
    try {
      const {
        spokenTranscript,
        rmsPeak,
        targetPhrase,
        targetLanguage,
        explanationLanguage,
        level,
      } = req.body as {
        spokenTranscript?: string;
        rmsPeak?: number;
        targetPhrase?: string;
        targetLanguage?: SessionConfig['targetLanguage'];
        explanationLanguage?: SessionConfig['explanationLanguage'];
        level?: SessionConfig['level'];
      };

      if (!targetPhrase) {
        res.status(400).json({ error: 'Frase alvo é obrigatória.' });
        return;
      }

      const evaluation = await evaluatePronunciationAttempt({
        spokenTranscript: spokenTranscript || '',
        rmsPeak: typeof rmsPeak === 'number' ? rmsPeak : 0.05,
        targetPhrase,
        targetLanguage: targetLanguage || 'en-US',
        explanationLanguage: explanationLanguage || 'pt',
        level: level || 'intermediate',
      });

      res.json(evaluation);
    } catch {
      res.status(500).json({ error: 'Erro ao avaliar pronúncia.' });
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
    } catch {
      res.status(500).json({ error: 'Erro ao gerar relatório da sessão.' });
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
