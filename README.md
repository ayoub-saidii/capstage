# CapStage — Job & Internship Tracker Agent

Application web complète en français permettant aux étudiants d'analyser des offres de stage ou d'emploi face à leur CV, de vérifier chaque compétence par **citation exacte contrôlée par le code**, de préparer un plan de lettre de motivation sans expérience inventée, puis de piloter leurs candidatures dans un tableau Kanban à 5 colonnes.

> **Note de transparence technique :** Dans l'environnement AI Studio, l'application s'exécute avec **React 19 + Vite + Express + TypeScript + Tailwind CSS v4 + `@google/genai`** et un stockage local JSON atomique (`.data/store.json`). Le schéma **PostgreSQL / Supabase avec Row Level Security (RLS)** complet est fourni dans `supabase/schema.sql` pour un déploiement autonome sur Supabase.

## Fonctionnalités

1. **Compte utilisateur sécurisé** : inscription, connexion, déconnexion (mots de passe hachés via `scrypt` + sel aléatoire, sessions HTTPOnly / Bearer en mémoire).
2. **Importation du CV** : PDF, DOCX ou texte brut (`.txt` / `.md`), limite stricte de **5 Mo**, vérification de signature binaire (magic bytes), aperçu texte brut sans rendu HTML.
3. **Ajout d'une offre** : texte collé ou importation sécurisée par lien (`http://` / `https://`) avec blocage SSRF complet (IP privées, loopback, métadonnées cloud, IPv6 locales et contrôle manuel de 3 redirections maximum).
4. **Extraction structurée & prompt-injection defense** : `titre`, `entreprise`, `lieu`, `dateLimite` (`null` si absent), compétences requises et souhaitées. Le CV et l'offre sont encadrés comme données passives (`<cv_data>`, `<offre_data>`).
5. **Comparaison & vérification par le code** : chaque citation renvoyée par l'IA pour une compétence `presente` ou `partielle` est relue mot pour mot dans le CV normalisé. Une citation introuvable entraîne le reclassement automatique en `manquante`.
6. **Score déterministe & mots-clés manquants** : calculés exclusivement par le code (`70 %` requises / `30 %` souhaitées, `partielle = 0,5`).
7. **Plan de lettre sans invention** : s'appuie uniquement sur les compétences vérifiées.
8. **Ajout au tableau Kanban après confirmation (appel d'outil)** : l'agent Gemini propose un appel `add_application_to_board` avec détection de doublons (entreprise + titre normalisés ou URL source). Rien n'est écrit avant validation manuelle.
9. **Tableau Kanban accessible** : 5 colonnes (`À postuler`, `Postulé`, `Entretien`, `Offre`, `Refusé`), glisser-déposer + contrôles clavier, recherche, notes et suppression avec confirmation intégrée.
10. **Mémoire** : préférences, historique, quota quotidien (15 analyses/jour par défaut), suppression individuelle ou complète du compte.

## Installation locale

```bash
npm install
cp .env.example .env.local
# Renseignez GEMINI_API_KEY dans .env.local (ne jamais commiter ce fichier)
npm run dev
```

L'application démarre sur `http://localhost:3000`.

## Scripts disponibles

- `npm run dev` : lance le serveur Express + middleware Vite sur le port 3000.
- `npm run lint` : vérification stricte des types TypeScript (`tsc --noEmit`).
- `npm run test` : exécute les tests unitaires et sécurité avec **Vitest**.
- `npm run test:e2e` : exécute le scénario **Playwright** (nécessite l'installation de `@playwright/test` et des binaires navigateur).
- `npm run build` : compile le bundle client Vite dans `dist/`.
- `npm run zip` : génère `capstage-job-tracker-agent.zip` (sans `node_modules`, `.next`, `dist`, `.data` ni fichiers `.env` secrets).

## Schéma Supabase (RLS)

Le fichier `supabase/schema.sql` définit toutes les tables (`profiles`, `resumes`, `user_preferences`, `job_analyses`, `applications`, `daily_quotas`), la contrainte d'unicité anti-doublon, la fonction `consume_analysis_quota` et les politiques **Row Level Security** (`auth.uid() = user_id`).

## Sécurité appliquée

- Clés API exclusivement côté serveur (`process.env.GEMINI_API_KEY`), aucune variable `VITE_` ou `NEXT_PUBLIC_` sensible.
- Validation systématique des entrées et des sorties JSON IA avec **Zod**.
- Protection SSRF : schémas `http/https`, résolution DNS multi-adresses, blocage IP privées/réservées, redirections manuelles limitées à 3 sauts, limite 2 Mo et timeout 8 s.
- Aucun affichage HTML brut (`dangerouslySetInnerHTML` absent du code) et filtrage des liens (`javascript:` / `data:` bloqués).
- Fichiers `.env*` (sauf `.env.example`), `.data/`, `dist/` et `node_modules/` exclus de Git et de l'archive ZIP.
