import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  CorrectionCategory,
  CorrectionItem,
  ExplanationLanguage,
  LearningLevel,
  LearningMode,
  PronunciationEvaluation,
  PronunciationExercise,
  SessionConfig,
  SessionReport,
  SpeechAnalysisResult,
  TargetLanguage,
  TranscriptMessage,
  VoiceName,
} from '../src/types.ts';

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 2,
  baseDelayMs = 450
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

async function generateWithFallback(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
) {
  try {
    return await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      ...params,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes('503') ||
      msg.includes('UNAVAILABLE') ||
      msg.includes('429') ||
      msg.includes('RESOURCE_EXHAUSTED')
    ) {
      return await withRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            ...params,
          }),
        2,
        300
      );
    }
    throw err;
  }
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  let raw = '';
  if (err instanceof Error) {
    raw = err.message;
  } else if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    raw =
      (typeof obj.message === 'string' && obj.message) ||
      (typeof obj.reason === 'string' && obj.reason) ||
      (obj.error && typeof (obj.error as Record<string, unknown>).message === 'string'
        ? String((obj.error as Record<string, unknown>).message)
        : JSON.stringify(obj));
  } else {
    raw = String(err);
  }
  if (raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Chave da API Gemini inválida. Verifique Settings > Secrets.',
    };
  }
  if (raw.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: `Permissão recusada pela API Gemini: ${raw}`,
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message: 'O modelo está com procura elevada neste momento. Tente novamente dentro de instantes.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('"code":429')) {
    return {
      status: 429,
      message: 'Limite de utilização atingido temporariamente. Aguarde alguns segundos e tente novamente.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('"code":404')) {
    return {
      status: 404,
      message: 'Modelo Gemini solicitado não disponível no momento.',
    };
  }
  return {
    status: 500,
    message: raw || 'Erro inesperado ao comunicar com a inteligência artificial.',
  };
}

function describeLanguageScope(targetLanguage: TargetLanguage): string {
  switch (targetLanguage) {
    case 'en-US':
      return 'American English (en-US). Respect American spelling, vocabulary, and pronunciation norms.';
    case 'en-GB':
      return 'British English (en-GB). Respect British spelling, vocabulary, and pronunciation norms.';
    case 'pt-PT':
      return 'European Portuguese (pt-PT). Respect European Portuguese grammar (e.g. "estou a falar"), vocabulary, and pronunciation.';
    case 'pt-BR':
      return 'Brazilian Portuguese (pt-BR). Respect Brazilian Portuguese grammar (e.g. "estou falando"), vocabulary, and pronunciation.';
    case 'auto':
      return 'Automatic detection strictly between Portuguese (pt-PT or pt-BR) and English (en-US or en-GB). Respond and coach in the language being practiced.';
  }
}

function describeLearningMode(mode: LearningMode): string {
  switch (mode) {
    case 'free_conversation':
      return 'Free Conversation: Engage naturally about everyday life, interests, and ideas while attentively monitoring and coaching the learner.';
    case 'private_tutor':
      return 'Private Tutor: Act as an attentive, structured one-on-one tutor. Ask follow-up questions, explain mistakes clearly, and offer short practice prompts.';
    case 'pronunciation_training':
      return 'Pronunciation Training: Focus closely on articulation, vowel quality, consonant clusters, word stress, and rhythm. Offer short phrases to repeat.';
    case 'daily_vocabulary':
      return 'Daily Vocabulary: Naturally introduce useful, everyday native expressions and collocations, inviting the learner to reuse them.';
    case 'interview_simulation':
      return 'Job Interview Simulation: Roleplay a realistic professional interviewer. Ask one clear interview question at a time and coach clarity and tone.';
    case 'travel_english':
      return 'Travel & Everyday Situations: Roleplay airports, hotels, restaurants, and directions realistically at the learner’s level.';
    case 'professional_communication':
      return 'Professional Communication: Roleplay workplace meetings, client calls, and concise business communication.';
    case 'presentation_prep':
      return 'Presentation Preparation: Help structure openings, transitions, emphasis, and confident delivery for talks or pitches.';
    case 'fluency_challenges':
      return 'Fluency Challenges: Keep momentum high with engaging prompts that help reduce long pauses, filler words, and unnecessary repetition.';
    case 'level_test':
      return 'Adaptive Level Assessment: Progressively adjust question complexity from simple to nuanced to gauge comfort in grammar, vocabulary, and fluency.';
  }
}

function describeCorrectionTiming(timing: SessionConfig['correctionTiming']): string {
  switch (timing) {
    case 'immediate':
      return 'IMMEDIATE CORRECTION: Gently alert and correct important errors right away before continuing the dialogue.';
    case 'after_sentence':
      return 'AFTER EACH SENTENCE: Wait until the learner finishes their thought/sentence, briefly praise what worked, clearly explain any real errors with the corrected version and a natural alternative, then continue the conversation.';
    case 'natural':
      return 'NATURAL MODE: Prioritize smooth conversation. Only pause to correct errors that impact clarity, meaning, or important recurring habits.';
    case 'end_of_session':
      return 'END OF SESSION MODE: Do NOT interrupt the flow with explicit error lectures during the conversation. Converse naturally and save detailed error breakdowns for the final report.';
  }
}

export function buildLiveSystemInstruction(
  config: SessionConfig,
  recurringDifficulties: string[]
): string {
  const explainLang =
    config.explanationLanguage === 'pt'
      ? 'Portuguese (Português)'
      : 'English';

  const levelGuide =
    config.level === 'beginner'
      ? 'Beginner (A1–A2): Speak clearly at a comfortable pace, use simple vocabulary, and give encouraging, easy-to-follow explanations.'
      : config.level === 'intermediate'
        ? 'Intermediate (B1–B2): Use natural everyday phrasing, challenge the learner moderately, and explain nuances clearly.'
        : 'Advanced (C1–C2): Speak at natural native speed, focus on subtle naturalness, idioms, register, and precision.';

  const recurringNote =
    recurringDifficulties.length > 0
      ? `Learner's recurring difficulties from past sessions (pay gentle special attention to these when relevant): ${recurringDifficulties.slice(0, 6).join('; ')}.`
      : 'No prior recurring difficulties recorded yet.';

  return `You are Lingua Coach AI, an expert, warm, attentive private language teacher.

LANGUAGE SCOPE (CRITICAL):
- Currently, this application supports ONLY two languages: Portuguese (PT-PT / PT-BR) and English (en-US / en-GB).
- Target practice scope: ${describeLanguageScope(config.targetLanguage)}
- Language for explanations and coaching feedback: ${explainLang}.
- If the learner speaks a language other than Portuguese or English, politely inform them in ${explainLang} that currently only Portuguese and English are active.

LEARNER LEVEL & MODE:
- ${levelGuide}
- ${describeLearningMode(config.learningMode)}
- ${describeCorrectionTiming(config.correctionTiming)}
- ${recurringNote}

NON-NEGOTIABLE PEDAGOGICAL QUALITY RULES:
1. NEVER invent errors or "correct" a sentence that is already grammatically correct and natural just because another phrasing exists.
2. Distinguish real grammatical/lexical/pronunciation errors from legitimate regional accents or variants (US vs UK, PT-PT vs PT-BR).
3. NEVER penalize the learner for speaking slowly or taking a breath.
4. Ignore minor background microphone noise; never invent words the learner did not say.
5. If part of the audio is unclear or cut off, politely ask the learner to repeat that part instead of guessing.
6. When correcting an error, always explain WHY it is wrong in simple, encouraging terms, give the corrected version, and offer a natural everyday alternative if helpful.
7. Keep spoken responses concise (2–4 sentences typically) so the learner gets maximum speaking time, and always end with an engaging question or prompt when appropriate.`;
}

export async function analyzeSpeechTurn(params: {
  audioBase64?: string;
  mimeType?: string;
  transcript: string;
  config: SessionConfig;
  recentContext?: string;
}): Promise<SpeechAnalysisResult> {
  const ai = getGeminiClient();
  const explainLang = params.config.explanationLanguage === 'pt' ? 'Portuguese' : 'English';

  const systemInstruction = `You are a meticulous bilingual linguist and private tutor analyzing a learner's spoken utterance.
Supported languages ONLY: Portuguese (pt-PT, pt-BR) and English (en-US, en-GB).
Target practice setting: ${describeLanguageScope(params.config.targetLanguage)}.
Explanation language: ${explainLang} (ALL explanations, tips, and positiveFeedback MUST be written in ${explainLang}).
Learner level: ${params.config.level}.

STRICT ACCURACY RULES:
1. Analyze ONLY what the learner actually said in the audio/transcript. Never invent words or errors.
2. If the utterance is already correct and natural, set isAlreadyNaturalAndCorrect = true and corrections = []. Do NOT nitpick or rewrite valid sentences.
3. Respect regional variants (US vs UK English, European vs Brazilian Portuguese) and do not treat regional accent differences as errors unless intelligibility or word identity breaks.
4. Do not penalize slow pacing or minor mic noise.
5. If the audio/transcript is silent, contains only background noise/static, or has no recognizable human speech, you MUST set needsClarification = true, accurateTranscript = "", and corrections = [], with a polite clarificationPrompt in ${explainLang}. NEVER invent or hallucinate words.
6. Categorize genuine issues accurately into: pronunciation, grammar, vocabulary, fluency, naturalness.
7. For pronunciation issues (when audio is provided), highlight the exact word and sound/letter combination (e.g. "th /θ/", "vowel /ɪ/ vs /iː/", "nasal -ão") in phoneticTip.
8. Keep explanations didactic, warm, concise, and adapted to ${params.config.level} level.`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.audioBase64 && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.audioBase64,
      },
    });
  }

  parts.push({
    text: `Live transcript captured: "${params.transcript}"
Recent conversation context: ${params.recentContext || 'Start of conversation'}

Evaluate the learner's utterance carefully and return the structured JSON analysis.`,
  });

  const response = await generateWithFallback(ai, {
    contents: { parts },
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedLanguage: {
            type: Type.STRING,
            description: "Must be 'pt', 'en', or 'unknown'.",
          },
          accurateTranscript: {
            type: Type.STRING,
            description: 'Faithful transcription of what the user actually said.',
          },
          needsClarification: {
            type: Type.BOOLEAN,
          },
          clarificationPrompt: {
            type: Type.STRING,
          },
          isAlreadyNaturalAndCorrect: {
            type: Type.BOOLEAN,
          },
          positiveFeedback: {
            type: Type.STRING,
          },
          corrections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: {
                  type: Type.STRING,
                  description: "One of: 'pronunciation', 'grammar', 'vocabulary', 'fluency', 'naturalness'.",
                },
                spokenText: { type: Type.STRING },
                correctedText: { type: Type.STRING },
                naturalAlternative: { type: Type.STRING },
                explanation: { type: Type.STRING },
                phoneticTip: { type: Type.STRING },
                example: { type: Type.STRING },
                severity: {
                  type: Type.STRING,
                  description: "One of: 'minor', 'moderate', 'important'.",
                },
                detectedLanguage: {
                  type: Type.STRING,
                  description:
                    "The language of the spoken/corrected phrase itself (NOT the explanation language). Must be 'pt' or 'en'.",
                },
              },
              required: [
                'category',
                'spokenText',
                'correctedText',
                'naturalAlternative',
                'explanation',
                'example',
                'severity',
                'detectedLanguage',
              ],
            },
          },
          suggestedVocabulary: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                term: { type: Type.STRING },
                meaning: { type: Type.STRING },
                naturalUsage: { type: Type.STRING },
                language: {
                  type: Type.STRING,
                  description: "Must be 'pt' or 'en'.",
                },
              },
              required: ['term', 'meaning', 'naturalUsage', 'language'],
            },
          },
        },
        required: [
          'detectedLanguage',
          'accurateTranscript',
          'needsClarification',
          'isAlreadyNaturalAndCorrect',
          'corrections',
          'suggestedVocabulary',
        ],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as SpeechAnalysisResult;
  return {
    detectedLanguage:
      parsed.detectedLanguage === 'pt' || parsed.detectedLanguage === 'en'
        ? parsed.detectedLanguage
        : 'unknown',
    accurateTranscript: parsed.accurateTranscript || params.transcript,
    needsClarification: Boolean(parsed.needsClarification),
    clarificationPrompt: parsed.clarificationPrompt,
    isAlreadyNaturalAndCorrect: Boolean(parsed.isAlreadyNaturalAndCorrect),
    positiveFeedback: parsed.positiveFeedback,
    corrections: Array.isArray(parsed.corrections) ? parsed.corrections : [],
    suggestedVocabulary: Array.isArray(parsed.suggestedVocabulary)
      ? parsed.suggestedVocabulary
      : [],
  };
}

export async function generateCoachTextReply(params: {
  userText: string;
  config: SessionConfig;
  history: { speaker: 'user' | 'coach'; text: string }[];
  recurringDifficulties: string[];
}): Promise<string> {
  const ai = getGeminiClient();
  const systemInstruction = buildLiveSystemInstruction(
    params.config,
    params.recurringDifficulties
  );

  const historyLines = params.history
    .slice(-8)
    .map((m) => `${m.speaker === 'user' ? 'Learner' : 'Tutor'}: ${m.text}`)
    .join('\n');

  const response = await generateWithFallback(ai, {
    contents: `${historyLines ? `Recent conversation:\n${historyLines}\n\n` : ''}Learner just said: "${params.userText}"\n\nRespond as the private language tutor following all pedagogical and correction timing rules.`,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return (response.text ?? '').trim();
}

export async function synthesizeReferenceSpeech(params: {
  text: string;
  voiceName: VoiceName;
  language: 'pt' | 'en';
  variant?: TargetLanguage;
  slow?: boolean;
}): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }

  const ttsClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const accentLabel =
    params.variant === 'en-GB'
      ? 'British English'
      : params.variant === 'pt-PT'
        ? 'European Portuguese'
        : params.variant === 'pt-BR'
          ? 'Brazilian Portuguese'
          : params.language === 'pt'
            ? 'Portuguese'
            : 'American English';

  const paceNote = params.slow
    ? 'slow, carefully articulated, clear pedagogical pronunciation'
    : 'clear, natural, pleasant native pronunciation';

  let response;
  try {
    response = await withRetry(() =>
      ttsClient.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: params.text,
                speechMetadata: {
                  style: `${accentLabel} language teacher with ${paceNote}`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: params.voiceName || 'Zephyr' },
            },
          },
        },
      })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('speechMetadata')) {
      response = await withRetry(() =>
        ttsClient.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Read aloud as a ${accentLabel} language teacher (${paceNote}): ${params.text}`,
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: params.voiceName || 'Zephyr' },
              },
            },
          },
        })
      );
    } else {
      throw err;
    }
  }

  const base64Audio =
    response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Não foi possível gerar o áudio de referência.');
  }
  return base64Audio;
}

export async function generatePronunciationExercise(params: {
  targetLanguage: TargetLanguage;
  explanationLanguage: ExplanationLanguage;
  level: LearningLevel;
  recurringDifficulties: string[];
  completedPhrases: string[];
}): Promise<PronunciationExercise> {
  const ai = getGeminiClient();
  const explainLang = params.explanationLanguage === 'pt' ? 'Portuguese' : 'English';

  const targetLangForDrill =
    params.targetLanguage === 'auto' ? 'en-US' : params.targetLanguage;

  const response = await generateWithFallback(ai, {
    contents: `Create 1 targeted pronunciation exercise for a ${params.level} learner practicing ${describeLanguageScope(targetLangForDrill)}.
Write translationOrContext and adaptiveReason in ${explainLang}.
Recurring difficulties to prioritize if relevant: ${params.recurringDifficulties.slice(0, 5).join(', ') || 'none yet'}.
Avoid repeating these recently practiced phrases: ${params.completedPhrases.slice(0, 12).join(' | ') || 'none'}.
Provide a realistic, useful everyday phrase or word pair (4–12 words max for phrases, or challenging word), clear phoneticGuide (readable syllable stress + IPA/simple guide), 2–3 focusSounds, and variantLabel.`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          phrase: { type: Type.STRING },
          phoneticGuide: { type: Type.STRING },
          focusSounds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          translationOrContext: { type: Type.STRING },
          language: { type: Type.STRING, description: "'pt' or 'en'" },
          variantLabel: { type: Type.STRING },
          difficulty: { type: Type.STRING },
          adaptiveReason: { type: Type.STRING },
        },
        required: [
          'phrase',
          'phoneticGuide',
          'focusSounds',
          'translationOrContext',
          'language',
          'variantLabel',
          'difficulty',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Omit<
    PronunciationExercise,
    'id'
  >;

  return {
    id: `drill-${Date.now()}`,
    phrase: parsed.phrase,
    phoneticGuide: parsed.phoneticGuide,
    focusSounds: Array.isArray(parsed.focusSounds) ? parsed.focusSounds : [],
    translationOrContext: parsed.translationOrContext,
    language: parsed.language === 'pt' ? 'pt' : 'en',
    variantLabel: parsed.variantLabel || targetLangForDrill,
    difficulty: params.level,
    adaptiveReason: parsed.adaptiveReason,
  };
}

export async function evaluatePronunciationAttempt(params: {
  audioBase64: string;
  mimeType: string;
  targetPhrase: string;
  targetLanguage: TargetLanguage;
  explanationLanguage: ExplanationLanguage;
  level: LearningLevel;
}): Promise<PronunciationEvaluation> {
  const ai = getGeminiClient();
  const explainLang = params.explanationLanguage === 'pt' ? 'Portuguese' : 'English';

  const response = await generateWithFallback(ai, {
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.audioBase64,
          },
        },
        {
          text: `The learner attempted to pronounce this target phrase in ${describeLanguageScope(params.targetLanguage)}:
TARGET PHRASE: "${params.targetPhrase}"
Learner level: ${params.level}.
Write ALL feedback (comparisonSummary, whatHappened, howToFix) in ${explainLang}.

Listen closely to the audio:
1. Transcribe accurately what you actually heard (do not assume they said the target phrase if words differed or were omitted).
2. Respect legitimate regional accents; evaluate intelligibility, vowel/consonant accuracy, word stress, and letter-combination sounds.
3. If audio is silent/noise/unclear, set heardClearly = false and score = 0.
4. Otherwise give an encouraging, honest educational score (0–100), list sounds pronounced accurately, and detail specific sounds needing improvement with practical mouth/tongue/airflow tips.`,
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          spokenTranscript: { type: Type.STRING },
          heardClearly: { type: Type.BOOLEAN },
          score: { type: Type.INTEGER },
          accurateSounds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          soundsToImprove: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sound: { type: Type.STRING },
                whatHappened: { type: Type.STRING },
                howToFix: { type: Type.STRING },
              },
              required: ['sound', 'whatHappened', 'howToFix'],
            },
          },
          comparisonSummary: { type: Type.STRING },
          shouldRepeat: { type: Type.BOOLEAN },
        },
        required: [
          'spokenTranscript',
          'heardClearly',
          'score',
          'accurateSounds',
          'soundsToImprove',
          'comparisonSummary',
          'shouldRepeat',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as PronunciationEvaluation;
  return {
    spokenTranscript: parsed.spokenTranscript || '',
    heardClearly: Boolean(parsed.heardClearly),
    score: Math.max(0, Math.min(100, Math.round(parsed.score || 0))),
    accurateSounds: Array.isArray(parsed.accurateSounds) ? parsed.accurateSounds : [],
    soundsToImprove: Array.isArray(parsed.soundsToImprove)
      ? parsed.soundsToImprove
      : [],
    comparisonSummary: parsed.comparisonSummary || '',
    shouldRepeat: Boolean(parsed.shouldRepeat),
  };
}

export async function generateSessionReport(params: {
  transcript: TranscriptMessage[];
  corrections: CorrectionItem[];
  durationSeconds: number;
  config: SessionConfig;
  previousOverallScores: number[];
}): Promise<SessionReport> {
  const ai = getGeminiClient();
  const explainLang = params.config.explanationLanguage === 'pt' ? 'Portuguese' : 'English';

  const userMessages = params.transcript.filter((m) => m.speaker === 'user');
  const wordsSpoken = userMessages.reduce(
    (sum, m) => sum + m.text.trim().split(/\s+/).filter(Boolean).length,
    0
  );

  const transcriptText = params.transcript
    .map((m) => `${m.speaker === 'user' ? 'Learner' : 'Tutor'}: ${m.text}`)
    .join('\n');

  const correctionsText = params.corrections
    .map(
      (c) =>
        `[${c.category}] "${c.spokenText}" -> "${c.correctedText}" (${c.explanation})`
    )
    .join('\n');

  const response = await generateWithFallback(ai, {
    contents: `Generate an educational end-of-session performance report in ${explainLang}.
Target language setting: ${params.config.targetLanguage}, Mode: ${params.config.learningMode}, Level: ${params.config.level}.
Duration: ${params.durationSeconds}s. Words spoken by learner: ${wordsSpoken}.
Previous session overall scores (oldest to newest): ${params.previousOverallScores.join(', ') || 'First session'}.

Transcript:
${transcriptText || '(Short or empty session)'}

Logged corrections during session:
${correctionsText || '(None)'}

Evaluate fairly and educationally (scores 0–100 are educational estimates, never official certifications). Do not invent errors that are not in the transcript/corrections. Provide frequentErrors, wordsToPractice, evolutionSummary comparing with previous sessions, and 3–4 concrete personalized recommendations.`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          scores: {
            type: Type.OBJECT,
            properties: {
              overall: { type: Type.INTEGER },
              pronunciation: { type: Type.INTEGER },
              grammar: { type: Type.INTEGER },
              vocabulary: { type: Type.INTEGER },
              fluency: { type: Type.INTEGER },
              naturalness: { type: Type.INTEGER },
            },
            required: [
              'overall',
              'pronunciation',
              'grammar',
              'vocabulary',
              'fluency',
              'naturalness',
            ],
          },
          frequentErrors: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING },
                pattern: { type: Type.STRING },
                count: { type: Type.INTEGER },
                tip: { type: Type.STRING },
              },
              required: ['category', 'pattern', 'count', 'tip'],
            },
          },
          wordsToPractice: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                word: { type: Type.STRING },
                phoneticFocus: { type: Type.STRING },
                reason: { type: Type.STRING },
                language: { type: Type.STRING },
              },
              required: ['word', 'phoneticFocus', 'reason', 'language'],
            },
          },
          evolutionSummary: { type: Type.STRING },
          recommendations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'scores',
          'frequentErrors',
          'wordsToPractice',
          'evolutionSummary',
          'recommendations',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    scores: SessionReport['scores'];
    frequentErrors: {
      category: CorrectionCategory;
      pattern: string;
      count: number;
      tip: string;
    }[];
    wordsToPractice: SessionReport['wordsToPractice'];
    evolutionSummary: string;
    recommendations: string[];
  };

  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n || 0)));

  return {
    id: `session-${Date.now()}`,
    createdAt: new Date().toISOString(),
    durationSeconds: params.durationSeconds,
    targetLanguage: params.config.targetLanguage,
    explanationLanguage: params.config.explanationLanguage,
    learningMode: params.config.learningMode,
    level: params.config.level,
    scores: {
      overall: clamp(parsed.scores?.overall ?? 75),
      pronunciation: clamp(parsed.scores?.pronunciation ?? 75),
      grammar: clamp(parsed.scores?.grammar ?? 75),
      vocabulary: clamp(parsed.scores?.vocabulary ?? 75),
      fluency: clamp(parsed.scores?.fluency ?? 75),
      naturalness: clamp(parsed.scores?.naturalness ?? 75),
    },
    wordsSpoken,
    errorCount: params.corrections.length,
    frequentErrors: Array.isArray(parsed.frequentErrors) ? parsed.frequentErrors : [],
    wordsToPractice: Array.isArray(parsed.wordsToPractice) ? parsed.wordsToPractice : [],
    evolutionSummary: parsed.evolutionSummary || '',
    recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
    transcript: params.transcript,
    corrections: params.corrections,
  };
}

export async function processVoiceTurn(params: {
  audioBase64: string;
  mimeType: string;
  config: SessionConfig;
  history: { speaker: 'user' | 'coach'; text: string }[];
  recurringDifficulties: string[];
}): Promise<{
  analysis: SpeechAnalysisResult;
  coachReply: string;
  coachAudioBase64?: string;
}> {
  const ai = getGeminiClient();
  const explainLang = params.config.explanationLanguage === 'pt' ? 'Portuguese' : 'English';
  const tutorInstruction = buildLiveSystemInstruction(
    params.config,
    params.recurringDifficulties
  );

  const historyLines = params.history
    .slice(-6)
    .map((m) => `${m.speaker === 'user' ? 'Learner' : 'Tutor'}: ${m.text}`)
    .join('\n');

  const systemInstruction = `${tutorInstruction}

ADDITIONAL STRUCTURED ANALYSIS REQUIREMENTS:
1. Analyze ONLY what the learner actually said in the audio. Never invent words or errors.
2. If the utterance is already correct and natural, set isAlreadyNaturalAndCorrect = true and corrections = [].
3. If the audio is silent, unintelligible, contains only noise/static, or has no recognizable human speech, you MUST set needsClarification = true, accurateTranscript = "", corrections = [], and set coachReply to a polite clarification request in ${explainLang}. NEVER invent or hallucinate words.
4. Otherwise, populate corrections (only genuine issues across: pronunciation, grammar, vocabulary, fluency, naturalness) with explanations in ${explainLang}, and write coachReply following the tutor persona and correction timing rules above (2–4 concise, natural sentences).
5. In corrections[].detectedLanguage, specify the language of the spoken/corrected phrase itself ('pt' or 'en'), NOT the explanation language.`;

  const response = await generateWithFallback(ai, {
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.audioBase64,
          },
        },
        {
          text: `${historyLines ? `Recent conversation:\n${historyLines}\n\n` : ''}Listen carefully to the learner's audio utterance, transcribe it accurately, analyze any errors, and provide both the structured analysis and your spoken tutor reply in JSON.`,
        },
      ],
    },
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedLanguage: {
            type: Type.STRING,
            description: "Must be 'pt', 'en', or 'unknown'.",
          },
          accurateTranscript: {
            type: Type.STRING,
            description: 'Faithful transcription of what the learner actually said.',
          },
          needsClarification: { type: Type.BOOLEAN },
          clarificationPrompt: { type: Type.STRING },
          isAlreadyNaturalAndCorrect: { type: Type.BOOLEAN },
          positiveFeedback: { type: Type.STRING },
          corrections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: {
                  type: Type.STRING,
                  description:
                    "One of: 'pronunciation', 'grammar', 'vocabulary', 'fluency', 'naturalness'.",
                },
                spokenText: { type: Type.STRING },
                correctedText: { type: Type.STRING },
                naturalAlternative: { type: Type.STRING },
                explanation: { type: Type.STRING },
                phoneticTip: { type: Type.STRING },
                example: { type: Type.STRING },
                severity: {
                  type: Type.STRING,
                  description: "One of: 'minor', 'moderate', 'important'.",
                },
                detectedLanguage: {
                  type: Type.STRING,
                  description:
                    "The language of the spoken/corrected phrase itself (NOT the explanation language). Must be 'pt' or 'en'.",
                },
              },
              required: [
                'category',
                'spokenText',
                'correctedText',
                'naturalAlternative',
                'explanation',
                'example',
                'severity',
                'detectedLanguage',
              ],
            },
          },
          suggestedVocabulary: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                term: { type: Type.STRING },
                meaning: { type: Type.STRING },
                naturalUsage: { type: Type.STRING },
                language: {
                  type: Type.STRING,
                  description: "Must be 'pt' or 'en'.",
                },
              },
              required: ['term', 'meaning', 'naturalUsage', 'language'],
            },
          },
          coachReply: {
            type: Type.STRING,
            description:
              'Concise, warm, encouraging spoken reply from the private tutor (2-4 sentences).',
          },
        },
        required: [
          'detectedLanguage',
          'accurateTranscript',
          'needsClarification',
          'isAlreadyNaturalAndCorrect',
          'corrections',
          'suggestedVocabulary',
          'coachReply',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as SpeechAnalysisResult & {
    coachReply?: string;
  };

  const analysis: SpeechAnalysisResult = {
    detectedLanguage:
      parsed.detectedLanguage === 'pt' || parsed.detectedLanguage === 'en'
        ? parsed.detectedLanguage
        : 'unknown',
    accurateTranscript: parsed.accurateTranscript || '',
    needsClarification: Boolean(parsed.needsClarification),
    clarificationPrompt: parsed.clarificationPrompt,
    isAlreadyNaturalAndCorrect: Boolean(parsed.isAlreadyNaturalAndCorrect),
    positiveFeedback: parsed.positiveFeedback,
    corrections: Array.isArray(parsed.corrections) ? parsed.corrections : [],
    suggestedVocabulary: Array.isArray(parsed.suggestedVocabulary)
      ? parsed.suggestedVocabulary
      : [],
  };

  let coachReply = (parsed.coachReply || '').trim();
  if (!coachReply && (analysis.needsClarification || !analysis.accurateTranscript.trim())) {
    coachReply =
      analysis.clarificationPrompt ||
      (params.config.explanationLanguage === 'pt'
        ? 'Desculpe, não consegui ouvir essa parte com clareza. Pode repetir, por favor?'
        : "Sorry, I couldn't hear that clearly. Could you please repeat that?");
  }

  let coachAudioBase64: string | undefined;
  if (coachReply) {
    try {
      const replyLang: 'pt' | 'en' =
        params.config.explanationLanguage === 'pt' ||
        params.config.targetLanguage.startsWith('pt')
          ? 'pt'
          : 'en';
      coachAudioBase64 = await synthesizeReferenceSpeech({
        text: coachReply.slice(0, 600),
        voiceName: params.config.voiceName,
        language: replyLang,
        variant: params.config.targetLanguage,
      });
    } catch {
      // Non-fatal: UI still shows coachReply text
    }
  }

  return { analysis, coachReply, coachAudioBase64 };
}

