import type { ServerResponse } from 'http';
import { generatePronunciationExercise } from '../../server/linguisticEngine.ts';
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
      targetLanguage?: SessionConfig['targetLanguage'];
      explanationLanguage?: SessionConfig['explanationLanguage'];
      level?: SessionConfig['level'];
      recurringDifficulties?: string[];
      completedPhrases?: string[];
    }>(req);

    const exercise = await generatePronunciationExercise({
      targetLanguage: body.targetLanguage || 'en-US',
      explanationLanguage: body.explanationLanguage || 'pt',
      level: body.level || 'intermediate',
      recurringDifficulties: Array.isArray(body.recurringDifficulties)
        ? body.recurringDifficulties
        : [],
      completedPhrases: Array.isArray(body.completedPhrases)
        ? body.completedPhrases
        : [],
    });

    sendJson(res, 200, exercise);
  } catch {
    sendJson(res, 500, { error: 'Erro ao gerar exercício de pronúncia.' });
  }
}
