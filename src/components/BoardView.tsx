import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { getSafeHref } from '../shared/analysis.ts';
import {
  APPLICATION_COLUMNS,
  COLUMN_LABELS,
  type ApplicationColumn,
  type ApplicationRecord,
} from '../shared/types.ts';
import { formatFrenchDate } from '../lib/api.ts';

interface BoardViewProps {
  applications: ApplicationRecord[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onMove: (id: string, colonne: ApplicationColumn) => Promise<void>;
  onUpdateNotes: (id: string, notes: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onGoAnalyze: () => void;
}

export function BoardView({
  applications,
  loading,
  error,
  onRetry,
  onMove,
  onUpdateNotes,
  onDelete,
  onGoAnalyze,
}: BoardViewProps) {
  const [search, setSearch] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<ApplicationColumn | null>(null);
  const [selected, setSelected] = useState<ApplicationRecord | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return applications;
    return applications.filter(
      (app) =>
        app.titre.toLowerCase().includes(q) ||
        app.entreprise.toLowerCase().includes(q) ||
        (app.lieu || '').toLowerCase().includes(q)
    );
  }, [applications, search]);

  function openDetail(app: ApplicationRecord) {
    setSelected(app);
    setNotesDraft(app.notes);
    setConfirmDeleteId(null);
    setActionError(null);
  }

  async function handleMove(id: string, colonne: ApplicationColumn) {
    setActionError(null);
    try {
      await onMove(id, colonne);
      if (selected && selected.id === id) {
        setSelected({ ...selected, colonne });
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Impossible de déplacer la candidature.'
      );
    }
  }

  async function handleSaveNotes() {
    if (!selected) return;
    setSavingNotes(true);
    setActionError(null);
    try {
      await onUpdateNotes(selected.id, notesDraft);
      setSelected({ ...selected, notes: notesDraft });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Impossible d'enregistrer les notes."
      );
    } finally {
      setSavingNotes(false);
    }
  }

  async function handleDelete(id: string) {
    setActionError(null);
    try {
      await onDelete(id);
      if (selected && selected.id === id) setSelected(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Impossible de supprimer cette fiche.'
      );
    }
  }

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Chargement du tableau">
        <div className="h-10 w-72 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {APPLICATION_COLUMNS.map((col) => (
            <div
              key={col}
              className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-20 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
              <div className="h-20 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <h2 className="text-base font-semibold text-red-800 dark:text-red-200">
            Impossible de charger le tableau de suivi
          </h2>
          <p className="text-sm text-red-700 dark:text-red-300 mt-1">{error}</p>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-2 text-sm font-medium rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-red-800 dark:text-red-200 hover:bg-red-50 dark:hover:bg-red-950 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer par poste, entreprise ou lieu…"
            aria-label="Filtrer les candidatures"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
          {filtered.length} candidature{filtered.length > 1 ? 's' : ''}
          {applications.length !== filtered.length
            ? ` sur ${applications.length}`
            : ''}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300"
        >
          {actionError}
        </div>
      )}

      {applications.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Aucune candidature pour le moment
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Analysez une première offre de stage ou d’emploi pour vérifier la correspondance
            avec votre CV et l’ajouter ici après confirmation.
          </p>
          <button
            type="button"
            onClick={onGoAnalyze}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Analyser une première offre</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 items-start">
          {APPLICATION_COLUMNS.map((col, colIndex) => {
            const items = filtered.filter((a) => a.colonne === col);
            const isTarget = dropTarget === col;
            return (
              <section
                key={col}
                aria-label={COLUMN_LABELS[col]}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTarget(col);
                }}
                onDragLeave={() => {
                  if (dropTarget === col) setDropTarget(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTarget(null);
                  const id = e.dataTransfer.getData('text/plain') || draggingId;
                  setDraggingId(null);
                  if (id) {
                    const existing = applications.find((a) => a.id === id);
                    if (existing && existing.colonne !== col) {
                      void handleMove(id, col);
                    }
                  }
                }}
                className={`rounded-xl border min-h-[240px] flex flex-col ${
                  isTarget
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/50'
                }`}
              >
                <div className="flex items-center justify-between px-3.5 py-3 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {COLUMN_LABELS[col]}
                  </h2>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {items.length}
                  </span>
                </div>

                <div className="p-2.5 space-y-2.5 flex-1">
                  {items.length === 0 ? (
                    <p className="text-xs text-slate-400 dark:text-slate-500 px-1.5 py-4 text-center">
                      Vide
                    </p>
                  ) : (
                    items.map((app) => (
                      <article
                        key={app.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggingId(app.id);
                          e.dataTransfer.setData('text/plain', app.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDropTarget(null);
                        }}
                        className={`rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2.5 hover:border-slate-300 dark:hover:border-slate-700 ${
                          draggingId === app.id ? 'opacity-60' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => openDetail(app)}
                          className="text-left w-full group cursor-pointer"
                        >
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 leading-snug">
                            {app.titre}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                            {app.entreprise}
                            {app.lieu ? ` · ${app.lieu}` : ''}
                          </p>
                        </button>

                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>
                            {app.score !== null ? `Score ${app.score}/100` : 'Score —'}
                          </span>
                          <span>
                            {app.dateLimite ? app.dateLimite : formatFrenchDate(app.createdAt)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <label className="sr-only" htmlFor={`col-${app.id}`}>
                            Déplacer {app.titre}
                          </label>
                          <select
                            id={`col-${app.id}`}
                            value={app.colonne}
                            onChange={(e) =>
                              void handleMove(app.id, e.target.value as ApplicationColumn)
                            }
                            className="text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 px-1.5 py-1 flex-1 min-w-0"
                          >
                            {APPLICATION_COLUMNS.map((c) => (
                              <option key={c} value={c}>
                                {COLUMN_LABELS[c]}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center shrink-0">
                            <button
                              type="button"
                              disabled={colIndex === 0}
                              aria-label="Déplacer vers la colonne précédente"
                              onClick={() =>
                                void handleMove(app.id, APPLICATION_COLUMNS[colIndex - 1])
                              }
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={colIndex === APPLICATION_COLUMNS.length - 1}
                              aria-label="Déplacer vers la colonne suivante"
                              onClick={() =>
                                void handleMove(app.id, APPLICATION_COLUMNS[colIndex + 1])
                              }
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Detail panel */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 h-full border-l border-slate-200 dark:border-slate-800 p-6 overflow-y-auto flex flex-col gap-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="detail-title"
                  className="text-lg font-semibold text-slate-900 dark:text-slate-100"
                >
                  {selected.titre}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  {selected.entreprise}
                  {selected.lieu ? ` · ${selected.lieu}` : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label="Fermer le panneau"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 py-4 border-y border-slate-200 dark:border-slate-800 text-sm">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Score vérifié</p>
                <p className="font-mono font-semibold tabular-nums mt-0.5">
                  {selected.score !== null ? `${selected.score} / 100` : 'Non évalué'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Date limite</p>
                <p className="font-medium mt-0.5">
                  {selected.dateLimite ?? 'Non renseignée'}
                </p>
              </div>
            </div>

            {getSafeHref(selected.sourceUrl) && (
              <a
                href={getSafeHref(selected.sourceUrl) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-sm text-blue-700 dark:text-blue-400 hover:underline"
              >
                <span>Ouvrir le lien d’origine</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="detail-colonne"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Statut de suivi
              </label>
              <select
                id="detail-colonne"
                value={selected.colonne}
                onChange={(e) =>
                  void handleMove(selected.id, e.target.value as ApplicationColumn)
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {APPLICATION_COLUMNS.map((c) => (
                  <option key={c} value={c}>
                    {COLUMN_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 flex-1">
              <label
                htmlFor="detail-notes"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Notes personnelles
              </label>
              <textarea
                id="detail-notes"
                rows={6}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Points à préparer pour l’entretien, relances, contacts…"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={savingNotes}
                onClick={() => void handleSaveNotes()}
                className="mt-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-60 cursor-pointer"
              >
                {savingNotes ? 'Enregistrement…' : 'Enregistrer les notes'}
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              {confirmDeleteId === selected.id ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-red-700 dark:text-red-300">
                    Supprimer définitivement ?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(selected.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                    >
                      Confirmer
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(selected.id)}
                  className="inline-flex items-center gap-2 text-sm text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Supprimer cette candidature</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
