import type {
  CorrectionCategory,
  CorrectionItem,
  ExplanationLanguage,
  FrequentErrorPattern,
  LearningLevel,
  LearningMode,
  PracticeWordTarget,
  PronunciationEvaluation,
  PronunciationExercise,
  SessionConfig,
  SessionReport,
  SpeechAnalysisResult,
  TargetLanguage,
  TranscriptMessage,
} from '../src/types.ts';

type RawCorrection = Omit<CorrectionItem, 'id' | 'timestamp'>;
type RawVocabulary = SpeechAnalysisResult['suggestedVocabulary'][number];

interface RuleDefinition {
  id: string;
  language: 'en' | 'pt';
  category: CorrectionCategory;
  severity: 'minor' | 'moderate' | 'important';
  pattern: RegExp;
  variantOnly?: TargetLanguage;
  build: (match: RegExpMatchArray, fullText: string, explainLang: ExplanationLanguage, config: SessionConfig) => {
    spokenText: string;
    correctedText: string;
    naturalAlternative: string;
    explanationPt: string;
    explanationEn: string;
    phoneticTip?: string;
    example: string;
    vocab?: RawVocabulary;
  } | null;
}

const PT_DIACRITICS_REGEX = /[ãõçáéíóúâêôà]/i;
const PT_WORDS = new Set([
  'eu', 'tu', 'você', 'ele', 'ela', 'nós', 'eles', 'elas', 'não', 'sim', 'para', 'pra',
  'com', 'por', 'que', 'uma', 'uns', 'umas', 'muito', 'muita', 'tenho', 'tem', 'estou',
  'está', 'sou', 'são', 'fica', 'aqui', 'onde', 'aonde', 'quando', 'como', 'hoje',
  'amanhã', 'ontem', 'obrigado', 'obrigada', 'olá', 'oi', 'bom', 'boa', 'dia', 'tarde',
  'noite', 'também', 'porque', 'mas', 'então', 'agora', 'sempre', 'nunca', 'tudo',
  'bem', 'mais', 'menos', 'melhor', 'pior', 'anos', 'moro', 'vivo', 'trabalho',
  'estudo', 'falo', 'gosto', 'quero', 'posso', 'preciso', 'gente', 'havia', 'faz',
  'mim', 'meu', 'minha', 'seu', 'sua', 'nosso', 'nossa', 'casa', 'café', 'idioma',
]);

const EN_WORDS = new Set([
  'i', 'you', 'he', 'she', 'it', 'we', 'they', 'the', 'a', 'an', 'and', 'or', 'but',
  'is', 'are', 'am', 'was', 'were', 'be', 'been', 'have', 'has', 'had', 'do', 'does',
  'did', 'with', 'for', 'from', 'that', 'this', 'these', 'those', 'what', 'where',
  'when', 'how', 'why', 'who', 'not', "don't", "doesn't", "didn't", "i'm", "you're",
  'live', 'years', 'old', 'want', 'need', 'like', 'work', 'study', 'speak', 'good',
  'morning', 'evening', 'night', 'hello', 'hi', 'thanks', 'thank', 'please', 'my',
  'your', 'his', 'her', 'our', 'their', 'today', 'tomorrow', 'yesterday', 'very',
  'really', 'always', 'never', 'actually', 'coffee', 'house', 'home', 'school',
]);

export function detectLanguage(text: string, targetLanguage: TargetLanguage): 'pt' | 'en' | 'unknown' {
  const clean = text.trim();
  if (!clean) return 'unknown';

  const tokens = clean
    .toLowerCase()
    .replace(/[.,!?;:"'()[\]{}]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) return 'unknown';

  let ptScore = PT_DIACRITICS_REGEX.test(clean) ? 2 : 0;
  let enScore = 0;

  for (const tok of tokens) {
    if (PT_WORDS.has(tok)) ptScore += 1.5;
    if (EN_WORDS.has(tok)) enScore += 1.5;
  }

  if (ptScore > enScore) return 'pt';
  if (enScore > ptScore) return 'en';

  if (targetLanguage === 'pt-PT' || targetLanguage === 'pt-BR') return 'pt';
  if (targetLanguage === 'en-US' || targetLanguage === 'en-GB') return 'en';
  return 'en';
}

function replaceFirstCaseAware(source: string, target: string, replacement: string): string {
  const idx = source.toLowerCase().indexOf(target.toLowerCase());
  if (idx === -1) return replacement;
  const prefix = source.slice(0, idx);
  const suffix = source.slice(idx + target.length);
  const startsUpper = target[0] && target[0] === target[0].toUpperCase() && target[0] !== target[0].toLowerCase();
  const adjustedReplacement =
    startsUpper && replacement[0]
      ? replacement[0].toUpperCase() + replacement.slice(1)
      : replacement;
  return `${prefix}${adjustedReplacement}${suffix}`;
}

const RULES: RuleDefinition[] = [
  // ENGLISH GRAMMAR RULES
  {
    id: 'en_age_have',
    language: 'en',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(i|you|we|they|he|she)\s+(have|has)\s+(\d{1,3})\s+years?(?:\s+old)?\b/i,
    build: (m, fullText) => {
      const subj = m[1].toLowerCase();
      const age = m[3];
      const verb = subj === 'i' ? 'am' : subj === 'he' || subj === 'she' ? 'is' : 'are';
      const capSubj = subj === 'i' ? 'I' : m[1];
      const correctedFrag = `${capSubj} ${verb} ${age} years old`;
      const naturalFrag =
        subj === 'i' ? `I'm ${age}` : subj === 'he' ? `He's ${age}` : subj === 'she' ? `She's ${age}` : `${capSubj}'re ${age}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], correctedFrag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], naturalFrag),
        explanationPt:
          'Em inglês, não usamos o verbo "have" para falar da idade. Utilizamos sempre o verbo "to be" (am / is / are) seguido do número e "years old" (ou apenas o número na fala informal).',
        explanationEn:
          'In English, age is expressed with the verb "to be" (am / is / are), never "have". Say "I am 20 years old" or simply "I\'m 20".',
        example: `I am ${age} years old, and my sister is 18.`,
        vocab: {
          term: 'to be ... years old',
          meaning: 'ter ... anos de idade',
          naturalUsage: `I'm ${age} years old.`,
          language: 'en',
        },
      };
    },
  },
  {
    id: 'en_third_person_dont',
    language: 'en',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(he|she|it)\s+don['’]?t\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} doesn't`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'Na terceira pessoa do singular (he, she, it) no presente simples, o auxiliar negativo é "doesn\'t", e não "don\'t".',
        explanationEn:
          'With third-person singular subjects (he, she, it) in the present simple, use "doesn\'t" instead of "don\'t".',
        example: 'She doesn\'t work on Saturdays.',
      };
    },
  },
  {
    id: 'en_non_third_doesnt',
    language: 'en',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(i|you|we|they)\s+doesn['’]?t\b/i,
    build: (m, fullText) => {
      const subj = m[1].toLowerCase() === 'i' ? 'I' : m[1];
      const frag = `${subj} don't`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'Com "I, you, we, they" no presente simples, utilizamos "don\'t" em vez de "doesn\'t".',
        explanationEn:
          'With "I, you, we, they" in the present simple, use "don\'t" rather than "doesn\'t".',
        example: "They don't live near the station.",
      };
    },
  },
  {
    id: 'en_third_person_have',
    language: 'en',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(he|she|it)\s+have\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} has`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'Com "he, she, it", a forma correta do verbo "have" no presente é "has".',
        explanationEn:
          'With "he, she, it", the present simple form of "have" is "has".',
        example: 'He has a meeting at three o\'clock.',
      };
    },
  },
  {
    id: 'en_was_were',
    language: 'en',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(you|we|they)\s+was\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} were`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'No passado do verbo "to be", os pronomes "you, we, they" concordam sempre com "were" (e não "was").',
        explanationEn:
          'In the past simple of "to be", "you, we, they" take "were", not "was".',
        example: 'We were very happy with the result.',
      };
    },
  },
  {
    id: 'en_am_agree',
    language: 'en',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\b(i\s+am|i['’]m|you\s+are|we\s+are|they\s+are|he\s+is|she\s+is)\s+agree\b/i,
    build: (m, fullText) => {
      const subj = m[1].split(/\s+|['’]/)[0];
      const capSubj = subj.toLowerCase() === 'i' ? 'I' : subj;
      const verb = subj.toLowerCase() === 'he' || subj.toLowerCase() === 'she' ? 'agrees' : 'agree';
      const frag = `${capSubj} ${verb}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `${frag} completely`),
        explanationPt:
          '"Agree" já é um verbo em inglês, por isso não precisa do verbo "to be" antes dele. Diga diretamente "I agree".',
        explanationEn:
          '"Agree" is already a verb in English, so do not put "am/is/are" before it. Say "I agree".',
        example: 'I totally agree with your point.',
      };
    },
  },
  {
    id: 'en_interesting_in',
    language: 'en',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\b(am|is|are|['’]m|['’]s|['’]re)\s+interesting\s+in\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} interested in`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'Para dizer que uma pessoa tem interesse em algo, usa-se o adjetivo "-ed": "interested in". "Interesting" descreve aquilo que desperta interesse.',
        explanationEn:
          'Use "-ed" ("interested in") to describe how a person feels. "-ing" ("interesting") describes the thing causing interest.',
        example: 'I am interested in learning English.',
      };
    },
  },
  {
    id: 'en_double_comparative',
    language: 'en',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\bmore\s+(better|worse|bigger|smaller|faster|easier|harder|cheaper|older|younger)\b/i,
    build: (m, fullText) => {
      const word = m[1].toLowerCase();
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], word),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `much ${word}`),
        explanationPt:
          `A palavra "${word}" já é um comparativo em inglês, portanto não se junta com "more". Se quiser intensificar, use "much ${word}".`,
        explanationEn:
          `"${word}" is already a comparative form, so do not add "more". Use "much ${word}" to emphasize it.`,
        example: `This route is much ${word} than the other one.`,
      };
    },
  },
  {
    id: 'en_uncountable_plurals',
    language: 'en',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\b(informations|advices|furnitures|peoples|childs|womans|mans)\b/i,
    build: (m, fullText) => {
      const map: Record<string, string> = {
        informations: 'information',
        advices: 'advice',
        furnitures: 'furniture',
        peoples: 'people',
        childs: 'children',
        womans: 'women',
        mans: 'men',
      };
      const fixed = map[m[1].toLowerCase()] || m[1];
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], fixed),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], fixed),
        explanationPt:
          `"${m[1]}" não tem essa forma de plural em inglês. A forma correta é "${fixed}".`,
        explanationEn:
          `"${m[1]}" is not standard in English. Use "${fixed}".`,
        example:
          fixed === 'information' || fixed === 'advice'
            ? `Thank you for the helpful ${fixed}.`
            : `There were many ${fixed} at the event.`,
      };
    },
  },
  {
    id: 'en_didnt_past',
    language: 'en',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(didn['’]?t|did\s+not)\s+(went|saw|knew|came|did|ate|took|made|said|got|bought|had)\b/i,
    build: (m, fullText) => {
      const baseMap: Record<string, string> = {
        went: 'go',
        saw: 'see',
        knew: 'know',
        came: 'come',
        did: 'do',
        ate: 'eat',
        took: 'take',
        made: 'make',
        said: 'say',
        got: 'get',
        bought: 'buy',
        had: 'have',
      };
      const base = baseMap[m[2].toLowerCase()] || m[2];
      const frag = `${m[1]} ${base}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `didn't ${base}`),
        explanationPt:
          `Quando usamos o auxiliar do passado "didn't", o verbo principal volta para a forma base ("${base}", e não "${m[2]}").`,
        explanationEn:
          `After the past auxiliary "didn't", the main verb stays in its base form ("${base}", not "${m[2]}").`,
        example: `I didn't ${base} yesterday.`,
      };
    },
  },
  {
    id: 'en_depend_of',
    language: 'en',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\b(depend|depends|depended|depending)\s+of\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} on`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'Em inglês, o verbo "depend" usa a preposição "on" ("depend on"), e não "of".',
        explanationEn:
          'In English, "depend" pairs with the preposition "on" ("depend on"), not "of".',
        example: 'It depends on the weather.',
      };
    },
  },
  {
    id: 'en_listen_music',
    language: 'en',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\b(listen|listens|listened|listening)\s+(music|the\s+radio|songs|podcasts?|him|her|me|them|us)\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} to ${m[2]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'O verbo "listen" exige a preposição "to" antes do que está a ouvir: "listen to music".',
        explanationEn:
          'The verb "listen" requires the preposition "to" before its object: "listen to music".',
        example: 'I love listening to music while I work.',
      };
    },
  },
  {
    id: 'en_explain_me',
    language: 'en',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\b(explain|explained|explaining)\s+(me|him|her|us|them)\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} to ${m[2]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `${m[1]} that to ${m[2]}`),
        explanationPt:
          'Com o verbo "explain", colocamos "to" antes da pessoa ("explain to me" ou "explain it to me").',
        explanationEn:
          'Use "to" before the listener with "explain": say "explain it to me", not "explain me".',
        example: 'Could you explain this rule to me?',
      };
    },
  },
  {
    id: 'en_go_to_home',
    language: 'en',
    category: 'grammar',
    severity: 'minor',
    pattern: /\b(go|going|went|goes|come|came|get|got)\s+to\s+home\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} home`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'Com "home" após verbos de deslocação como "go" ou "get", não se usa a preposição "to". Diga simplesmente "go home".',
        explanationEn:
          'Do not use "to" before "home" with movement verbs. Say "go home" or "get home".',
        example: 'I usually go home at 6 p.m.',
      };
    },
  },
  {
    id: 'en_modal_to',
    language: 'en',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(can|could|must|should|would|will|might)\s+to\s+([a-z]+)\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} ${m[2]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          `Verbos modais como "${m[1]}" são seguidos diretamente pelo verbo sem "to".`,
        explanationEn:
          `Modal verbs like "${m[1]}" are followed directly by the base verb without "to".`,
        example: `You ${m[1].toLowerCase()} ${m[2]} with us.`,
      };
    },
  },
  {
    id: 'en_since_duration',
    language: 'en',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\bsince\s+(\d+|a|one|two|three|four|five|six|many|several)\s+(years?|months?|weeks?|days?|hours?)\b/i,
    build: (m, fullText) => {
      const frag = `for ${m[1]} ${m[2]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'Para indicar uma duração de tempo ("dois anos", "três meses"), usamos "for". "Since" usa-se com um ponto específico de início (ex.: "since 2022").',
        explanationEn:
          'Use "for" with durations of time (e.g., "for two years"). Use "since" with a specific starting point (e.g., "since 2022").',
        example: 'I have lived here for three years.',
      };
    },
  },
  {
    id: 'en_very_like',
    language: 'en',
    category: 'naturalness',
    severity: 'minor',
    pattern: /\b(i|we|you|they)\s+very\s+(like|love|enjoy|want|need)\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} really ${m[2]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `${m[1]} ${m[2]} it a lot`),
        explanationPt:
          'Em inglês, não colocamos "very" diretamente antes de verbos como "like". Use "really like" ou "... a lot" no fim da frase.',
        explanationEn:
          'Do not put "very" directly before verbs like "like". Say "I really like" or "I like ... a lot".',
        example: 'I really like practicing languages.',
      };
    },
  },
  {
    id: 'en_a_an_vowel',
    language: 'en',
    category: 'grammar',
    severity: 'minor',
    pattern: /\ba\s+(apple|orange|egg|umbrella|idea|hour|honest|example|english|american)\b/i,
    build: (m, fullText) => {
      const frag = `an ${m[1]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          `Antes de palavras que começam com som de vogal (como "${m[1]}"), o artigo indefinido correto é "an".`,
        explanationEn:
          `Before words starting with a vowel sound (like "${m[1]}"), use "an" instead of "a".`,
        example: `Let me give you an ${m[1].toLowerCase()}.`,
      };
    },
  },
  {
    id: 'en_make_collocations',
    language: 'en',
    category: 'vocabulary',
    severity: 'moderate',
    pattern: /\b(make|made|making)\s+(a\s+)?(question|photo|picture)\b/i,
    build: (m, fullText) => {
      const noun = m[3].toLowerCase();
      const verbBase = noun === 'question' ? 'ask' : 'take';
      const rawVerb = m[1].toLowerCase();
      const conjugated =
        rawVerb === 'made'
          ? noun === 'question'
            ? 'asked'
            : 'took'
          : rawVerb === 'making'
            ? noun === 'question'
              ? 'asking'
              : 'taking'
            : verbBase;
      const frag = `${conjugated} ${m[2] || 'a '}${noun}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          noun === 'question'
            ? 'Em inglês, não dizemos "make a question", e sim "ask a question".'
            : `Para fotografias em inglês, usamos o verbo "take" ("take a ${noun}"), e não "make".`,
        explanationEn:
          noun === 'question'
            ? 'In English, the natural collocation is "ask a question", not "make a question".'
            : `In English, the natural collocation is "take a ${noun}", not "make a ${noun}".`,
        example: noun === 'question' ? 'May I ask a question?' : 'Can I take a photo here?',
        vocab: {
          term: noun === 'question' ? 'ask a question' : 'take a photo',
          meaning: noun === 'question' ? 'fazer uma pergunta' : 'tirar uma fotografia',
          naturalUsage: noun === 'question' ? 'Can I ask you a quick question?' : "Let's take a photo together.",
          language: 'en',
        },
      };
    },
  },
  {
    id: 'en_do_mistake_decision',
    language: 'en',
    category: 'vocabulary',
    severity: 'moderate',
    pattern: /\b(do|did|doing)\s+(a\s+)?(mistake|decision|effort|progress)\b/i,
    build: (m, fullText) => {
      const rawVerb = m[1].toLowerCase();
      const makeForm = rawVerb === 'did' ? 'made' : rawVerb === 'doing' ? 'making' : 'make';
      const frag = `${makeForm} ${m[2] || ''}${m[3]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          `Com "${m[3]}", o verbo natural em inglês é "make" (e não "do").`,
        explanationEn:
          `With "${m[3]}", the standard English collocation uses "make" rather than "do".`,
        example: `Everyone can make a ${m[3].toLowerCase()} sometimes.`,
      };
    },
  },
  {
    id: 'en_miss_bus',
    language: 'en',
    category: 'vocabulary',
    severity: 'moderate',
    pattern: /\b(lose|lost|losing)\s+(the|my)\s+(bus|train|flight|plane|class)\b/i,
    build: (m, fullText) => {
      const raw = m[1].toLowerCase();
      const verb = raw === 'lost' ? 'missed' : raw === 'losing' ? 'missing' : 'miss';
      const frag = `${verb} ${m[2]} ${m[3]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          `Quando chegamos atrasados para um transporte ou aula, usamos "miss" ("miss the ${m[3]}"), e não "lose".`,
        explanationEn:
          `When you arrive too late for transport or a class, use "miss" ("miss the ${m[3]}"), not "lose".`,
        example: `I almost missed the ${m[3]} this morning!`,
      };
    },
  },
  {
    id: 'en_assist_class',
    language: 'en',
    category: 'vocabulary',
    severity: 'moderate',
    pattern: /\b(assist|assisting|assisted)\s+(a|the|my|to\s+the)?\s*(class|classes|meeting|lecture|event|conference)\b/i,
    build: (m, fullText) => {
      const raw = m[1].toLowerCase();
      const verb = raw === 'assisted' ? 'attended' : raw === 'assisting' ? 'attending' : 'attend';
      const article = m[2] ? m[2].replace(/^to\s+/i, '') + ' ' : '';
      const frag = `${verb} ${article}${m[3]}`.replace(/\s+/g, ' ');
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          `"Assist" é um falso amigo: significa "ajudar". Para dizer "assistir/participar de" uma aula ou reunião, use "attend".`,
        explanationEn:
          `"Assist" means "to help". To say you are present at a class or meeting, use "attend".`,
        example: `I ${verb} the ${m[3]} every Tuesday.`,
        vocab: {
          term: 'attend',
          meaning: 'participar / assistir a (aula, reunião)',
          naturalUsage: 'I need to attend a meeting at 10 a.m.',
          language: 'en',
        },
      };
    },
  },
  {
    id: 'en_want_coffee_natural',
    language: 'en',
    category: 'naturalness',
    severity: 'minor',
    pattern: /^(i\s+want|give\s+me)\s+(a|one|some)\s+(coffee|tea|water|menu|bill|table)\b/i,
    build: (m, fullText) => {
      const item = `${m[2]} ${m[3]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], `I would like ${item}, please`),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `Could I get ${item}, please?`),
        explanationPt:
          'A frase entende-se bem, mas "I want" ou "Give me" soa direto demais em lojas e restaurantes. Usar "I\'d like..." ou "Could I get..., please?" soa muito mais natural e cortês.',
        explanationEn:
          'Your sentence is clear, but "I want" or "Give me" can sound abrupt. Native speakers prefer "I\'d like..." or "Could I get..., please?".',
        example: `Excuse me, could I get ${item}, please?`,
      };
    },
  },
  {
    id: 'en_good_night_greeting',
    language: 'en',
    category: 'naturalness',
    severity: 'minor',
    pattern: /\bgood\s+night[,\s]+(how\s+are\s+you|everyone|friends|teacher|coach)\b/i,
    build: (m, fullText) => {
      const frag = `Good evening, ${m[1]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `Hey ${m[1]}, good evening!`),
        explanationPt:
          'Em inglês, "Good night" usa-se apenas para se despedir ou antes de dormir. Ao cumprimentar alguém à noite, diga "Good evening".',
        explanationEn:
          'In English, "Good night" is only used when saying goodbye or going to bed. Use "Good evening" as a greeting.',
        example: 'Good evening! Nice to see you tonight.',
      };
    },
  },

  // PORTUGUESE GRAMMAR & NATURALNESS RULES
  {
    id: 'pt_para_mim_infinitivo',
    language: 'pt',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(para|pra)\s+mim\s+(fazer|ir|ver|ler|dizer|falar|trabalhar|estudar|comer|beber|sair|entender|pagar|comprar)\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} eu ${m[2]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `para eu ${m[2]}`),
        explanationPt:
          `Quando há um verbo no infinitivo depois ("${m[2]}"), quem pratica a ação é sujeito, por isso usamos o pronome "eu" ("para eu ${m[2]}") e não "mim".`,
        explanationEn:
          `Before an infinitive verb acting as its own subject ("${m[2]}"), use "eu" ("para eu ${m[2]}"), not "mim".`,
        example: `Trouxe este livro para eu ${m[2]} com calma.`,
      };
    },
  },
  {
    id: 'pt_a_gente_plural',
    language: 'pt',
    category: 'grammar',
    severity: 'important',
    pattern: /\ba\s+gente\s+(fomos|vamos|somos|estamos|temos|podemos|queremos|fazemos)\b/i,
    build: (m, fullText) => {
      const singularMap: Record<string, string> = {
        fomos: 'foi',
        vamos: 'vai',
        somos: 'é',
        estamos: 'está',
        temos: 'tem',
        podemos: 'pode',
        queremos: 'quer',
        fazemos: 'faz',
      };
      const fixedVerb = singularMap[m[1].toLowerCase()] || 'vai';
      const frag = `a gente ${fixedVerb}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `nós ${m[1].toLowerCase()}`),
        explanationPt:
          `A expressão "a gente" equivale a "nós" no sentido, mas o verbo concorda sempre na 3.ª pessoa do singular ("a gente ${fixedVerb}"). Se preferir o plural, use "nós ${m[1].toLowerCase()}".`,
        explanationEn:
          `Even though "a gente" means "we", it takes the third-person singular verb ("a gente ${fixedVerb}"). Alternatively, use "nós ${m[1].toLowerCase()}".`,
        example: `A gente ${fixedVerb} ao cinema mais tarde.`,
      };
    },
  },
  {
    id: 'pt_nos_singular',
    language: 'pt',
    category: 'grammar',
    severity: 'important',
    pattern: /\bnós\s+(vai|foi|é|está|tem|pode|quer|faz)\b/i,
    build: (m, fullText) => {
      const pluralMap: Record<string, string> = {
        vai: 'vamos',
        foi: 'fomos',
        é: 'somos',
        está: 'estamos',
        tem: 'temos',
        pode: 'podemos',
        quer: 'queremos',
        faz: 'fazemos',
      };
      const fixedVerb = pluralMap[m[1].toLowerCase()] || 'vamos';
      const frag = `nós ${fixedVerb}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `a gente ${m[1].toLowerCase()}`),
        explanationPt:
          `Com o pronome "nós", o verbo conjuga-se na 1.ª pessoa do plural: "nós ${fixedVerb}".`,
        explanationEn:
          `With "nós", conjugate the verb in the first-person plural: "nós ${fixedVerb}".`,
        example: `Nós ${fixedVerb} estudar todos os dias.`,
      };
    },
  },
  {
    id: 'pt_haver_impessoal',
    language: 'pt',
    category: 'grammar',
    severity: 'important',
    pattern: /\b(haviam|houveram|fazem)\s+(muitas?|vários|várias|dois|duas|três|quatro|cinco|\d+|alguns|algumas)\b/i,
    build: (m, fullText) => {
      const raw = m[1].toLowerCase();
      const fixed = raw === 'haviam' ? 'havia' : raw === 'houveram' ? 'houve' : 'faz';
      const frag = `${fixed} ${m[2]}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          `Quando indicam existência ("havia") ou tempo decorrido ("faz"), estes verbos são impessoais e ficam sempre no singular: "${fixed}".`,
        explanationEn:
          `When expressing existence ("havia") or elapsed time ("faz"), these verbs are impersonal and stay singular: "${fixed}".`,
        example: `${fixed[0].toUpperCase() + fixed.slice(1)} muitas pessoas na sala.`,
      };
    },
  },
  {
    id: 'pt_mais_grande_bom',
    language: 'pt',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\bmais\s+(grande|pequeno|bom|mau)\b/i,
    build: (m, fullText) => {
      const map: Record<string, string> = {
        grande: 'maior',
        pequeno: 'menor',
        bom: 'melhor',
        mau: 'pior',
      };
      const fixed = map[m[1].toLowerCase()] || m[1];
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], fixed),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], `muito ${fixed}`),
        explanationPt:
          `Em português, o comparativo de "${m[1]}" é "${fixed}", e não "mais ${m[1]}".`,
        explanationEn:
          `In Portuguese, the comparative of "${m[1]}" is "${fixed}", not "mais ${m[1]}".`,
        example: `Esta opção é ${fixed} do que a anterior.`,
      };
    },
  },
  {
    id: 'pt_seje_menas',
    language: 'pt',
    category: 'grammar',
    severity: 'moderate',
    pattern: /\b(seje|esteje|menas|concerteza)\b/i,
    build: (m, fullText) => {
      const map: Record<string, string> = {
        seje: 'seja',
        esteje: 'esteja',
        menas: 'menos',
        concerteza: 'com certeza',
      };
      const fixed = map[m[1].toLowerCase()] || m[1];
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], fixed),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], fixed),
        explanationPt:
          `A forma padrão correta em português é "${fixed}" (a palavra "${m[1]}" não existe na norma culta).`,
        explanationEn:
          `The standard Portuguese form is "${fixed}" rather than "${m[1]}".`,
        example: `Espero que tudo ${fixed === 'seja' || fixed === 'esteja' ? fixed : 'corra'} bem.`,
      };
    },
  },
  {
    id: 'pt_mal_mau',
    language: 'pt',
    category: 'vocabulary',
    severity: 'moderate',
    pattern: /\b(falar|escrever|dormir|passar|sentir-se)\s+mau\b/i,
    build: (m, fullText) => {
      const frag = `${m[1]} mal`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          'Depois de verbos ("falar", "dormir"), usamos o advérbio "mal" (oposto de "bem"). "Mau" é adjetivo (oposto de "bom").',
        explanationEn:
          'After verbs, use the adverb "mal" (opposite of "bem"). "Mau" is an adjective (opposite of "bom").',
        example: 'Ontem dormi muito mal.',
      };
    },
  },
  {
    id: 'pt_gerundio_ptpt',
    language: 'pt',
    category: 'naturalness',
    severity: 'minor',
    variantOnly: 'pt-PT',
    pattern: /\b(estou|está|estão|estamos)\s+(falando|fazendo|estudando|trabalhando|tentando|aprendendo|pensando)\b/i,
    build: (m, fullText) => {
      const infMap: Record<string, string> = {
        falando: 'falar',
        fazendo: 'fazer',
        estudando: 'estudar',
        trabalhando: 'trabalhar',
        tentando: 'tentar',
        aprendendo: 'aprender',
        pensando: 'pensar',
      };
      const inf = infMap[m[2].toLowerCase()] || m[2];
      const frag = `${m[1]} a ${inf}`;
      return {
        spokenText: m[0],
        correctedText: replaceFirstCaseAware(fullText, m[0], frag),
        naturalAlternative: replaceFirstCaseAware(fullText, m[0], frag),
        explanationPt:
          `A frase está gramaticalmente correta no Brasil, mas como selecionou Português Europeu (PT-PT), o mais natural no dia a dia em Portugal é "estar a + infinitivo": "${frag}".`,
        explanationEn:
          `This is standard in Brazilian Portuguese, whereas in European Portuguese (PT-PT) speakers naturally use "estar a + infinitive": "${frag}".`,
        example: `Neste momento ${frag} português todos os dias.`,
      };
    },
  },
];

const TOPIC_VOCAB_HINTS: {
  match: RegExp;
  language: 'en' | 'pt';
  item: RawVocabulary;
}[] = [
  {
    match: /\b(angola|luanda|brazil|brasil|portugal|lisbon|lisboa|city|country|live)\b/i,
    language: 'en',
    item: {
      term: 'be based in',
      meaning: 'morar / estar estabelecido em',
      naturalUsage: "I'm currently based in Angola.",
      language: 'en',
    },
  },
  {
    match: /\b(work|job|office|meeting|company|project|interview)\b/i,
    language: 'en',
    item: {
      term: 'handle / manage',
      meaning: 'lidar com / gerir',
      naturalUsage: 'I manage client projects at work.',
      language: 'en',
    },
  },
  {
    match: /\b(travel|airport|hotel|flight|trip|restaurant)\b/i,
    language: 'en',
    item: {
      term: 'check in / head to',
      meaning: 'fazer o registo / seguir para',
      naturalUsage: "We're heading to the airport in an hour.",
      language: 'en',
    },
  },
  {
    match: /\b(trabalho|reunião|empresa|projeto|entrevista)\b/i,
    language: 'pt',
    item: {
      term: 'estar encarregue / responsável por',
      meaning: 'ter a responsabilidade de gerir algo',
      naturalUsage: 'Estou responsável por coordenar a equipa esta semana.',
      language: 'pt',
    },
  },
  {
    match: /\b(viagem|aeroporto|hotel|restaurante|férias)\b/i,
    language: 'pt',
    item: {
      term: 'fazer uma reserva',
      meaning: 'marcar quarto, mesa ou bilhete com antecedência',
      naturalUsage: 'Gostaria de fazer uma reserva para duas pessoas.',
      language: 'pt',
    },
  },
];

const TRICKY_PRONUNCIATION_WORDS: {
  word: RegExp;
  display: string;
  language: 'en' | 'pt';
  phoneticTip: string;
  tipPt: string;
  tipEn: string;
  example: string;
}[] = [
  {
    word: /\bthrough\b/i,
    display: 'through',
    language: 'en',
    phoneticTip: '/θruː/ ("th" suave + vogal longa "u")',
    tipPt: 'Em "through", o "gh" é mudo e o "th" pronuncia-se colocando a ponta da língua levemente entre os dentes.',
    tipEn: 'In "through", "gh" is silent and "th" is voiceless /θ/ with the tongue tip gently between the teeth.',
    example: 'We walked through the park.',
  },
  {
    word: /\bthough\b/i,
    display: 'though',
    language: 'en',
    phoneticTip: '/ðoʊ/ ("th" sonoro + ditongo "ou")',
    tipPt: 'Em "though", o "th" vibra (/ð/) e a palavra termina com o som de "ou" (/oʊ/), sem pronunciar "gh".',
    tipEn: 'In "though", use a voiced "th" /ð/ and end cleanly with /oʊ/ (silent "gh").',
    example: 'It was busy, though we finished on time.',
  },
  {
    word: /\bcomfortable\b/i,
    display: 'comfortable',
    language: 'en',
    phoneticTip: '/ˈkʌmftəbəl/ (3 sílabas: KUMF-tə-bəl)',
    tipPt: 'Na fala natural, "comfortable" costuma ter 3 sílabas ("KUMF-tə-bəl"), reduzindo o "or" do meio.',
    tipEn: 'In natural speech, "comfortable" is usually 3 syllables: "KUMF-tuh-bul".',
    example: 'Make yourself comfortable.',
  },
  {
    word: /\bvegetable\b/i,
    display: 'vegetable',
    language: 'en',
    phoneticTip: '/ˈvedʒtəbəl/ (3 sílabas: VEDJ-tə-bəl)',
    tipPt: 'Evite pronunciar o segundo "e": diga "VEDJ-tə-bəl" com acento forte na primeira sílaba.',
    tipEn: 'Drop the middle vowel sound and pronounce 3 syllables: "VEJ-tuh-bul".',
    example: 'Fresh vegetables are great for lunch.',
  },
  {
    word: /\bworld\b/i,
    display: 'world',
    language: 'en',
    phoneticTip: '/wɜːrld/ (lábios arredondados em "w" + "rl")',
    tipPt: 'Arredonde os lábios no "w" inicial e faça a transição suave do "r" para o "ld" final sem adicionar uma vogal no fim.',
    tipEn: 'Round your lips for "w" and glide smoothly from /ɜːr/ into /ld/ without adding an extra vowel.',
    example: 'People from all around the world.',
  },
  {
    word: /\bcoração\b/i,
    display: 'coração',
    language: 'pt',
    phoneticTip: '[ko.ɾɐ.ˈsɐ̃w̃] (ditongo nasal "-ão" tónico)',
    tipPt: 'Mantenha a tonicidade na última sílaba ("-ção") deixando o ar sair suavemente pelo nariz no ditongo "-ão".',
    tipEn: 'Stress the final syllable "-ção" and release nasal airflow gently on the "-ão" diphthong.',
    example: 'Agradeço de todo o coração.',
  },
  {
    word: /\bamanhã\b/i,
    display: 'amanhã',
    language: 'pt',
    phoneticTip: '[ɐ.mɐ.ˈɲɐ̃] ("nh" palatal + vogal final nasal)',
    tipPt: 'O dígrafo "nh" aproxima o meio da língua do palato e a vogal final "-ã" é nasal e tónica.',
    tipEn: 'Raise the middle of the tongue for "nh" /ɲ/ and keep the final "-ã" nasalized and stressed.',
    example: 'Amanhã começamos cedo.',
  },
];

export async function analyzeSpeechTurn(params: {
  audioBase64?: string;
  mimeType?: string;
  transcript: string;
  config: SessionConfig;
  recentContext?: string;
  pauseCount?: number;
  durationMs?: number;
}): Promise<SpeechAnalysisResult> {
  const cleanTranscript = (params.transcript || '').trim();
  const explainLang = params.config.explanationLanguage;

  if (!cleanTranscript) {
    return {
      detectedLanguage: 'unknown',
      accurateTranscript: '',
      needsClarification: true,
      clarificationPrompt:
        explainLang === 'pt'
          ? 'Não consegui captar nenhuma fala com clareza. Pode repetir mais perto do microfone ou escrever a frase?'
          : "I couldn't catch that clearly. Could you repeat closer to the microphone or type your sentence?",
      isAlreadyNaturalAndCorrect: false,
      corrections: [],
      suggestedVocabulary: [],
    };
  }

  const detectedLanguage = detectLanguage(cleanTranscript, params.config.targetLanguage);
  const corrections: RawCorrection[] = [];
  const suggestedVocabulary: RawVocabulary[] = [];
  const seenVocab = new Set<string>();

  const addVocab = (item?: RawVocabulary) => {
    if (!item) return;
    const key = item.term.toLowerCase();
    if (!seenVocab.has(key)) {
      seenVocab.add(key);
      suggestedVocabulary.push(item);
    }
  };

  for (const rule of RULES) {
    if (detectedLanguage !== 'unknown' && rule.language !== detectedLanguage) {
      continue;
    }
    if (rule.variantOnly && params.config.targetLanguage !== rule.variantOnly) {
      continue;
    }
    const match = cleanTranscript.match(rule.pattern);
    if (!match) continue;

    const built = rule.build(match, cleanTranscript, explainLang, params.config);
    if (!built) continue;

    corrections.push({
      category: rule.category,
      spokenText: built.spokenText,
      correctedText: built.correctedText,
      naturalAlternative: built.naturalAlternative,
      explanation: explainLang === 'pt' ? built.explanationPt : built.explanationEn,
      phoneticTip: built.phoneticTip,
      example: built.example,
      severity: rule.severity,
      detectedLanguage: rule.language,
    });
    addVocab(built.vocab);
  }

  // Fluency checks: hesitation fillers & immediate repetitions
  const fillerMatch = cleanTranscript.match(/\b(uh+|um+|uhm+|er+|hmm+)\b/i);
  const repeatMatch = cleanTranscript.match(/\b([a-zà-ÿ]{2,})\s+\1\b/i);

  if (fillerMatch || repeatMatch || (params.pauseCount ?? 0) >= 3) {
    const repeatedWord = repeatMatch?.[1];
    const spokenSample = fillerMatch?.[0] || repeatMatch?.[0] || cleanTranscript;
    const cleaned = cleanTranscript
      .replace(/\b(uh+|um+|uhm+|er+|hmm+)\b\s*/gi, '')
      .replace(/\b([a-zà-ÿ]{2,})\s+\1\b/gi, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();

    const targetLangForItem: 'pt' | 'en' = detectedLanguage === 'pt' ? 'pt' : 'en';

    corrections.push({
      category: 'fluency',
      spokenText: spokenSample,
      correctedText: cleaned || cleanTranscript,
      naturalAlternative: cleaned || cleanTranscript,
      explanation:
        explainLang === 'pt'
          ? repeatedWord
            ? `Notámos uma repetição ("${repeatedWord} ${repeatedWord}"). Fazer uma micro-pausa silenciosa de meio segundo ajuda a organizar a ideia sem repetir palavras.`
            : 'Foram detetadas hesitações na fala. Experimente usar conectores simples (como "Actually," ou "Well," / "Na verdade," ou "Bem,") para ganhar ritmo.'
          : repeatedWord
            ? `There was a word repetition ("${repeatedWord} ${repeatedWord}"). Taking a brief silent pause helps organize your thought smoothly.`
            : 'There were a few hesitation pauses. Try linking thoughts with simple fillers like "Well," or "Actually," to keep your flow steady.',
      example:
        targetLangForItem === 'en'
          ? 'Well, I usually start my day with coffee.'
          : 'Bem, normalmente começo o meu dia com um café.',
      severity: 'minor',
      detectedLanguage: targetLangForItem,
    });
  }

  // Pronunciation guidance when in pronunciation mode or tricky words appear alongside mistakes / request
  if (params.config.learningMode === 'pronunciation_training') {
    for (const item of TRICKY_PRONUNCIATION_WORDS) {
      if (detectedLanguage !== 'unknown' && item.language !== detectedLanguage) continue;
      if (item.word.test(cleanTranscript)) {
        corrections.push({
          category: 'pronunciation',
          spokenText: item.display,
          correctedText: cleanTranscript,
          naturalAlternative: cleanTranscript,
          explanation: explainLang === 'pt' ? item.tipPt : item.tipEn,
          phoneticTip: item.phoneticTip,
          example: item.example,
          severity: 'minor',
          detectedLanguage: item.language,
        });
        break;
      }
    }
  }

  // Add contextual topic vocabulary suggestion (max 2)
  for (const hint of TOPIC_VOCAB_HINTS) {
    if (suggestedVocabulary.length >= 2) break;
    if (detectedLanguage !== 'unknown' && hint.language !== detectedLanguage) continue;
    if (hint.match.test(cleanTranscript)) {
      addVocab(hint.item);
    }
  }

  const isAlreadyNaturalAndCorrect = corrections.length === 0;

  const positiveFeedback = isAlreadyNaturalAndCorrect
    ? explainLang === 'pt'
      ? 'Excelente! A sua frase está gramaticalmente correta e soa natural.'
      : 'Great job! Your sentence is grammatically accurate and sounds natural.'
    : undefined;

  return {
    detectedLanguage,
    accurateTranscript: cleanTranscript,
    needsClarification: false,
    isAlreadyNaturalAndCorrect,
    positiveFeedback,
    corrections,
    suggestedVocabulary,
  };
}

function pickFollowUpQuestion(
  userText: string,
  config: SessionConfig,
  replyInPt: boolean
): string {
  const lower = userText.toLowerCase();

  if (config.learningMode === 'interview_simulation') {
    return replyInPt
      ? 'Como descreveria o seu maior ponto forte profissional num projeto recente?'
      : 'How would you describe one of your strongest skills in a recent project?';
  }
  if (config.learningMode === 'travel_english') {
    return replyInPt
      ? 'Imagine agora que chegou ao balcão do hotel: como pediria para fazer o check-in?'
      : 'Imagine you just arrived at the hotel front desk — how would you ask to check in?';
  }
  if (config.learningMode === 'professional_communication') {
    return replyInPt
      ? 'Como apresentaria o estado atual desse projeto numa reunião de equipa?'
      : 'How would you summarize the current status of that project in a team meeting?';
  }
  if (config.learningMode === 'presentation_prep') {
    return replyInPt
      ? 'Qual é a ideia principal que quer que o público recorde no final da sua apresentação?'
      : 'What is the one key takeaway you want your audience to remember at the end?';
  }
  if (config.learningMode === 'fluency_challenges') {
    return replyInPt
      ? 'Tente responder em duas ou três frases seguidas sem parar: o que costuma fazer ao fim de semana?'
      : 'Try answering in two or three smooth sentences without pausing: what do you usually do on weekends?';
  }
  if (config.learningMode === 'level_test') {
    return replyInPt
      ? 'Conte-me uma experiência marcante que viveu no último ano e o que aprendeu com ela.'
      : 'Tell me about a memorable experience from the past year and what you learned from it.';
  }

  if (/\b(angola|luanda|brazil|brasil|portugal|live|moro|vivo|city)\b/i.test(lower)) {
    return replyInPt
      ? 'Que ótimo! O que mais gosta de fazer na sua cidade no dia a dia?'
      : 'That is wonderful! What do you enjoy most about living there?';
  }
  if (/\b(work|job|trabalho|estudo|study|school|university)\b/i.test(lower)) {
    return replyInPt
      ? 'Interessante! E o que acha mais desafiante na sua rotina de trabalho ou estudo?'
      : 'Interesting! What part of your daily work or studies do you find most challenging?';
  }
  if (/\b(food|coffee|café|eat|comer|dinner|lunch)\b/i.test(lower)) {
    return replyInPt
      ? 'Qual é o seu prato ou bebida favorita quando sai com amigos?'
      : 'What is your favorite meal or drink when you go out with friends?';
  }

  return replyInPt
    ? 'Conte-me um pouco mais sobre isso — o que costuma fazer a seguir no seu dia?'
    : 'Tell me a little more about that — what do you usually do next in your day?';
}

export async function generateCoachTextReply(params: {
  userText: string;
  config: SessionConfig;
  history: { speaker: 'user' | 'coach'; text: string }[];
  recurringDifficulties: string[];
}): Promise<string> {
  const analysis = await analyzeSpeechTurn({
    transcript: params.userText,
    config: params.config,
  });

  const explainPt = params.config.explanationLanguage === 'pt';
  const practiceInPt =
    params.config.targetLanguage === 'pt-PT' ||
    params.config.targetLanguage === 'pt-BR' ||
    (params.config.targetLanguage === 'auto' && analysis.detectedLanguage === 'pt');

  if (analysis.needsClarification) {
    return (
      analysis.clarificationPrompt ||
      (explainPt
        ? 'Não consegui ouvir com clareza. Pode repetir a frase, por favor?'
        : "I couldn't hear that clearly. Could you please repeat?")
    );
  }

  const followUp = pickFollowUpQuestion(params.userText, params.config, practiceInPt);

  // End-of-session mode: never interrupt with corrections during live chat
  if (params.config.correctionTiming === 'end_of_session') {
    const ack = explainPt
      ? 'Muito bem! Estou a acompanhar o seu raciocínio e a registar observações úteis para o relatório final.'
      : "Got it! I'm following your points and noting helpful feedback for your end-of-session report.";
    return `${ack} ${followUp}`;
  }

  if (analysis.corrections.length === 0) {
    const praise = practiceInPt
      ? 'Excelente! A sua frase está muito clara e natural.'
      : 'Great job! Your sentence is clear and sounds very natural.';
    return `${praise} ${followUp}`;
  }

  const primary = analysis.corrections[0];

  // Natural mode: skip minor nitpicks and weave important corrections gently
  if (params.config.correctionTiming === 'natural' && primary.severity === 'minor') {
    const gentle = practiceInPt
      ? 'Boa comunicação! Entendeu-se perfeitamente.'
      : 'Nice! That came across clearly.';
    return `${gentle} ${followUp}`;
  }

  if (explainPt) {
    const naturalNote =
      primary.naturalAlternative &&
      primary.naturalAlternative.toLowerCase() !== primary.correctedText.toLowerCase()
        ? ` Também pode soar ainda mais natural dizendo: "${primary.naturalAlternative}".`
        : '';
    return `Boa tentativa! Há um ajuste importante aqui: em vez de "${primary.spokenText}", a forma correta é "${primary.correctedText}".${naturalNote} ${primary.explanation} ${followUp}`;
  }

  const naturalNoteEn =
    primary.naturalAlternative &&
    primary.naturalAlternative.toLowerCase() !== primary.correctedText.toLowerCase()
      ? ` An even more natural phrasing is "${primary.naturalAlternative}".`
      : '';
  return `Good try! One helpful adjustment: instead of "${primary.spokenText}", say "${primary.correctedText}".${naturalNoteEn} ${primary.explanation} ${followUp}`;
}

interface DrillTemplate {
  phrase: string;
  phoneticGuide: string;
  focusSounds: string[];
  translationPt: string;
  translationEn: string;
  language: 'pt' | 'en';
  variant: Exclude<TargetLanguage, 'auto'>;
  level: LearningLevel;
}

const DRILL_BANK: DrillTemplate[] = [
  // en-US
  {
    phrase: 'I think these three things work really well.',
    phoneticGuide: '/aɪ θɪŋk ðiːz θriː θɪŋz wɜːrk ˈrɪli wel/',
    focusSounds: ['th /θ/ vs /ð/', 'short /ɪ/ vs long /iː/', 'rhotic /r/'],
    translationPt: 'Acho que estas três coisas funcionam muito bem.',
    translationEn: 'Focus on voiceless /θ/ in "think, three, things" and voiced /ð/ in "these".',
    language: 'en',
    variant: 'en-US',
    level: 'beginner',
  },
  {
    phrase: 'Could you please pass me the water bottle?',
    phoneticGuide: '/kʊd juː pliːz pæs miː ðə ˈwɔːt̬ər ˈbɑːt̬əl/',
    focusSounds: ['flap t /t̬/', 'polite modal /kʊd/', 'long /iː/ in please'],
    translationPt: 'Podia passar-me a garrafa de água, por favor?',
    translationEn: 'American English softens intervocalic "t" into a quick tap in "water" and "bottle".',
    language: 'en',
    variant: 'en-US',
    level: 'beginner',
  },
  {
    phrase: 'She lived in a quiet neighborhood for three years.',
    phoneticGuide: '/ʃiː lɪvd ɪn ə ˈkwaɪət ˈneɪbərhʊd fɔːr θriː jɪrz/',
    focusSounds: ['short /ɪ/ in lived', '-ed ending /d/', 'th /θ/ in three'],
    translationPt: 'Ela viveu num bairro tranquilo durante três anos.',
    translationEn: 'Keep "lived" crisp with a short /ɪ/ (avoid stretching to "leaved").',
    language: 'en',
    variant: 'en-US',
    level: 'intermediate',
  },
  {
    phrase: 'I usually grab a coffee before checking my schedule.',
    phoneticGuide: '/aɪ ˈjuːʒuəli græb ə ˈkɔːfi bɪˈfɔːr ˈtʃekɪŋ maɪ ˈskedʒuːl/',
    focusSounds: ['/ʒ/ in usually', 'US /sk/ in schedule', 'vowel /æ/ in grab'],
    translationPt: 'Costumo tomar um café antes de ver a minha agenda.',
    translationEn: 'Notice the American pronunciation "SKEJ-ool" for "schedule".',
    language: 'en',
    variant: 'en-US',
    level: 'intermediate',
  },
  {
    phrase: 'Although the weather was rough, we made thorough progress.',
    phoneticGuide: '/ɔːlˈðoʊ ðə ˈweðər wʌz rʌf wiː meɪd ˈθɜːroʊ ˈprɑːgres/',
    focusSounds: ['-ough variations (/oʊ/, /ʌf/)', 'voiced /ð/ vs voiceless /θ/'],
    translationPt: 'Embora o tempo estivesse difícil, fizemos um progresso sólido.',
    translationEn: 'Contrast the three "-ough" sounds in "although", "rough", and "thorough".',
    language: 'en',
    variant: 'en-US',
    level: 'advanced',
  },
  // en-GB
  {
    phrase: 'Better check the timetable before we catch the train.',
    phoneticGuide: '/ˈbetə tʃek ðə ˈtaɪmteɪbəl bɪˈfɔː wiː kætʃ ðə treɪn/',
    focusSounds: ['crisp /t/ in better', 'non-rhotic /ə/ & /ɔː/', 'vowel /æ/ in catch'],
    translationPt: 'Melhor confirmar o horário antes de apanharmos o comboio.',
    translationEn: 'In British English, keep the /t/ in "better" crisp and drop trailing /r/ sounds.',
    language: 'en',
    variant: 'en-GB',
    level: 'beginner',
  },
  {
    phrase: 'My schedule for Wednesday includes a brilliant workshop.',
    phoneticGuide: '/maɪ ˈʃedjuːl fɔː ˈwenzdeɪ ɪnˈkluːdz ə ˈbrɪljənt ˈwɜːkʃɒp/',
    focusSounds: ['UK /ʃ/ in schedule', 'silent d in Wednesday', 'short /ɒ/'],
    translationPt: 'A minha agenda para quarta-feira inclui um ótimo workshop.',
    translationEn: 'Practice British "SHED-yool" for "schedule" and two-syllable "WENZ-day".',
    language: 'en',
    variant: 'en-GB',
    level: 'intermediate',
  },
  {
    phrase: 'Rather than rushing, let us gather the necessary data.',
    phoneticGuide: '/ˈrɑːðə ðæn ˈrʌʃɪŋ let ʌs ˈɡæðə ðə ˈnesəsəri ˈdeɪtə/',
    focusSounds: ['broad /ɑː/ in rather', 'voiced /ð/', 'unstressed schwa /ə/'],
    translationPt: 'Em vez de termos pressa, vamos reunir os dados necessários.',
    translationEn: 'Focus on the long /ɑː/ in "rather" and clear schwa endings.',
    language: 'en',
    variant: 'en-GB',
    level: 'advanced',
  },
  // pt-PT
  {
    phrase: 'Amanhã de manhã vou apanhar o comboio para Lisboa.',
    phoneticGuide: '[ɐ.mɐ.ˈɲɐ̃ dɨ mɐ.ˈɲɐ̃ vo ɐ.pɐ.ˈɲaɾ u kõ.ˈbo.ju pɐ.ɾɐ liʒ.ˈbo.ɐ]',
    focusSounds: ['nasal -ã /ɐ̃/', 'palatal nh /ɲ/', 'vogais átonas reduzidas'],
    translationPt: 'Treino de vogais nasais e redução vocálica típica do português europeu.',
    translationEn: 'European Portuguese nasal "-ã", palatal "nh", and reduced unstressed vowels.',
    language: 'pt',
    variant: 'pt-PT',
    level: 'beginner',
  },
  {
    phrase: 'Estou a trabalhar num projeto muito exigente este mês.',
    phoneticGuide: '[ʃˈto ɐ tɾɐ.βɐ.ˈʎaɾ nũ pɾu.ˈʒɛ.tu ˈmũj.tu i.zi.ˈʒẽ.tɨ ˈeʃ.tɨ meʃ]',
    focusSounds: ['s final chiado /ʃ/', 'palatal lh /ʎ/', 'vogal nasal /ũ/'],
    translationPt: 'Foco no "s" chiado em final de sílaba e no dígrafo "lh".',
    translationEn: 'Practice the European Portuguese "sh" sound on final "-s" and "lh" in "trabalhar".',
    language: 'pt',
    variant: 'pt-PT',
    level: 'intermediate',
  },
  {
    phrase: 'As informações rápidas ajudaram-nos a resolver a questão.',
    phoneticGuide: '[ɐʒ ĩ.fuɾ.mɐ.ˈsõjʃ ˈʁa.pi.ðɐʒ ɐ.ʒu.ˈða.ɾɐ̃w.nuʃ]',
    focusSounds: ['ditongos nasais -ões e -ão', 'r forte /ʁ/', 's sonoro /ʒ/'],
    translationPt: 'Treino avançado de ditongos nasais e ligação entre palavras.',
    translationEn: 'Advanced drill combining "-ões", "-ão", and voiced /ʒ/ word linking.',
    language: 'pt',
    variant: 'pt-PT',
    level: 'advanced',
  },
  // pt-BR
  {
    phrase: 'Bom dia! Gostaria de um pão de queijo e um café.',
    phoneticGuide: '[ˈbõ ˈdʒi.ɐ | gos.ta.ˈɾi.ɐ dʒi ũ ˈpɐ̃w̃ dʒi ˈkej.ʒu i ũ ka.ˈfɛ]',
    focusSounds: ['ditongo nasal -ão', 'palatalização de d+i (/dʒi/)', 'e aberto /ɛ/'],
    translationPt: 'Cumprimento quotidiano brasileiro com foco em "ão" e "di".',
    translationEn: 'Brazilian Portuguese everyday greeting with "-ão" nasalization and soft "di" /dʒi/.',
    language: 'pt',
    variant: 'pt-BR',
    level: 'beginner',
  },
  {
    phrase: 'Amanhã nós vamos trabalhar juntos na apresentação.',
    phoneticGuide: '[a.mɐ̃.ˈɲɐ̃ nɔjs ˈvɐ̃.mus tɾa.ba.ˈʎaʁ ˈʒũ.tus na a.pɾe.zẽ.ta.ˈsɐ̃w̃]',
    focusSounds: ['nasal -ã / -ão', 'dígrafos nh e lh', 'r final suave'],
    translationPt: 'Ritmo fluído com vogais abertas e consoantes palatais.',
    translationEn: 'Smooth rhythm combining Brazilian open vowels with "nh", "lh", and "-ão".',
    language: 'pt',
    variant: 'pt-BR',
    level: 'intermediate',
  },
  {
    phrase: 'Apesar das opiniões diferentes, chegamos a ótimas conclusões.',
    phoneticGuide: '[a.pe.ˈzaʁ das o.pi.ni.ˈõjs dʒi.fe.ˈɾẽ.tʃis ʃe.ˈgɐ̃.mus a ˈɔ.tʃi.mas kõ.klu.ˈzõjs]',
    focusSounds: ['plural nasal -ões', 'palatalização ti/di', 'vogal aberta ó'],
    translationPt: 'Foco em plurais nasais "-ões" e contraste entre vogais abertas e fechadas.',
    translationEn: 'Advanced nasal plural "-ões" drill with crisp "ti/di" articulation.',
    language: 'pt',
    variant: 'pt-BR',
    level: 'advanced',
  },
];

export async function generatePronunciationExercise(params: {
  targetLanguage: TargetLanguage;
  explanationLanguage: ExplanationLanguage;
  level: LearningLevel;
  recurringDifficulties: string[];
  completedPhrases: string[];
}): Promise<PronunciationExercise> {
  const variant: Exclude<TargetLanguage, 'auto'> =
    params.targetLanguage === 'auto' ? 'en-US' : params.targetLanguage;
  const completedSet = new Set(params.completedPhrases.map((p) => p.toLowerCase().trim()));

  const variantPool = DRILL_BANK.filter((d) => d.variant === variant);
  const levelPool = variantPool.filter((d) => d.level === params.level);
  const candidates = (levelPool.length > 0 ? levelPool : variantPool).filter(
    (d) => !completedSet.has(d.phrase.toLowerCase())
  );
  const pool = candidates.length > 0 ? candidates : levelPool.length > 0 ? levelPool : variantPool;

  // Prefer drill matching a recurring difficulty keyword if available
  const diffJoined = params.recurringDifficulties.join(' ').toLowerCase();
  const adaptiveMatch =
    pool.find((d) =>
      d.focusSounds.some((s) =>
        diffJoined.split(/\s+/).some((tok) => tok.length > 2 && s.toLowerCase().includes(tok))
      )
    ) || pool[Math.floor(Math.random() * pool.length)];

  const variantLabels: Record<Exclude<TargetLanguage, 'auto'>, string> = {
    'en-US': 'Inglês Americano (en-US)',
    'en-GB': 'Inglês Britânico (en-GB)',
    'pt-PT': 'Português Europeu (pt-PT)',
    'pt-BR': 'Português Brasileiro (pt-BR)',
  };

  return {
    id: `drill-${Date.now()}`,
    phrase: adaptiveMatch.phrase,
    phoneticGuide: adaptiveMatch.phoneticGuide,
    focusSounds: adaptiveMatch.focusSounds,
    translationOrContext:
      params.explanationLanguage === 'pt'
        ? adaptiveMatch.translationPt
        : adaptiveMatch.translationEn,
    language: adaptiveMatch.language,
    variantLabel: variantLabels[variant],
    difficulty: adaptiveMatch.level,
    adaptiveReason:
      params.recurringDifficulties.length > 0
        ? params.explanationLanguage === 'pt'
          ? 'Selecionado para reforçar a clareza articulatória e sons essenciais do seu histórico.'
          : 'Selected to reinforce articulation clarity and core sounds from your history.'
        : params.explanationLanguage === 'pt'
          ? `Treino progressivo para o nível ${params.level}.`
          : `Progressive pronunciation drill for ${params.level} level.`,
  };
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export async function evaluatePronunciationAttempt(params: {
  spokenTranscript?: string;
  rmsPeak?: number;
  targetPhrase: string;
  targetLanguage: TargetLanguage;
  explanationLanguage: ExplanationLanguage;
  level: LearningLevel;
}): Promise<PronunciationEvaluation> {
  const explainPt = params.explanationLanguage === 'pt';
  const spoken = (params.spokenTranscript || '').trim();
  const hasAudioSignal = (params.rmsPeak ?? 0.05) >= 0.012;

  if (!spoken && !hasAudioSignal) {
    return {
      spokenTranscript: '',
      heardClearly: false,
      score: 0,
      accurateSounds: [],
      soundsToImprove: [
        {
          sound: explainPt ? 'Volume / Microfone' : 'Microphone Volume',
          whatHappened: explainPt
            ? 'O áudio gravado ficou demasiado baixo ou silencioso.'
            : 'The recorded audio was too quiet or silent.',
          howToFix: explainPt
            ? 'Aproxime-se ligeiramente do microfone e fale a frase num ritmo natural.'
            : 'Speak a little closer to the microphone at a steady, natural pace.',
        },
      ],
      comparisonSummary: explainPt
        ? 'Não foi possível captar a sua voz com clareza suficiente. Tente gravar novamente.'
        : 'Your voice was not loud enough to evaluate clearly. Please try recording again.',
      shouldRepeat: true,
    };
  }

  if (!spoken && hasAudioSignal) {
    return {
      spokenTranscript: '',
      heardClearly: true,
      score: 65,
      accurateSounds: [
        explainPt ? 'Volume e ritmo audíveis' : 'Clear volume and pacing',
      ],
      soundsToImprove: [
        {
          sound: explainPt ? 'Articulação das consoantes' : 'Consonant articulation',
          whatHappened: explainPt
            ? 'Captámos a voz no microfone, mas o reconhecimento automático do navegador não identificou todas as palavras.'
            : 'Audio was detected, though browser speech recognition could not match every word clearly.',
          howToFix: explainPt
            ? 'Articule bem as consoantes iniciais e finais e repita mais devagar (pode ouvir o modelo em 0.7x).'
            : 'Articulate initial and final consonants clearly and try again slightly slower.',
        },
      ],
      comparisonSummary: explainPt
        ? 'Áudio captado, mas com palavras pouco reconhecíveis pelo navegador. Experimente repetir articulando cada sílaba com calma.'
        : 'Audio was captured, though some words were unclear. Try repeating with crisp syllable articulation.',
      shouldRepeat: true,
    };
  }

  const targetWords = normalizeWords(params.targetPhrase);
  const spokenWords = normalizeWords(spoken);

  const accurateSounds: string[] = [];
  const soundsToImprove: PronunciationEvaluation['soundsToImprove'] = [];

  let matchedScoreSum = 0;

  for (const targetWord of targetWords) {
    let bestSim = 0;
    let bestSpoken = '';

    for (const sw of spokenWords) {
      const maxLen = Math.max(targetWord.length, sw.length, 1);
      const sim = 1 - levenshtein(targetWord, sw) / maxLen;
      if (sim > bestSim) {
        bestSim = sim;
        bestSpoken = sw;
      }
    }

    if (bestSim >= 0.85) {
      matchedScoreSum += 1;
      if (targetWord.length >= 3 && accurateSounds.length < 5) {
        accurateSounds.push(`"${targetWord}"`);
      }
    } else if (bestSim >= 0.55) {
      matchedScoreSum += 0.65;
      soundsToImprove.push({
        sound: `"${targetWord}"`,
        whatHappened: explainPt
          ? `Foi ouvido próximo de "${bestSpoken}" em vez de "${targetWord}".`
          : `Heard closer to "${bestSpoken}" instead of "${targetWord}".`,
        howToFix: explainPt
          ? `Ouça novamente a pronúncia de "${targetWord}" no botão 0.7x e marque bem a sílaba tónica.`
          : `Listen to "${targetWord}" at 0.7x speed and emphasize its stressed syllable clearly.`,
      });
    } else {
      soundsToImprove.push({
        sound: `"${targetWord}"`,
        whatHappened: explainPt
          ? `A palavra "${targetWord}" não foi reconhecida com clareza.`
          : `The word "${targetWord}" was missed or unclear.`,
        howToFix: explainPt
          ? `Pratique "${targetWord}" isoladamente antes de juntar na frase completa.`
          : `Practice "${targetWord}" on its own before linking it into the full sentence.`,
      });
    }
  }

  const score = Math.max(
    15,
    Math.min(100, Math.round((matchedScoreSum / Math.max(1, targetWords.length)) * 100))
  );

  const comparisonSummary =
    score >= 90
      ? explainPt
        ? 'Excelente articulação! As palavras e o ritmo estão muito próximos do modelo de referência.'
        : 'Excellent articulation! Your words and pacing closely match the reference model.'
      : score >= 70
        ? explainPt
          ? 'Boa tentativa! A maior parte da frase está clara, com pequenos ajustes pontuais abaixo.'
          : 'Good attempt! Most of the sentence is clear, with a couple of small points to refine below.'
        : explainPt
          ? 'Bom esforço. Ouça o modelo em velocidade 0.7x e repita destacando cada palavra indicada abaixo.'
          : 'Good effort. Listen to the 0.7x model and repeat while focusing on the highlighted words below.';

  return {
    spokenTranscript: spoken,
    heardClearly: true,
    score,
    accurateSounds:
      accurateSounds.length > 0
        ? accurateSounds
        : [explainPt ? 'Ritmo inicial adequado' : 'Steady initial pacing'],
    soundsToImprove: soundsToImprove.slice(0, 4),
    comparisonSummary,
    shouldRepeat: score < 82,
  };
}

export async function generateSessionReport(params: {
  transcript: TranscriptMessage[];
  corrections: CorrectionItem[];
  durationSeconds: number;
  config: SessionConfig;
  previousOverallScores: number[];
}): Promise<SessionReport> {
  const explainPt = params.config.explanationLanguage === 'pt';
  const userMessages = params.transcript.filter((m) => m.speaker === 'user');
  const wordsSpoken = userMessages.reduce(
    (acc, m) => acc + m.text.trim().split(/\s+/).filter(Boolean).length,
    0
  );

  const penaltyByCategory: Record<CorrectionCategory, number> = {
    pronunciation: 0,
    grammar: 0,
    vocabulary: 0,
    fluency: 0,
    naturalness: 0,
  };

  const countByPattern = new Map<
    string,
    { category: CorrectionCategory; pattern: string; count: number; tip: string }
  >();

  for (const corr of params.corrections) {
    const cat = (String(corr.category || 'grammar').toLowerCase() as CorrectionCategory) in penaltyByCategory
      ? (String(corr.category).toLowerCase() as CorrectionCategory)
      : 'grammar';
    const weight = corr.severity === 'important' ? 12 : corr.severity === 'moderate' ? 8 : 4;
    penaltyByCategory[cat] += weight;

    const patternKey = `${cat}:${corr.correctedText.slice(0, 45).toLowerCase()}`;
    const existing = countByPattern.get(patternKey);
    if (existing) {
      existing.count += 1;
    } else {
      countByPattern.set(patternKey, {
        category: cat,
        pattern: `${corr.spokenText} → ${corr.correctedText}`,
        count: 1,
        tip: corr.explanation,
      });
    }
  }

  const base = wordsSpoken > 0 ? 94 : 78;
  const clamp = (n: number) => Math.max(35, Math.min(100, Math.round(n)));

  const scores = {
    pronunciation: clamp(base - penaltyByCategory.pronunciation),
    grammar: clamp(base - penaltyByCategory.grammar),
    vocabulary: clamp(base - penaltyByCategory.vocabulary),
    fluency: clamp(base - penaltyByCategory.fluency),
    naturalness: clamp(base - penaltyByCategory.naturalness),
    overall: 0,
  };
  scores.overall = Math.round(
    (scores.pronunciation +
      scores.grammar +
      scores.vocabulary +
      scores.fluency +
      scores.naturalness) /
      5
  );

  const frequentErrors: FrequentErrorPattern[] = Array.from(countByPattern.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const wordsToPractice: PracticeWordTarget[] = params.corrections
    .slice(0, 5)
    .map((c) => ({
      word: c.correctedText.length <= 42 ? c.correctedText : c.spokenText,
      phoneticFocus: c.phoneticTip || (c.detectedLanguage === 'pt' ? 'Ritmo e entoação' : 'Stress & clarity'),
      reason: c.explanation,
      language: c.detectedLanguage === 'pt' ? 'pt' : 'en',
    }));

  const prevAvg =
    params.previousOverallScores.length > 0
      ? Math.round(
          params.previousOverallScores.reduce((a, b) => a + b, 0) /
            params.previousOverallScores.length
        )
      : null;

  let evolutionSummary = '';
  if (prevAvg !== null) {
    const diff = scores.overall - prevAvg;
    evolutionSummary = explainPt
      ? diff > 0
        ? `Subiu ${diff} pontos em relação à sua média recente (${prevAvg}/100), demonstrando maior consistência nas estruturas praticadas.`
        : diff === 0
          ? `Manteve o mesmo nível da sua média recente (${prevAvg}/100) com ${wordsSpoken} palavras praticadas nesta sessão.`
          : `Registou ${scores.overall}/100 face à média anterior (${prevAvg}/100) porque praticou estruturas mais exigentes — continue a consolidar os pontos abaixo.`
      : diff > 0
        ? `Up ${diff} points compared to your recent average (${prevAvg}/100), showing stronger consistency.`
        : diff === 0
          ? `Matched your recent average (${prevAvg}/100) across ${wordsSpoken} practiced words.`
          : `Scored ${scores.overall}/100 vs. your prior ${prevAvg}/100 average while tackling trickier phrases — review the highlights below.`;
  } else {
    evolutionSummary = explainPt
      ? `Primeira sessão avaliada com ${wordsSpoken} palavras praticadas e pontuação global de ${scores.overall}/100. As próximas sessões mostrarão a sua curva de progresso.`
      : `First evaluated session with ${wordsSpoken} practiced words and an overall score of ${scores.overall}/100. Future sessions will track your progress curve.`;
  }

  const recommendations: string[] = [];
  if (frequentErrors.length > 0) {
    recommendations.push(
      explainPt
        ? `Releia e ouça em voz alta as formas corrigidas na secção "${frequentErrors[0].pattern}".`
        : `Read and listen aloud to the corrected phrasing for "${frequentErrors[0].pattern}".`
    );
  }
  recommendations.push(
    explainPt
      ? 'Pratique 5 minutos no Estúdio de Pronúncia alternando entre velocidade normal e 0.7x.'
      : 'Spend 5 minutes in the Pronunciation Studio alternating between normal and 0.7x speed.'
  );
  recommendations.push(
    explainPt
      ? 'Experimente na próxima sessão o modo "Conversação livre" ou "Simulação de entrevistas" para ganhar espontaneidade.'
      : 'Try "Free conversation" or "Interview simulation" in your next session to build spontaneity.'
  );

  return {
    id: `session-${Date.now()}`,
    createdAt: new Date().toISOString(),
    durationSeconds: params.durationSeconds,
    targetLanguage: params.config.targetLanguage,
    explanationLanguage: params.config.explanationLanguage,
    learningMode: params.config.learningMode,
    level: params.config.level,
    scores,
    wordsSpoken,
    errorCount: params.corrections.length,
    frequentErrors,
    wordsToPractice,
    evolutionSummary,
    recommendations,
    transcript: params.transcript,
    corrections: params.corrections,
  };
}
