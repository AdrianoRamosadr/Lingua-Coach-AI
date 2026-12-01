import type {
  CorrectionCategory,
  CorrectionTiming,
  ExplanationLanguage,
  LearningLevel,
  LearningMode,
  TargetLanguage,
  VoiceName,
} from '../types.ts';

export const TARGET_LANGUAGE_OPTIONS: {
  value: TargetLanguage;
  label: string;
  shortLabel: string;
  variantNote: string;
}[] = [
  {
    value: 'en-US',
    label: 'Inglês (Americano)',
    shortLabel: 'EN · US',
    variantNote: 'Variante norte-americana',
  },
  {
    value: 'en-GB',
    label: 'Inglês (Britânico)',
    shortLabel: 'EN · UK',
    variantNote: 'Variante britânica',
  },
  {
    value: 'pt-PT',
    label: 'Português (Europeu)',
    shortLabel: 'PT · PT',
    variantNote: 'Variante europeia',
  },
  {
    value: 'pt-BR',
    label: 'Português (Brasileiro)',
    shortLabel: 'PT · BR',
    variantNote: 'Variante brasileira',
  },
  {
    value: 'auto',
    label: 'Deteção Automática (PT / EN)',
    shortLabel: 'AUTO · PT/EN',
    variantNote: 'Identifica automaticamente Português ou Inglês',
  },
];

export const EXPLANATION_LANGUAGE_OPTIONS: {
  value: ExplanationLanguage;
  label: string;
}[] = [
  { value: 'pt', label: 'Português' },
  { value: 'en', label: 'English' },
];

export const LEARNING_LEVEL_OPTIONS: {
  value: LearningLevel;
  label: string;
  cefr: string;
}[] = [
  { value: 'beginner', label: 'Iniciante', cefr: 'A1–A2' },
  { value: 'intermediate', label: 'Intermediário', cefr: 'B1–B2' },
  { value: 'advanced', label: 'Avançado', cefr: 'C1–C2' },
];

export const LEARNING_MODE_OPTIONS: {
  value: LearningMode;
  label: string;
  description: string;
}[] = [
  {
    value: 'private_tutor',
    label: 'Professor particular',
    description: 'Acompanhamento pedagógico completo com perguntas, correções e exemplos guiados.',
  },
  {
    value: 'free_conversation',
    label: 'Conversação livre',
    description: 'Diálogo aberto sobre temas do quotidiano com feedback atento ao seu discurso.',
  },
  {
    value: 'pronunciation_training',
    label: 'Treino de pronúncia',
    description: 'Foco intensivo em articulação, tonicidade, vogais e combinações de letras.',
  },
  {
    value: 'daily_vocabulary',
    label: 'Vocabulário diário',
    description: 'Expansão ativa de palavras úteis e expressões idiomáticas de falantes nativos.',
  },
  {
    value: 'interview_simulation',
    label: 'Simulação de entrevistas',
    description: 'Perguntas reais de recrutamento com avaliação de clareza, vocabulário e confiança.',
  },
  {
    value: 'travel_english',
    label: 'Viagens & Aeroportos',
    description: 'Situações práticas em hotéis, restaurantes, transportes e check-in.',
  },
  {
    value: 'professional_communication',
    label: 'Comunicação profissional',
    description: 'Reuniões, negociações, apresentações de equipa e linguagem corporativa natural.',
  },
  {
    value: 'presentation_prep',
    label: 'Preparação para apresentações',
    description: 'Treino de ritmo, transições, ênfase vocal e fluidez para falar em público.',
  },
  {
    value: 'fluency_challenges',
    label: 'Desafios de fluência',
    description: 'Exercícios dinâmicos para reduzir pausas longas, hesitações e repetições.',
  },
  {
    value: 'level_test',
    label: 'Teste de nível',
    description: 'Conversa estruturada progressiva para estimar o seu domínio atual.',
  },
];

export const CORRECTION_TIMING_OPTIONS: {
  value: CorrectionTiming;
  label: string;
  hint: string;
}[] = [
  {
    value: 'after_sentence',
    label: 'Após cada frase',
    hint: 'Espera terminar de falar e corrige antes de continuar.',
  },
  {
    value: 'immediate',
    label: 'Imediata',
    hint: 'Alerta logo quando ocorre um erro importante.',
  },
  {
    value: 'natural',
    label: 'Modo natural',
    hint: 'Conversa normalmente e corrige apenas erros relevantes.',
  },
  {
    value: 'end_of_session',
    label: 'No final',
    hint: 'Não interrompe; reúne todas as correções no relatório final.',
  },
];

export const VOICE_OPTIONS: {
  value: VoiceName;
  label: string;
  tone: string;
}[] = [
  { value: 'Zephyr', label: 'Zephyr', tone: 'Clara e equilibrada' },
  { value: 'Kore', label: 'Kore', tone: 'Calorosa e didática' },
  { value: 'Puck', label: 'Puck', tone: 'Expressiva e dinâmica' },
  { value: 'Charon', label: 'Charon', tone: 'Serena e pausada' },
  { value: 'Fenrir', label: 'Fenrir', tone: 'Firme e articulada' },
];

export const CATEGORY_META: Record<
  CorrectionCategory,
  { label: string; colorClass: string; textClass: string }
> = {
  pronunciation: {
    label: 'Pronúncia',
    colorClass: 'bg-sky-500/10 border-sky-500/25',
    textClass: 'text-sky-700 dark:text-sky-300',
  },
  grammar: {
    label: 'Gramática',
    colorClass: 'bg-rose-500/10 border-rose-500/25',
    textClass: 'text-rose-700 dark:text-rose-300',
  },
  vocabulary: {
    label: 'Vocabulário',
    colorClass: 'bg-amber-500/10 border-amber-500/25',
    textClass: 'text-amber-700 dark:text-amber-300',
  },
  fluency: {
    label: 'Fluência',
    colorClass: 'bg-indigo-500/10 border-indigo-500/25',
    textClass: 'text-indigo-700 dark:text-indigo-300',
  },
  naturalness: {
    label: 'Naturalidade',
    colorClass: 'bg-emerald-500/10 border-emerald-500/25',
    textClass: 'text-emerald-700 dark:text-emerald-300',
  },
};
