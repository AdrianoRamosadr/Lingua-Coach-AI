import type { ServerResponse } from 'http';
import { formatGeminiError, processVoiceTurn } from '../server/geminiService.ts';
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
      audioBase64?: string;
      mimeType?: string;
      config?: SessionConfig;
      history?: { speaker: 'user' | 'coach'; text: string }[];
      recurringDifficulties?: string[];
    }>(req);

    if (!body.audioBase64 || !body.config) {
      sendJson(res, 400, { error: 'Áudio e configuração são obrigatórios.' });
      return;
    }

    const result = await processVoiceTurn({
      audioBase64: body.audioBase64,
      mimeType: body.mimeType || 'audio/wav',
      config: body.config,
      history: Array.isArray(body.history) ? body.history : [],
      recurringDifficulties: Array.isArray(body.recurringDifficulties)
        ? body.recurringDifficulties
        : [],
    });

    sendJson(res, 200, result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    sendJson(res, formatted.status, { error: formatted.message });
  }
}
