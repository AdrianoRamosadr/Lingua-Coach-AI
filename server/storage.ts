import fs from 'fs';
import os from 'os';
import path from 'path';
import type { LearnerProfileState } from '../src/types.ts';

const IS_READONLY_ROOT = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_READONLY_ROOT
  ? path.resolve(os.tmpdir(), 'lingua-coach-data')
  : path.resolve(process.cwd(), 'data');
const PROFILE_FILE = path.resolve(DATA_DIR, 'learner-profile.json');

const EMPTY_PROFILE: LearnerProfileState = {
  sessions: [],
  learnedVocabulary: [],
  completedDrills: [],
  recurringDifficulties: [],
};

function ensureStoragePath(): void {
  if (!PROFILE_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path configuration.');
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadLearnerProfile(): LearnerProfileState {
  try {
    ensureStoragePath();
    if (!fs.existsSync(PROFILE_FILE)) {
      return { ...EMPTY_PROFILE };
    }
    const raw = fs.readFileSync(PROFILE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LearnerProfileState>;
    return {
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      learnedVocabulary: Array.isArray(parsed.learnedVocabulary)
        ? parsed.learnedVocabulary
        : [],
      completedDrills: Array.isArray(parsed.completedDrills)
        ? parsed.completedDrills
        : [],
      recurringDifficulties: Array.isArray(parsed.recurringDifficulties)
        ? parsed.recurringDifficulties
        : [],
    };
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export function saveLearnerProfile(profile: LearnerProfileState): LearnerProfileState {
  const sanitized: LearnerProfileState = {
    sessions: Array.isArray(profile.sessions) ? profile.sessions.slice(0, 50) : [],
    learnedVocabulary: Array.isArray(profile.learnedVocabulary)
      ? profile.learnedVocabulary.slice(0, 200)
      : [],
    completedDrills: Array.isArray(profile.completedDrills)
      ? profile.completedDrills.slice(0, 150)
      : [],
    recurringDifficulties: Array.isArray(profile.recurringDifficulties)
      ? profile.recurringDifficulties.slice(0, 50)
      : [],
  };
  try {
    ensureStoragePath();
    fs.writeFileSync(PROFILE_FILE, JSON.stringify(sanitized, null, 2), 'utf-8');
  } catch {
    // Non-fatal on ephemeral/read-only runtimes; client also persists to localStorage
  }
  return sanitized;
}

export function clearLearnerProfile(): LearnerProfileState {
  try {
    ensureStoragePath();
    fs.writeFileSync(PROFILE_FILE, JSON.stringify(EMPTY_PROFILE, null, 2), 'utf-8');
  } catch {
    // Non-fatal
  }
  return { ...EMPTY_PROFILE };
}
