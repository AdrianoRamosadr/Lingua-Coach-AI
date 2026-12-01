import type { ServerResponse } from 'http';
import { saveLearnerProfile } from '../../server/storage.ts';
import type { LearnerProfileState } from '../../src/types.ts';
import { readJsonBody, sendJson } from '../_http.ts';
import type { ServerlessRequest } from '../_http.ts';

export default async function handler(req: ServerlessRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const profile = await readJsonBody<LearnerProfileState>(req);
    sendJson(res, 200, saveLearnerProfile(profile));
  } catch {
    sendJson(res, 400, { error: 'Formato de histórico inválido.' });
  }
}
