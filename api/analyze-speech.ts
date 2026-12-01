import type { ServerResponse } from 'http';
import { analyzeSpeechTurn } from '../server/linguisticEngine.ts';
import type { SessionConfig } from '../src/types.ts';
import { readJsonBody, sendJson } from './_http.ts';
import type { ServerlessRequest } from './_http.ts';

export default async function handler(req: ServerlessRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readJsonBody<{
      transcript?: string;
      config?: SessionConfig;
      recentContext?: string;
      pauseCount?: number;
      durationMs?: number;
    }>(req);

    if (!body.config || typeof body.transcript !== 'string') {
      sendJson(res, 400, {
        error: 'Transcrição e configuração são obrigatórios.',
      });
      return;
    }

    const result = await analyzeSpeechTurn({
      transcript: body.transcript,
      config: body.config,
      recentContext: body.recentContext,
      pauseCount: body.pauseCount,
      durationMs: body.durationMs,
    });

    sendJson(res, 200, result);
  } catch {
    sendJson(res, 500, { error: 'Erro interno ao analisar a frase.' });
  }
}
