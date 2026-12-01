import type { ServerResponse } from 'http';
import { sendJson } from './_http.ts';
import type { ServerlessRequest } from './_http.ts';

export default function handler(_req: ServerlessRequest, res: ServerResponse) {
  sendJson(res, 200, { ok: true, mode: 'local-linguistic-engine' });
}
