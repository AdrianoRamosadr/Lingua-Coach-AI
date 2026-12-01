import type { ServerResponse } from 'http';
import { formatGeminiError, synthesizeReferenceSpeech } from '../server/geminiService.ts';
import type { SessionConfig, VoiceName } from '../src/types.ts';
import { readJsonBody, sendJson } from './_http.ts';
import type { ServerlessRequest } from './_http.ts';

const VALID_VOICES: VoiceName[] = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];

function sanitizeVoice(voice?: string): VoiceName {
  if (voice && VALID_VOICES.includes(voice as VoiceName)) {
    return voice as VoiceName;
  }
  return 'Zephyr';
}

export default async function handler(req: ServerlessRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readJsonBody<{
      text?: string;
      voiceName?: string;
      language?: 'pt' | 'en';
      variant?: SessionConfig['targetLanguage'];
      slow?: boolean;
    }>(req);

    if (!body.text || typeof body.text !== 'string' || !body.text.trim()) {
      sendJson(res, 400, { error: 'Texto para leitura é obrigatório.' });
      return;
    }

    const audioBase64 = await synthesizeReferenceSpeech({
      text: body.text.trim().slice(0, 600),
      voiceName: sanitizeVoice(body.voiceName),
      language: body.language === 'pt' ? 'pt' : 'en',
      variant: body.variant,
      slow: Boolean(body.slow),
    });

    sendJson(res, 200, { audioBase64, mimeType: 'audio/wav' });
  } catch (err) {
    const formatted = formatGeminiError(err);
    sendJson(res, formatted.status, { error: formatted.message });
  }
}
