import type { ServerResponse } from 'http';
import { formatGeminiError, generateSessionReport } from '../../server/geminiService.ts';
import type { CorrectionItem, SessionConfig, TranscriptMessage } from '../../src/types.ts';
import { readJsonBody, sendJson } from '../_http.ts';
import type { ServerlessRequest } from '../_http.ts';

export default async function handler(req: ServerlessRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readJsonBody<{
      transcript?: TranscriptMessage[];
      corrections?: CorrectionItem[];
      durationSeconds?: number;
      config?: SessionConfig;
      previousOverallScores?: number[];
    }>(req);

    if (!body.config) {
      sendJson(res, 400, { error: 'Configuração da sessão é obrigatória.' });
      return;
    }

    const report = await generateSessionReport({
      transcript: Array.isArray(body.transcript) ? body.transcript : [],
      corrections: Array.isArray(body.corrections) ? body.corrections : [],
      durationSeconds: Math.max(0, Number(body.durationSeconds) || 0),
      config: body.config,
      previousOverallScores: Array.isArray(body.previousOverallScores)
        ? body.previousOverallScores
        : [],
    });

    sendJson(res, 200, report);
  } catch (err) {
    const formatted = formatGeminiError(err);
    sendJson(res, formatted.status, { error: formatted.message });
  }
}
