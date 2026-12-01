import type { ServerResponse } from 'http';
import { sendJson } from './_http.ts';
import type { ServerlessRequest } from './_http.ts';

export default function handler(_req: ServerlessRequest, res: ServerResponse) {
  const hasKey =
    Boolean(process.env.GEMINI_API_KEY) &&
    process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY';
  sendJson(res, 200, { ok: true, aiConfigured: hasKey });
}
