import { useState } from 'react';
import { Eye, Trash2, AlertTriangle } from 'lucide-react';
import { ApiError, formatFrenchDate } from '../lib/api.ts';
import type { JobAnalysisRecord } from '../shared/types.ts';

interface MemoryViewProps {
  history: JobAnalysisRecord[];
  quota: { used: number; limit: number; remaining: number; date: string };
  onOpenAnalysis: (analysis: JobAnalysisRecord) => void;
  onDeleteAnalysis: (id: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}

export function MemoryView({
  history,
  quota,
  onOpenAnalysis,
  onDeleteAnalysis,
  onClearHistory,
  onDeleteAccount,
}: MemoryViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmAccount, setConfirmAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runAction(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Action impossible pour le moment.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Quota */}
      <div className="grid grid-cols-1 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Quota quotidien d’analyses
          </h2>
          <p className="text-3xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50">
            {quota.used}
            <span className="text-lg font-normal text-slate-500 dark:text-slate-400">
              {' '}
              / {quota.limit}
            </span>
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {quota.remaining} analyse{quota.remaining > 1 ? 's' : ''} restante
            {quota.remaining > 1 ? 's' : ''} pour aujourd’hui ({quota.date}).
          </p>
        </section>

      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Analysis history */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Historique des analyses ({history.length})
          </h2>
          {history.length > 0 &&
            (confirmClear ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-red-700 dark:text-red-300">
                  Tout effacer ?
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      await onClearHistory();
                      setConfirmClear(false);
                    })
                  }
                  className="px-3 py-1 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                >
                  Confirmer
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 hover:underline self-start sm:self-auto cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Effacer tout l’historique</span>
              </button>
            ))}
        </div>

        {history.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Aucune analyse enregistrée dans votre mémoire pour le moment.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/50">
                <tr>
                  <th className="py-3 px-6 font-medium">Offre</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium text-right">Score</th>
                  <th className="py-3 px-6 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-3 px-6">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {item.titre ?? 'Intitulé non renseigné'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.entreprise ?? 'Entreprise non renseignée'}
                        {item.lieu ? ` · ${item.lieu}` : ''}
                        {item.addedApplicationId ? ' · Ajoutée au tableau' : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {formatFrenchDate(item.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-medium tabular-nums whitespace-nowrap">
                      {item.scoreDetail.score}/100
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onOpenAnalysis(item)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Ouvrir</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(() => onDeleteAnalysis(item.id))
                          }
                          aria-label={`Supprimer l'analyse ${item.titre ?? ''}`}
                          className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Supprimer</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Account deletion */}
      <section className="rounded-xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-red-700 dark:text-red-300">
            Supprimer mon compte et toutes mes données
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Efface immédiatement votre profil, votre CV, vos préférences, votre historique
            et toutes vos fiches Kanban.
          </p>
        </div>
        {confirmAccount ? (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmAccount(false)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(onDeleteAccount)}
              className="px-3 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
            >
              Confirmer la suppression
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmAccount(true)}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Supprimer le compte
          </button>
        )}
      </section>
    </div>
  );
}
