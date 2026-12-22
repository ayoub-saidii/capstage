import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import { getSafeHref } from '../shared/analysis.ts';
import {
  APPLICATION_COLUMNS,
  COLUMN_LABELS,
  type ApplicationColumn,
  type ApplicationRecord,
  type JobAnalysisRecord,
  type ProposedToolCall,
  type ResumeRecord,
} from '../shared/types.ts';

interface AnalyzeViewProps {
  resume: ResumeRecord | null;
  quota: { used: number; limit: number; remaining: number; date: string };
  initialAnalysis: JobAnalysisRecord | null;
  onAnalysisCreated: (
    analysis: JobAnalysisRecord,
    quota: { used: number; limit: number; remaining: number; date: string }
  ) => void;
  onApplicationAdded: (application: ApplicationRecord, analysisId: string) => void;
  onGoResume: () => void;
  onGoBoard: () => void;
}

export function AnalyzeView({
  resume,
  quota,
  initialAnalysis,
  onAnalysisCreated,
  onApplicationAdded,
  onGoResume,
  onGoBoard,
}: AnalyzeViewProps) {
  const [inputMode, setInputMode] = useState<'paste' | 'url'>('paste');
  const [urlInput, setUrlInput] = useState('');
  const [jobText, setJobText] = useState('');
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<JobAnalysisRecord | null>(initialAnalysis);

  // Agent tool calling confirmation state
  const [proposing, setProposing] = useState(false);
  const [proposal, setProposal] = useState<ProposedToolCall | null>(null);
  const [confirmTitle, setConfirmTitle] = useState('');
  const [confirmCompany, setConfirmCompany] = useState('');
  const [confirmLocation, setConfirmLocation] = useState('');
  const [confirmDeadline, setConfirmDeadline] = useState('');
  const [confirmNotes, setConfirmNotes] = useState('');
  const [confirmColumn, setConfirmColumn] = useState<ApplicationColumn>('a_postuler');
  const [confirming, setConfirming] = useState(false);
  const [toolError, setToolError] = useState<string | null>(null);
  const [addedSuccess, setAddedSuccess] = useState<ApplicationRecord | null>(null);

  async function handleFetchUrl() {
    setError(null);
    setFetchingUrl(true);
    try {
      const res = await apiRequest<{ finalUrl: string; text: string }>(
        '/api/jobs/fetch-url',
        {
          method: 'POST',
          body: JSON.stringify({ url: urlInput.trim() }),
        }
      );
      setJobText(res.text);
      setSourceUrl(res.finalUrl);
      setInputMode('paste');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Lien inaccessible. Collez le texte de l’offre directement.'
      );
    } finally {
      setFetchingUrl(false);
    }
  }

  async function handleAnalyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setToolError(null);
    setProposal(null);
    setAddedSuccess(null);
    setAnalyzing(true);
    try {
      const res = await apiRequest<{
        analysis: JobAnalysisRecord;
        quota: { used: number; limit: number; remaining: number; date: string };
      }>('/api/analyze', {
        method: 'POST',
        body: JSON.stringify({
          jobText,
          sourceUrl: sourceUrl || (urlInput.trim() ? urlInput.trim() : null),
        }),
      });
      setAnalysis(res.analysis);
      onAnalysisCreated(res.analysis, res.quota);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Échec lors de l'analyse de l'offre."
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleProposeAdd() {
    if (!analysis) return;
    setToolError(null);
    setAddedSuccess(null);
    setProposing(true);
    try {
      const res = await apiRequest<{ proposal: ProposedToolCall }>(
        '/api/agent/propose-add',
        {
          method: 'POST',
          body: JSON.stringify({ analysisId: analysis.id }),
        }
      );
      setProposal(res.proposal);
      setConfirmTitle(res.proposal.arguments.titre);
      setConfirmCompany(res.proposal.arguments.entreprise);
      setConfirmLocation(res.proposal.arguments.lieu ?? '');
      setConfirmDeadline(res.proposal.arguments.dateLimite ?? '');
      setConfirmNotes(res.proposal.arguments.notes);
      setConfirmColumn(res.proposal.arguments.colonne);
    } catch (err) {
      setToolError(
        err instanceof ApiError
          ? err.message
          : "Impossible de préparer la proposition de l'agent."
      );
    } finally {
      setProposing(false);
    }
  }

  async function handleConfirmAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!analysis) return;
    setToolError(null);
    setConfirming(true);
    try {
      const res = await apiRequest<{ application: ApplicationRecord }>(
        '/api/agent/confirm-add',
        {
          method: 'POST',
          body: JSON.stringify({
            analysisId: analysis.id,
            titre: confirmTitle,
            entreprise: confirmCompany,
            lieu: confirmLocation.trim() || null,
            dateLimite: confirmDeadline.trim() || null,
            colonne: confirmColumn,
            notes: confirmNotes,
          }),
        }
      );
      setAddedSuccess(res.application);
      setProposal(null);
      setAnalysis({ ...analysis, addedApplicationId: res.application.id });
      onApplicationAdded(res.application, analysis.id);
    } catch (err) {
      setToolError(
        err instanceof ApiError ? err.message : "Échec de l'ajout au tableau."
      );
    } finally {
      setConfirming(false);
    }
  }

  if (!resume) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Enregistrez d’abord votre CV
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          L’agent compare chaque compétence exigée avec le texte réel de votre CV et vérifie
          les citations exactes mot pour mot.
        </p>
        <button
          type="button"
          onClick={onGoResume}
          className="px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white cursor-pointer"
        >
          Importer mon CV
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Input Panel */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start">
            <button
              type="button"
              onClick={() => {
                setInputMode('paste');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                inputMode === 'paste'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Coller le texte
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode('url');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                inputMode === 'url'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Importer par lien
            </button>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            CV actif : {resume.fileName} · Quota du jour : {quota.remaining} / {quota.limit}{' '}
            restante{quota.remaining > 1 ? 's' : ''}
          </div>
        </div>

        {inputMode === 'url' ? (
          <div className="space-y-3">
            <label
              htmlFor="job-url-input"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Lien de l’offre (http:// ou https://)
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Link2
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="job-url-input"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://entreprise.fr/carrieres/stage-developpeur"
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <button
                type="button"
                disabled={fetchingUrl || !urlInput.trim()}
                onClick={() => void handleFetchUrl()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {fetchingUrl ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Lecture sécurisée…</span>
                  </>
                ) : (
                  <span>Récupérer le texte</span>
                )}
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Les adresses locales, privées et redirections non autorisées sont bloquées côté
              serveur. Seul le texte brut est extrait.
            </p>
          </div>
        ) : (
          <form onSubmit={handleAnalyze} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="job-text-input"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Texte complet de l’offre
              </label>
              <textarea
                id="job-text-input"
                rows={7}
                required
                value={jobText}
                onChange={(e) => setJobText(e.target.value)}
                placeholder="Collez ici l’intitulé, l’entreprise, les missions et les compétences demandées…"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 leading-relaxed"
              />
              {sourceUrl && (
                <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span>Source importée : {sourceUrl}</span>
                  <button
                    type="button"
                    onClick={() => setSourceUrl(null)}
                    className="underline hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Retirer
                  </button>
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Le CV et l’offre sont traités strictement comme des données passives.
              </span>
              <button
                type="submit"
                disabled={analyzing || jobText.trim().length < 40 || quota.remaining <= 0}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Analyse et vérification…</span>
                  </>
                ) : (
                  <span>Analyser l’offre</span>
                )}
              </button>
            </div>
          </form>
        )}

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Loading skeleton during AI analysis */}
      {analyzing && (
        <div
          aria-busy="true"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <div className="h-6 w-64 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="h-14 rounded bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-14 rounded bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-14 rounded bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-14 rounded bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
          </div>
          <div className="h-36 rounded bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
        </div>
      )}

      {/* Results */}
      {analysis && !analyzing && (
        <div className="space-y-6">
          {/* Structured summary & deterministic score */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
              <div className="space-y-2">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {analysis.titre ?? 'Intitulé non renseigné'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {analysis.entreprise ?? 'Entreprise non renseignée'} ·{' '}
                  {analysis.lieu ?? 'Lieu non renseigné'} · Date limite :{' '}
                  {analysis.dateLimite ?? 'Non renseignée'}
                </p>
                {getSafeHref(analysis.sourceUrl) && (
                  <a
                    href={getSafeHref(analysis.sourceUrl) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    <span>Consulter l’offre d’origine</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <div className="md:text-right shrink-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Score calculé par le code
                </p>
                <p className="text-4xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                  {analysis.scoreDetail.score}
                  <span className="text-lg font-normal text-slate-500 dark:text-slate-400">
                    /100
                  </span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-5 border-t border-slate-200 dark:border-slate-800 text-sm">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Compétences requises (70 %)
                </p>
                <p className="font-mono tabular-nums font-medium mt-1">
                  {analysis.scoreDetail.requiredMatched} présentes ·{' '}
                  {analysis.scoreDetail.requiredPartial} part. /{' '}
                  {analysis.scoreDetail.requiredTotal}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Compétences souhaitées (30 %)
                </p>
                <p className="font-mono tabular-nums font-medium mt-1">
                  {analysis.scoreDetail.preferredMatched} présentes ·{' '}
                  {analysis.scoreDetail.preferredPartial} part. /{' '}
                  {analysis.scoreDetail.preferredTotal}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Mots-clés manquants
                </p>
                <p className="font-mono tabular-nums font-medium mt-1">
                  {analysis.motsClesManquants.length}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Citations rejetées
                </p>
                <p className="font-mono tabular-nums font-medium mt-1">
                  {analysis.scoreDetail.unverifiedCitationsCount}
                </p>
              </div>
            </div>

            {analysis.scoreDetail.unverifiedCitationsCount > 0 && (
              <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {analysis.scoreDetail.unverifiedCitationsCount} citation(s) proposée(s) par
                  l’IA n’ont pas été retrouvées mot pour mot dans votre CV et ont été
                  automatiquement reclassées en « Manquante ».
                </span>
              </div>
            )}
          </section>

          {/* Verified skill comparison table */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Comparaison des compétences vérifiée sur le CV
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/50">
                  <tr>
                    <th className="py-3 px-6 font-medium">Compétence</th>
                    <th className="py-3 px-4 font-medium">Type</th>
                    <th className="py-3 px-4 font-medium">Statut vérifié</th>
                    <th className="py-3 px-6 font-medium">Preuve exacte dans le CV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {analysis.comparaison.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 px-6 text-center text-slate-500 dark:text-slate-400"
                      >
                        Aucune compétence détectée dans cette offre.
                      </td>
                    </tr>
                  ) : (
                    analysis.comparaison.map((row, idx) => (
                      <tr key={`${row.competence}-${idx}`} className="align-top">
                        <td className="py-3.5 px-6 font-medium text-slate-900 dark:text-slate-100">
                          {row.competence}
                          <p className="text-xs font-normal text-slate-500 dark:text-slate-400 mt-1">
                            {row.explication}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.importance === 'requise' ? 'Requise' : 'Souhaitée'}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {row.statutVerifie === 'presente' && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-4 h-4" />
                              Présente
                            </span>
                          )}
                          {row.statutVerifie === 'partielle' && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                              <AlertTriangle className="w-4 h-4" />
                              Partielle
                            </span>
                          )}
                          {row.statutVerifie === 'manquante' && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                              <XCircle className="w-4 h-4" />
                              Manquante
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-6 text-xs text-slate-600 dark:text-slate-300 max-w-md">
                          {row.citationVerifiee && row.citationCv ? (
                            <blockquote className="font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md px-2.5 py-1.5 text-slate-800 dark:text-slate-200">
                              « {row.citationCv} »
                            </blockquote>
                          ) : row.noteVerification ? (
                            <span className="text-amber-700 dark:text-amber-300">
                              {row.noteVerification}
                            </span>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">
                              Absente du CV
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Missing keywords & Cover letter outline */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Mots-clés manquants
              </h3>
              {analysis.motsClesManquants.length === 0 ? (
                <p className="text-sm text-emerald-700 dark:text-emerald-400">
                  Aucun mot-clé manquant détecté sur la base de votre CV vérifié.
                </p>
              ) : (
                <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
                  {analysis.motsClesManquants.map((kw) => (
                    <li key={kw}>{kw}</li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                Ajoutez uniquement les compétences que vous maîtrisez réellement.
              </p>
            </section>

            <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Plan de lettre de motivation
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Basé uniquement sur vos compétences vérifiées
                </span>
              </div>
              <div className="space-y-4">
                {analysis.planLettre.map((part, idx) => (
                  <div
                    key={`${part.section}-${idx}`}
                    className="pb-4 border-b border-slate-100 dark:border-slate-800 last:border-b-0 last:pb-0 space-y-1.5"
                  >
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {idx + 1}. {part.section}
                    </h4>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-slate-600 dark:text-slate-300">
                      {part.points.map((pt, pIdx) => (
                        <li key={pIdx}>{pt}</li>
                      ))}
                    </ul>
                    {part.competencesAppuyees.length > 0 && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                        Preuves vérifiées : {part.competencesAppuyees.join(' · ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Agent Tool-Calling Confirmation Section */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Ajouter au tableau de suivi
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  L’agent prépare un appel d’outil vérifié ; rien n’est enregistré sans votre
                  confirmation.
                </p>
              </div>
              {!proposal && !addedSuccess && !analysis.addedApplicationId && (
                <button
                  type="button"
                  disabled={proposing}
                  onClick={() => void handleProposeAdd()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {proposing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Préparation de l’action…</span>
                    </>
                  ) : (
                    <span>Préparer l’ajout au tableau</span>
                  )}
                </button>
              )}
              {(addedSuccess || analysis.addedApplicationId) && (
                <button
                  type="button"
                  onClick={onGoBoard}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Voir dans le tableau
                </button>
              )}
            </div>

            {addedSuccess && (
              <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-sm text-emerald-800 dark:text-emerald-200">
                Candidature ajoutée dans la colonne « {COLUMN_LABELS[addedSuccess.colonne]} » :{' '}
                <strong>{addedSuccess.titre}</strong> chez {addedSuccess.entreprise}.
              </div>
            )}

            {toolError && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300"
              >
                {toolError}
              </div>
            )}

            {proposal && (
              <form
                onSubmit={handleConfirmAdd}
                className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800"
              >
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Outil proposé : {proposal.name}
                </div>

                {proposal.isDuplicate && proposal.duplicateReason && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-800 dark:text-amber-200 flex items-start gap-2.5"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{proposal.duplicateReason}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="confirm-title"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Titre du poste
                    </label>
                    <input
                      id="confirm-title"
                      type="text"
                      required
                      value={confirmTitle}
                      onChange={(e) => setConfirmTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="confirm-company"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Entreprise
                    </label>
                    <input
                      id="confirm-company"
                      type="text"
                      required
                      value={confirmCompany}
                      onChange={(e) => setConfirmCompany(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="confirm-location"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Lieu
                    </label>
                    <input
                      id="confirm-location"
                      type="text"
                      value={confirmLocation}
                      onChange={(e) => setConfirmLocation(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="confirm-deadline"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Date limite
                    </label>
                    <input
                      id="confirm-deadline"
                      type="text"
                      value={confirmDeadline}
                      onChange={(e) => setConfirmDeadline(e.target.value)}
                      placeholder="Ex. 15 mai 2027"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="confirm-column"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Colonne cible
                    </label>
                    <select
                      id="confirm-column"
                      value={confirmColumn}
                      onChange={(e) => setConfirmColumn(e.target.value as ApplicationColumn)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {APPLICATION_COLUMNS.map((c) => (
                        <option key={c} value={c}>
                          {COLUMN_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="confirm-notes"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Notes initiales
                    </label>
                    <input
                      id="confirm-notes"
                      type="text"
                      value={confirmNotes}
                      onChange={(e) => setConfirmNotes(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setProposal(null)}
                    className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={confirming || proposal.isDuplicate}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    {confirming ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Ajout…</span>
                      </>
                    ) : (
                      <span>Confirmer l’ajout au tableau</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
