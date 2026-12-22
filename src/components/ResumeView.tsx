import { useRef, useState, type FormEvent } from 'react';
import { FileUp, Loader2, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  ApiError,
  apiRequest,
  fileToBase64,
  formatBytes,
  formatFrenchDate,
} from '../lib/api.ts';
import {
  MAX_FILE_SIZE_BYTES,
  type ResumeRecord,
  type UserPreferences,
} from '../shared/types.ts';

interface ResumeViewProps {
  resume: ResumeRecord | null;
  preferences: UserPreferences;
  onResumeSaved: (resume: ResumeRecord) => void;
  onResumeDeleted: () => void;
  onPreferencesSaved: (preferences: UserPreferences) => void;
}

export function ResumeView({
  resume,
  preferences,
  onResumeSaved,
  onResumeDeleted,
  onPreferencesSaved,
}: ResumeViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<'file' | 'text'>('file');
  const [textDraft, setTextDraft] = useState('');
  const [fileNameDraft, setFileNameDraft] = useState('mon-cv.txt');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [confirmDeleteCv, setConfirmDeleteCv] = useState(false);
  const [deletingCv, setDeletingCv] = useState(false);

  const [prefs, setPrefs] = useState<UserPreferences>(preferences);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);
  const [prefsError, setPrefsError] = useState<string | null>(null);

  async function handleFileSelected(file: File | null) {
    if (!file) return;
    setUploadError(null);
    setUploadSuccess(null);

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setUploadError(
        `Fichier trop volumineux (${formatBytes(file.size)}). Limite autorisée : 5 Mo.`
      );
      return;
    }

    setUploading(true);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await apiRequest<{ resume: ResumeRecord }>('/api/resume/upload', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          contentBase64,
        }),
      });
      onResumeSaved(res.resume);
      setUploadSuccess(`CV « ${res.resume.fileName} » enregistré et analysé.`);
    } catch (err) {
      setUploadError(
        err instanceof ApiError ? err.message : 'Impossible de lire ce fichier CV.'
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSaveText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUploadError(null);
    setUploadSuccess(null);
    setUploading(true);
    try {
      const res = await apiRequest<{ resume: ResumeRecord }>('/api/resume/text', {
        method: 'POST',
        body: JSON.stringify({
          fileName: fileNameDraft.trim() || 'mon-cv.txt',
          text: textDraft,
        }),
      });
      onResumeSaved(res.resume);
      setUploadSuccess('CV texte enregistré avec succès.');
      setTextDraft('');
    } catch (err) {
      setUploadError(
        err instanceof ApiError ? err.message : "Impossible d'enregistrer le CV."
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteCv() {
    setDeletingCv(true);
    setUploadError(null);
    setUploadSuccess(null);
    try {
      await apiRequest('/api/resume', { method: 'DELETE' });
      onResumeDeleted();
      setConfirmDeleteCv(false);
      setUploadSuccess('Votre CV a été supprimé de votre espace.');
    } catch (err) {
      setUploadError(
        err instanceof ApiError ? err.message : 'Suppression impossible.'
      );
    } finally {
      setDeletingCv(false);
    }
  }

  async function handleSavePrefs(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingPrefs(true);
    setPrefsMsg(null);
    setPrefsError(null);
    try {
      const res = await apiRequest<{ preferences: UserPreferences }>('/api/preferences', {
        method: 'PUT',
        body: JSON.stringify(prefs),
      });
      setPrefs(res.preferences);
      onPreferencesSaved(res.preferences);
      setPrefsMsg('Préférences enregistrées.');
    } catch (err) {
      setPrefsError(
        err instanceof ApiError
          ? err.message
          : "Impossible d'enregistrer les préférences."
      );
    } finally {
      setSavingPrefs(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Resume upload & preview */}
      <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Mon CV de référence
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              PDF, DOCX ou texte brut · 5 Mo maximum · Traité strictement comme une donnée.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start">
            <button
              type="button"
              onClick={() => setMode('file')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                mode === 'file'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Fichier
            </button>
            <button
              type="button"
              onClick={() => setMode('text')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                mode === 'text'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Texte collé
            </button>
          </div>
        </div>

        {mode === 'file' ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-8 text-center space-y-3">
            <FileUp
              className="w-7 h-7 mx-auto text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Importer un fichier PDF, DOCX ou TXT
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Taille maximale : 5 Mo. Le contenu texte est extrait côté serveur.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="sr-only"
              id="resume-file-input"
              onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-60 cursor-pointer"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Lecture du fichier…</span>
                </>
              ) : (
                <span>Choisir un fichier</span>
              )}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSaveText} className="space-y-4">
            <div>
              <label
                htmlFor="cv-filename"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Nom du document
              </label>
              <input
                id="cv-filename"
                type="text"
                value={fileNameDraft}
                onChange={(e) => setFileNameDraft(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label
                htmlFor="cv-text"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Contenu texte de votre CV
              </label>
              <textarea
                id="cv-text"
                rows={8}
                required
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                placeholder="Collez ici vos formations, compétences techniques, projets et expériences…"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={uploading || textDraft.trim().length < 40}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-60 cursor-pointer"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Enregistrement…</span>
                </>
              ) : (
                <span>Enregistrer le CV</span>
              )}
            </button>
          </form>
        )}

        {uploadError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{uploadError}</span>
          </div>
        )}

        {uploadSuccess && (
          <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{uploadSuccess}</span>
          </div>
        )}

        {/* Active CV preview */}
        {resume ? (
          <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {resume.fileName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatBytes(resume.sizeBytes)} · {resume.text.length} caractères · Mis à
                  jour le {formatFrenchDate(resume.uploadedAt)}
                </p>
              </div>
              {confirmDeleteCv ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCv(false)}
                    className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={deletingCv}
                    onClick={() => void handleDeleteCv()}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                  >
                    {deletingCv ? 'Suppression…' : 'Confirmer'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCv(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 hover:underline self-start sm:self-auto cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Supprimer le CV</span>
                </button>
              )}
            </div>

            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
              {resume.text}
            </pre>
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
            Aucun CV enregistré pour l’instant.
          </p>
        )}
      </section>

      {/* Right: Preferences */}
      <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Préférences de recherche
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Mémorisées pour adapter le ton des plans de lettre de motivation.
          </p>
        </div>

        <form onSubmit={handleSavePrefs} className="space-y-4">
          <div>
            <label
              htmlFor="pref-role"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Rôle ciblé
            </label>
            <input
              id="pref-role"
              type="text"
              value={prefs.targetRole}
              onChange={(e) => setPrefs({ ...prefs, targetRole: e.target.value })}
              placeholder="Ex. Développeur full-stack junior"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label
              htmlFor="pref-contract"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Type de contrat
            </label>
            <select
              id="pref-contract"
              value={prefs.contractType}
              onChange={(e) =>
                setPrefs({
                  ...prefs,
                  contractType: e.target.value as UserPreferences['contractType'],
                })
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="stage">Stage</option>
              <option value="alternance">Alternance</option>
              <option value="cdi">CDI</option>
              <option value="cdd">CDD</option>
              <option value="tous">Tous formats</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="pref-locations"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Localisations souhaitées
            </label>
            <input
              id="pref-locations"
              type="text"
              value={prefs.preferredLocations}
              onChange={(e) =>
                setPrefs({ ...prefs, preferredLocations: e.target.value })
              }
              placeholder="Ex. Lyon, Paris, télétravail partiel"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label
              htmlFor="pref-tone"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Ton de la lettre de motivation
            </label>
            <select
              id="pref-tone"
              value={prefs.coverLetterTone}
              onChange={(e) =>
                setPrefs({
                  ...prefs,
                  coverLetterTone: e.target.value as UserPreferences['coverLetterTone'],
                })
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="professionnel">Professionnel et clair</option>
              <option value="direct">Direct et concis</option>
              <option value="academique">Académique et structuré</option>
            </select>
          </div>

          {prefsError && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {prefsError}
            </p>
          )}
          {prefsMsg && (
            <p className="text-sm text-emerald-700 dark:text-emerald-400">{prefsMsg}</p>
          )}

          <button
            type="submit"
            disabled={savingPrefs}
            className="w-full px-4 py-2.5 text-sm font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-60 cursor-pointer"
          >
            {savingPrefs ? 'Enregistrement…' : 'Enregistrer les préférences'}
          </button>
        </form>
      </section>
    </div>
  );
}
