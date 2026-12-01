import type { ServerResponse } from 'http';
import { analyzeSpeechTurn, formatGeminiError } from '../server/geminiService.ts';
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
      transcript?: string;
      config?: SessionConfig;
      recentContext?: string;
    }>(req);

    if (!body.config || (!body.transcript?.trim() && !body.audioBase64)) {
      sendJson(res, 400, {
        error: 'Transcrição ou áudio e configuração são obrigatórios.',
      });
      return;
    }

    const result = await analyzeSpeechTurn({
      audioBase64: body.audioBase64,
      mimeType: body.mimeType || 'audio/wav',
      transcript: body.transcript || '',
      config: body.config,
      recentContext: body.recentContext,
    });

    sendJson(res, 200, result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    sendJson(res, formatted.status, { error: formatted.message });
  }
}
