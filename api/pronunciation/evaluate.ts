import type { ServerResponse } from 'http';
import { evaluatePronunciationAttempt, formatGeminiError } from '../../server/geminiService.ts';
import type { SessionConfig } from '../../src/types.ts';
import { readJsonBody, sendJson } from '../_http.ts';
import type { ServerlessRequest } from '../_http.ts';

export default async function handler(req: ServerlessRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readJsonBody<{
      audioBase64?: string;
      mimeType?: string;
      targetPhrase?: string;
      targetLanguage?: SessionConfig['targetLanguage'];
      explanationLanguage?: SessionConfig['explanationLanguage'];
      level?: SessionConfig['level'];
    }>(req);

    if (!body.audioBase64 || !body.targetPhrase) {
      sendJson(res, 400, { error: 'Áudio e frase alvo são obrigatórios.' });
      return;
    }

    const evaluation = await evaluatePronunciationAttempt({
      audioBase64: body.audioBase64,
      mimeType: body.mimeType || 'audio/wav',
      targetPhrase: body.targetPhrase,
      targetLanguage: body.targetLanguage || 'en-US',
      explanationLanguage: body.explanationLanguage || 'pt',
      level: body.level || 'intermediate',
    });

    sendJson(res, 200, evaluation);
  } catch (err) {
    const formatted = formatGeminiError(err);
    sendJson(res, formatted.status, { error: formatted.message });
  }
}
