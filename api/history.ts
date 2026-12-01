import type { ServerResponse } from 'http';
import { clearLearnerProfile, loadLearnerProfile } from '../server/storage.ts';
import { sendJson } from './_http.ts';
import type { ServerlessRequest } from './_http.ts';

export default function handler(req: ServerlessRequest, res: ServerResponse) {
  if (req.method === 'DELETE') {
    sendJson(res, 200, clearLearnerProfile());
    return;
  }
  if (req.method === 'GET') {
    sendJson(res, 200, loadLearnerProfile());
    return;
  }
  sendJson(res, 405, { error: 'Method not allowed' });
}
