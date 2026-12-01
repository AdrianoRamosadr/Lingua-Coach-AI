export type TargetLanguage = 'en-US' | 'en-GB' | 'pt-PT' | 'pt-BR' | 'auto';

export type ExplanationLanguage = 'pt' | 'en';

export type LearningLevel = 'beginner' | 'intermediate' | 'advanced';

export type LearningMode =
  | 'free_conversation'
  | 'private_tutor'
  | 'pronunciation_training'
  | 'daily_vocabulary'
  | 'interview_simulation'
  | 'travel_english'
  | 'professional_communication'
  | 'presentation_prep'
  | 'fluency_challenges'
  | 'level_test';

export type CorrectionTiming =
  | 'immediate'
  | 'after_sentence'
  | 'end_of_session'
  | 'natural';

export type VoiceName = 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';

export type CorrectionCategory =
  | 'pronunciation'
  | 'grammar'
  | 'vocabulary'
  | 'fluency'
  | 'naturalness';

export interface CorrectionItem {
  id: string;
  category: CorrectionCategory;
  spokenText: string;
  correctedText: string;
  naturalAlternative: string;
  explanation: string;
  phoneticTip?: string;
  example: string;
  severity: 'minor' | 'moderate' | 'important';
  detectedLanguage: 'pt' | 'en';
  timestamp: number;
}

export interface VocabularyItem {
  id: string;
  term: string;
  meaning: string;
  naturalUsage: string;
  language: 'pt' | 'en';
  learnedAt: number;
}

export interface TranscriptMessage {
  id: string;
  speaker: 'user' | 'coach';
  text: string;
  detectedLanguage?: 'pt' | 'en' | 'unknown';
  timestamp: number;
  isUnclear?: boolean;
  isCorrectAsSpoken?: boolean;
  correctionIds?: string[];
}

export interface SpeechAnalysisResult {
  detectedLanguage: 'pt' | 'en' | 'unknown';
  accurateTranscript: string;
  needsClarification: boolean;
  clarificationPrompt?: string;
  isAlreadyNaturalAndCorrect: boolean;
  positiveFeedback?: string;
  corrections: Omit<CorrectionItem, 'id' | 'timestamp'>[];
  suggestedVocabulary: Omit<VocabularyItem, 'id' | 'learnedAt'>[];
}

export interface SessionScores {
  overall: number;
  pronunciation: number;
  grammar: number;
  vocabulary: number;
  fluency: number;
  naturalness: number;
}

export interface FrequentErrorPattern {
  category: CorrectionCategory;
  pattern: string;
  count: number;
  tip: string;
}

export interface PracticeWordTarget {
  word: string;
  phoneticFocus: string;
  reason: string;
  language: 'pt' | 'en';
}

export interface SessionReport {
  id: string;
  createdAt: string;
  durationSeconds: number;
  targetLanguage: TargetLanguage;
  explanationLanguage: ExplanationLanguage;
  learningMode: LearningMode;
  level: LearningLevel;
  scores: SessionScores;
  wordsSpoken: number;
  errorCount: number;
  frequentErrors: FrequentErrorPattern[];
  wordsToPractice: PracticeWordTarget[];
  evolutionSummary: string;
  recommendations: string[];
  transcript: TranscriptMessage[];
  corrections: CorrectionItem[];
}

export interface PronunciationExercise {
  id: string;
  phrase: string;
  phoneticGuide: string;
  focusSounds: string[];
  translationOrContext: string;
  language: 'pt' | 'en';
  variantLabel: string;
  difficulty: LearningLevel;
  adaptiveReason?: string;
}

export interface PronunciationEvaluation {
  spokenTranscript: string;
  heardClearly: boolean;
  score: number;
  accurateSounds: string[];
  soundsToImprove: {
    sound: string;
    whatHappened: string;
    howToFix: string;
  }[];
  comparisonSummary: string;
  shouldRepeat: boolean;
}

export interface CompletedDrill {
  id: string;
  phrase: string;
  language: 'pt' | 'en';
  score: number;
  soundsToImprove: string[];
  completedAt: string;
}

export interface LearnerProfileState {
  sessions: SessionReport[];
  learnedVocabulary: VocabularyItem[];
  completedDrills: CompletedDrill[];
  recurringDifficulties: {
    pattern: string;
    category: CorrectionCategory;
    occurrences: number;
    lastSeen: string;
  }[];
}

export interface SessionConfig {
  targetLanguage: TargetLanguage;
  explanationLanguage: ExplanationLanguage;
  level: LearningLevel;
  learningMode: LearningMode;
  correctionTiming: CorrectionTiming;
  voiceName: VoiceName;
}
