import type { ServerResponse } from 'http';
import { generateCoachTextReply } from '../../server/linguisticEngine.ts';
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
      userText?: string;
      config?: SessionConfig;
      history?: { speaker: 'user' | 'coach'; text: string }[];
      recurringDifficulties?: string[];
    }>(req);

    if (!body.userText?.trim() || !body.config) {
      sendJson(res, 400, { error: 'Texto e configuração são obrigatórios.' });
      return;
    }

    const reply = await generateCoachTextReply({
      userText: body.userText.trim().slice(0, 2000),
      config: body.config,
      history: Array.isArray(body.history) ? body.history : [],
      recurringDifficulties: Array.isArray(body.recurringDifficulties)
        ? body.recurringDifficulties
        : [],
    });

    sendJson(res, 200, { reply });
  } catch {
    sendJson(res, 500, { error: 'Erro ao gerar resposta do professor.' });
  }
}
