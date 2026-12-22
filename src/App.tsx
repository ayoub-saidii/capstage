import { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  History,
  KanbanSquare,
  LogOut,
  Menu,
  Moon,
  Plus,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { AnalyzeView } from './components/AnalyzeView.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { BoardView } from './components/BoardView.tsx';
import { MemoryView } from './components/MemoryView.tsx';
import { ResumeView } from './components/ResumeView.tsx';
import { ApiError, apiRequest, setSessionToken } from './lib/api.ts';
import type {
  ApplicationColumn,
  ApplicationRecord,
  JobAnalysisRecord,
  MemoryResponse,
  PublicUser,
  ResumeRecord,
  UserPreferences,
} from './shared/types.ts';

type ActiveTab = 'board' | 'analyze' | 'resume' | 'memory';

const TAB_LABELS: Record<ActiveTab, string> = {
  board: 'Tableau de suivi',
  analyze: 'Analyser une offre',
  resume: 'Mon CV & Préférences',
  memory: 'Mémoire & Historique',
};

const DEFAULT_PREFS: UserPreferences = {
  targetRole: '',
  contractType: 'stage',
  preferredLocations: '',
  coverLetterTone: 'professionnel',
};

const DEFAULT_QUOTA = {
  used: 0,
  limit: 15,
  remaining: 15,
  date: new Date().toISOString().slice(0, 10),
};

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('capstage_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('board');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [resume, setResume] = useState<ResumeRecord | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFS);
  const [history, setHistory] = useState<JobAnalysisRecord[]>([]);
  const [quota, setQuota] = useState(DEFAULT_QUOTA);
  const [selectedAnalysis, setSelectedAnalysis] = useState<JobAnalysisRecord | null>(null);

  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('capstage_theme', theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  const loadWorkspaceData = useCallback(async () => {
    setDataLoading(true);
    setDataError(null);
    try {
      const [memoryRes, appsRes] = await Promise.all([
        apiRequest<MemoryResponse>('/api/memory'),
        apiRequest<{ applications: ApplicationRecord[] }>('/api/applications'),
      ]);
      setUser(memoryRes.user);
      setResume(memoryRes.resume);
      setPreferences(memoryRes.preferences);
      setHistory(memoryRes.history);
      setQuota(memoryRes.quota);
      setApplications(appsRes.applications);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setSessionToken(null);
      } else {
        setDataError(
          err instanceof ApiError
            ? err.message
            : 'Erreur lors du chargement de votre espace.'
        );
      }
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{ user: PublicUser; quota: typeof DEFAULT_QUOTA }>(
          '/api/auth/me'
        );
        if (!active) return;
        setUser(res.user);
        setQuota(res.quota);
        await loadWorkspaceData();
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadWorkspaceData]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local sign-out
    }
    setSessionToken(null);
    setUser(null);
    setApplications([]);
    setResume(null);
    setHistory([]);
    setSelectedAnalysis(null);
    setActiveTab('board');
  }

  async function handleMoveApplication(id: string, colonne: ApplicationColumn) {
    const res = await apiRequest<{ application: ApplicationRecord }>(
      `/api/applications/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ colonne }),
      }
    );
    setApplications((prev) =>
      prev.map((a) => (a.id === id ? res.application : a))
    );
  }

  async function handleUpdateNotes(id: string, notes: string) {
    const res = await apiRequest<{ application: ApplicationRecord }>(
      `/api/applications/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ notes }),
      }
    );
    setApplications((prev) =>
      prev.map((a) => (a.id === id ? res.application : a))
    );
  }

  async function handleDeleteApplication(id: string) {
    await apiRequest(`/api/applications/${id}`, { method: 'DELETE' });
    setApplications((prev) => prev.filter((a) => a.id !== id));
  }

  async function handleDeleteAnalysis(id: string) {
    await apiRequest(`/api/history/${id}`, { method: 'DELETE' });
    setHistory((prev) => prev.filter((a) => a.id !== id));
    if (selectedAnalysis?.id === id) setSelectedAnalysis(null);
  }

  async function handleClearHistory() {
    await apiRequest('/api/history', { method: 'DELETE' });
    setHistory([]);
    setSelectedAnalysis(null);
  }

  async function handleDeleteAccount() {
    await apiRequest('/api/account', { method: 'DELETE' });
    setSessionToken(null);
    setUser(null);
    setApplications([]);
    setResume(null);
    setHistory([]);
    setSelectedAnalysis(null);
  }

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Chargement de votre espace CapStage…
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthenticated={(loggedUser) => {
          setUser(loggedUser);
          void loadWorkspaceData();
        }}
      />
    );
  }

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof KanbanSquare;
  }> = [
    { id: 'board', label: 'Tableau de suivi', icon: KanbanSquare },
    { id: 'analyze', label: 'Analyser une offre', icon: Sparkles },
    { id: 'resume', label: 'Mon CV & Préférences', icon: FileText },
    { id: 'memory', label: 'Mémoire & Historique', icon: History },
  ];

  const selectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            CapStage
          </span>
        </div>

        <nav aria-label="Navigation principale" className="flex-1 p-3 space-y-1">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectTab(id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="px-2">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
              {user.displayName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {user.email}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5" />
                  <span>Clair</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" />
                  <span>Sombre</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Se déconnecter"
              className="inline-flex items-center justify-center p-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/50 flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full border-r border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-lg font-bold tracking-tight">CapStage</span>
              <button
                type="button"
                aria-label="Fermer le menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectTab(id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                    activeTab === id
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={toggleTheme}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span>{theme === 'dark' ? 'Mode clair' : 'Mode sombre'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400"
              >
                <LogOut className="w-4 h-4" />
                <span>Se déconnecter</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 px-5 md:px-8 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base md:text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
              {TAB_LABELS[activeTab]}
            </h1>
          </div>

          {activeTab !== 'analyze' && (
            <button
              type="button"
              onClick={() => {
                setSelectedAnalysis(null);
                setActiveTab('analyze');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs md:text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Analyser une offre</span>
            </button>
          )}
        </header>

        <main className="flex-1 p-5 md:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'board' && (
            <BoardView
              applications={applications}
              loading={dataLoading}
              error={dataError}
              onRetry={() => void loadWorkspaceData()}
              onMove={handleMoveApplication}
              onUpdateNotes={handleUpdateNotes}
              onDelete={handleDeleteApplication}
              onGoAnalyze={() => {
                setSelectedAnalysis(null);
                setActiveTab('analyze');
              }}
            />
          )}

          {activeTab === 'analyze' && (
            <AnalyzeView
              key={selectedAnalysis?.id ?? 'new-analysis'}
              resume={resume}
              quota={quota}
              initialAnalysis={selectedAnalysis}
              onAnalysisCreated={(analysis, nextQuota) => {
                setHistory((prev) => [analysis, ...prev]);
                setQuota(nextQuota);
              }}
              onApplicationAdded={(application, analysisId) => {
                setApplications((prev) => [application, ...prev]);
                setHistory((prev) =>
                  prev.map((item) =>
                    item.id === analysisId
                      ? { ...item, addedApplicationId: application.id }
                      : item
                  )
                );
              }}
              onGoResume={() => setActiveTab('resume')}
              onGoBoard={() => setActiveTab('board')}
            />
          )}

          {activeTab === 'resume' && (
            <ResumeView
              resume={resume}
              preferences={preferences}
              onResumeSaved={(saved) => setResume(saved)}
              onResumeDeleted={() => setResume(null)}
              onPreferencesSaved={(saved) => setPreferences(saved)}
            />
          )}

          {activeTab === 'memory' && (
            <MemoryView
              history={history}
              quota={quota}
              onOpenAnalysis={(analysis) => {
                setSelectedAnalysis(analysis);
                setActiveTab('analyze');
              }}
              onDeleteAnalysis={handleDeleteAnalysis}
              onClearHistory={handleClearHistory}
              onDeleteAccount={handleDeleteAccount}
            />
          )}
        </main>
      </div>
    </div>
  );
}
