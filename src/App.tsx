import { useCallback, useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { HistoryView } from './components/HistoryView.tsx';
import { LiveSessionStudio } from './components/LiveSessionStudio.tsx';
import { PronunciationTrainer } from './components/PronunciationTrainer.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import type {
  CompletedDrill,
  LearnerProfileState,
  SessionConfig,
  SessionReport,
  VocabularyItem,
} from './types.ts';

type AppView = 'live' | 'pronunciation' | 'reports' | 'history';

const STORAGE_PROFILE_KEY = 'lingua_coach_profile_v1';
const STORAGE_CONFIG_KEY = 'lingua_coach_config_v1';
const STORAGE_THEME_KEY = 'lingua_coach_theme_v1';

const DEFAULT_CONFIG: SessionConfig = {
  targetLanguage: 'en-US',
  explanationLanguage: 'pt',
  level: 'intermediate',
  learningMode: 'private_tutor',
  correctionTiming: 'after_sentence',
  voiceName: 'Zephyr',
};

const EMPTY_PROFILE: LearnerProfileState = {
  sessions: [],
  learnedVocabulary: [],
  completedDrills: [],
  recurringDifficulties: [],
};

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('live');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [config, setConfig] = useState<SessionConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CONFIG_KEY);
      return saved ? { ...DEFAULT_CONFIG, ...JSON.parse(saved) } : DEFAULT_CONFIG;
    } catch {
      return DEFAULT_CONFIG;
    }
  });

  const [profile, setProfile] = useState<LearnerProfileState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PROFILE_KEY);
      return saved ? { ...EMPTY_PROFILE, ...JSON.parse(saved) } : EMPTY_PROFILE;
    } catch {
      return EMPTY_PROFILE;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // ignore
    }
  }, [config]);

  useEffect(() => {
    fetch('/api/history')
      .then((res) => (res.ok ? res.json() : null))
      .then((serverProfile: LearnerProfileState | null) => {
        if (!serverProfile) return;
        setProfile((local) => {
          const merged: LearnerProfileState =
            (serverProfile.sessions?.length || 0) >= (local.sessions?.length || 0)
              ? serverProfile
              : local;
          try {
            localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(merged));
          } catch {
            // ignore
          }
          return merged;
        });
      })
      .catch(() => {
        // Fallback to localStorage seamlessly
      });
  }, []);

  const persistProfile = useCallback((next: LearnerProfileState) => {
    setProfile(next);
    try {
      localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    void fetch('/api/history/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    }).catch(() => {
      // ignore
    });
  }, []);

  const handleSaveVocabulary = useCallback((items: VocabularyItem[]) => {
    if (items.length === 0) return;
    setProfile((prev) => {
      const existingTerms = new Set(
        prev.learnedVocabulary.map((v) => v.term.toLowerCase())
      );
      const fresh = items.filter(
        (i) => !existingTerms.has(i.term.toLowerCase())
      );
      if (fresh.length === 0) return prev;
      const next: LearnerProfileState = {
        ...prev,
        learnedVocabulary: [...fresh, ...prev.learnedVocabulary].slice(0, 200),
      };
      try {
        localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      void fetch('/api/history/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      }).catch(() => {
        // ignore
      });
      return next;
    });
  }, []);

  const handleSessionCompleted = useCallback((report: SessionReport) => {
    setProfile((prev) => {
      const diffMap = new Map(
        prev.recurringDifficulties.map((d) => [
          `${d.category}:${d.pattern.toLowerCase()}`,
          { ...d },
        ])
      );

      for (const freq of report.frequentErrors) {
        const key = `${freq.category}:${freq.pattern.toLowerCase()}`;
        const existing = diffMap.get(key);
        if (existing) {
          existing.occurrences += Math.max(1, freq.count);
          existing.lastSeen = report.createdAt;
        } else {
          diffMap.set(key, {
            pattern: freq.pattern,
            category: freq.category,
            occurrences: Math.max(1, freq.count),
            lastSeen: report.createdAt,
          });
        }
      }

      const nextDiffs = Array.from(diffMap.values())
        .sort((a, b) => b.occurrences - a.occurrences)
        .slice(0, 40);

      const next: LearnerProfileState = {
        ...prev,
        sessions: [report, ...prev.sessions].slice(0, 50),
        recurringDifficulties: nextDiffs,
      };

      try {
        localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      void fetch('/api/history/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      }).catch(() => {
        // ignore
      });
      return next;
    });

    setSelectedReportId(report.id);
    setActiveView('reports');
  }, []);

  const handleDrillCompleted = useCallback((drill: CompletedDrill) => {
    setProfile((prev) => {
      const next: LearnerProfileState = {
        ...prev,
        completedDrills: [drill, ...prev.completedDrills].slice(0, 150),
      };
      try {
        localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      void fetch('/api/history/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      }).catch(() => {
        // ignore
      });
      return next;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    persistProfile(EMPTY_PROFILE);
    void fetch('/api/history', { method: 'DELETE' }).catch(() => {
      // ignore
    });
    setSelectedReportId(null);
  }, [persistProfile]);

  const navItems: { id: AppView; label: string }[] = [
    { id: 'live', label: 'Sessão ao Vivo' },
    { id: 'pronunciation', label: 'Pronúncia' },
    { id: 'reports', label: 'Relatórios' },
    { id: 'history', label: 'Histórico' },
  ];

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[#F7F8FA] text-[#111827] dark:bg-[#0B0F17] dark:text-[#F3F4F6]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924]">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-4 py-3.5 sm:gap-8 sm:px-6 sm:py-4">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveView('live')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Lingua Coach AI
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-blue-600 text-slate-900 dark:border-blue-400 dark:text-slate-100'
                      : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() =>
                setActiveView(
                  activeView === 'live' ? 'pronunciation' : 'live'
                )
              }
              className="min-h-[38px] rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 sm:px-4 whitespace-nowrap shrink-0"
            >
              {activeView === 'live' ? 'Treinar Pronúncia' : 'Praticar Agora'}
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          aria-label="Navegação móvel"
          className="flex items-center justify-between gap-2 overflow-x-auto border-t border-slate-100 px-4 py-1 md:hidden dark:border-slate-800"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`min-h-[40px] border-b-2 px-2 py-2 text-xs font-medium whitespace-nowrap shrink-0 ${
                activeView === item.id
                  ? 'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-4 sm:px-6 sm:py-6">
        {activeView === 'live' && (
          <LiveSessionStudio
            config={config}
            onConfigChange={setConfig}
            profile={profile}
            onSaveVocabulary={handleSaveVocabulary}
            onSessionCompleted={handleSessionCompleted}
          />
        )}

        {activeView === 'pronunciation' && (
          <PronunciationTrainer
            config={config}
            onConfigChange={setConfig}
            profile={profile}
            onDrillCompleted={handleDrillCompleted}
          />
        )}

        {activeView === 'reports' && (
          <ReportsView
            sessions={profile.sessions}
            selectedSessionId={selectedReportId}
            onSelectSession={setSelectedReportId}
            config={config}
            onGoToLive={() => setActiveView('live')}
          />
        )}

        {activeView === 'history' && (
          <HistoryView
            profile={profile}
            config={config}
            onOpenReport={(id) => {
              setSelectedReportId(id);
              setActiveView('reports');
            }}
            onClearHistory={handleClearHistory}
          />
        )}
      </main>

      {/* Quiet Footer with Theme Switch */}
      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924]">
        <div className="mx-auto flex max-w-[1320px] flex-col items-start justify-between gap-3 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:gap-4 sm:px-6 dark:text-slate-400">
          <p>
            Lingua Coach AI · Português e Inglês com variantes regionais · Pontuações educativas
          </p>
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {darkMode ? (
              <>
                <Sun className="h-3.5 w-3.5" />
                <span>Modo Claro</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" />
                <span>Modo Escuro</span>
              </>
            )}
          </button>
        </div>
      </footer>
    </div>
  );
}
