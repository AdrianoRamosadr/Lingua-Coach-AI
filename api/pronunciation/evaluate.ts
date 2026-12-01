import type { ServerResponse } from 'http';
import { evaluatePronunciationAttempt } from '../../server/linguisticEngine.ts';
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
      spokenTranscript?: string;
      rmsPeak?: number;
      targetPhrase?: string;
      targetLanguage?: SessionConfig['targetLanguage'];
      explanationLanguage?: SessionConfig['explanationLanguage'];
      level?: SessionConfig['level'];
    }>(req);

    if (!body.targetPhrase) {
      sendJson(res, 400, { error: 'Frase alvo é obrigatória.' });
      return;
    }

    const evaluation = await evaluatePronunciationAttempt({
      spokenTranscript: body.spokenTranscript || '',
      rmsPeak: typeof body.rmsPeak === 'number' ? body.rmsPeak : 0.05,
      targetPhrase: body.targetPhrase,
      targetLanguage: body.targetLanguage || 'en-US',
      explanationLanguage: body.explanationLanguage || 'pt',
      level: body.level || 'intermediate',
    });

    sendJson(res, 200, evaluation);
  } catch {
    sendJson(res, 500, { error: 'Erro ao avaliar pronúncia.' });
  }
}
