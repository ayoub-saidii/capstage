import { z } from 'zod';

export const APPLICATION_COLUMNS = [
  'a_postuler',
  'postule',
  'entretien',
  'offre',
  'refuse',
] as const;

export type ApplicationColumn = (typeof APPLICATION_COLUMNS)[number];

export const COLUMN_LABELS: Record<ApplicationColumn, string> = {
  a_postuler: 'À postuler',
  postule: 'Postulé',
  entretien: 'Entretien',
  offre: 'Offre',
  refuse: 'Refusé',
};

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 Mo
export const DEFAULT_DAILY_QUOTA = 15;
export const MAX_JOB_TEXT_LENGTH = 30000;
export const MAX_CV_TEXT_LENGTH = 50000;

export const RegisterSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide.').max(254),
  password: z
    .string()
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.')
    .max(128),
  displayName: z
    .string()
    .trim()
    .min(2, 'Le nom doit contenir au moins 2 caractères.')
    .max(80),
});

export const LoginSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide.').max(254),
  password: z.string().min(1, 'Mot de passe requis.').max(128),
});

export const PreferencesSchema = z.object({
  targetRole: z.string().trim().max(120).default(''),
  contractType: z
    .enum(['stage', 'alternance', 'cdi', 'cdd', 'tous'])
    .default('stage'),
  preferredLocations: z.string().trim().max(200).default(''),
  coverLetterTone: z
    .enum(['professionnel', 'direct', 'academique'])
    .default('professionnel'),
});

export type UserPreferences = z.infer<typeof PreferencesSchema>;

export const ResumeTextSaveSchema = z.object({
  fileName: z.string().trim().min(1).max(160).default('cv-texte.txt'),
  text: z
    .string()
    .trim()
    .min(40, 'Le texte du CV est trop court (minimum 40 caractères).')
    .max(MAX_CV_TEXT_LENGTH, 'Le texte du CV dépasse la limite autorisée.'),
});

export const FetchUrlSchema = z.object({
  url: z
    .string()
    .trim()
    .url('URL invalide.')
    .max(2048)
    .refine(
      (val) => val.startsWith('http://') || val.startsWith('https://'),
      'Seuls les liens http:// et https:// sont autorisés.'
    ),
});

export const AnalyzeJobRequestSchema = z.object({
  jobText: z
    .string()
    .trim()
    .min(40, "Le texte de l'offre est trop court (minimum 40 caractères).")
    .max(MAX_JOB_TEXT_LENGTH, "Le texte de l'offre dépasse 30 000 caractères."),
  sourceUrl: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine((val) => val.startsWith('http://') || val.startsWith('https://'))
    .nullable()
    .optional(),
});

export const SkillStatusSchema = z.enum(['presente', 'partielle', 'manquante']);
export type SkillStatus = z.infer<typeof SkillStatusSchema>;

export const RawSkillComparisonSchema = z.object({
  competence: z.string().trim().min(1).max(120),
  importance: z.enum(['requise', 'souhaitee']),
  statut: SkillStatusSchema,
  citationCv: z.string().nullable(),
  explication: z.string().trim().min(1).max(300),
});

export const RawCoverLetterSectionSchema = z.object({
  section: z.string().trim().min(1).max(120),
  points: z.array(z.string().trim().min(1).max(320)).min(1).max(5),
  competencesAppuyees: z.array(z.string().trim().max(120)).max(10),
});

export const RawJobAnalysisSchema = z.object({
  titre: z.string().trim().min(1).max(160).nullable(),
  entreprise: z.string().trim().min(1).max(160).nullable(),
  lieu: z.string().trim().min(1).max(160).nullable(),
  dateLimite: z.string().trim().min(1).max(80).nullable(),
  competencesRequises: z.array(z.string().trim().min(1).max(120)).max(40),
  competencesSouhaitees: z.array(z.string().trim().min(1).max(120)).max(30),
  comparaison: z.array(RawSkillComparisonSchema).max(60),
  planLettre: z.array(RawCoverLetterSectionSchema).min(1).max(6),
});

export type RawJobAnalysis = z.infer<typeof RawJobAnalysisSchema>;

export interface VerifiedSkillComparison {
  competence: string;
  importance: 'requise' | 'souhaitee';
  statutIA: SkillStatus;
  statutVerifie: SkillStatus;
  citationCv: string | null;
  citationVerifiee: boolean;
  noteVerification: string | null;
  explication: string;
}

export interface ScoreBreakdown {
  score: number;
  requiredTotal: number;
  requiredMatched: number;
  requiredPartial: number;
  preferredTotal: number;
  preferredMatched: number;
  preferredPartial: number;
  unverifiedCitationsCount: number;
}

export interface JobAnalysisRecord {
  id: string;
  userId: string;
  createdAt: string;
  sourceUrl: string | null;
  jobExcerpt: string;
  titre: string | null;
  entreprise: string | null;
  lieu: string | null;
  dateLimite: string | null;
  competencesRequises: string[];
  competencesSouhaitees: string[];
  comparaison: VerifiedSkillComparison[];
  motsClesManquants: string[];
  scoreDetail: ScoreBreakdown;
  planLettre: Array<{
    section: string;
    points: string[];
    competencesAppuyees: string[];
  }>;
  addedApplicationId: string | null;
}

export const ProposeAddSchema = z.object({
  analysisId: z.string().uuid('Identifiant d’analyse invalide.'),
});

export const ConfirmAddSchema = z.object({
  analysisId: z.string().uuid('Identifiant d’analyse invalide.'),
  titre: z.string().trim().min(1, 'Le titre est requis.').max(160),
  entreprise: z.string().trim().min(1, "L'entreprise est requise.").max(160),
  lieu: z.string().trim().max(160).nullable().optional(),
  dateLimite: z.string().trim().max(80).nullable().optional(),
  colonne: z.enum(APPLICATION_COLUMNS).default('a_postuler'),
  notes: z.string().trim().max(2000).default(''),
});

export const UpdateApplicationSchema = z.object({
  colonne: z.enum(APPLICATION_COLUMNS).optional(),
  notes: z.string().trim().max(2000).optional(),
  dateLimite: z.string().trim().max(80).nullable().optional(),
  lieu: z.string().trim().max(160).nullable().optional(),
});

export interface ApplicationRecord {
  id: string;
  userId: string;
  analysisId: string | null;
  titre: string;
  entreprise: string;
  lieu: string | null;
  dateLimite: string | null;
  sourceUrl: string | null;
  score: number | null;
  colonne: ApplicationColumn;
  notes: string;
  duplicateKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProposedToolCall {
  callId: string;
  name: 'add_application_to_board';
  arguments: {
    titre: string;
    entreprise: string;
    lieu: string | null;
    dateLimite: string | null;
    colonne: ApplicationColumn;
    score: number;
    sourceUrl: string | null;
    notes: string;
  };
  isDuplicate: boolean;
  duplicateReason: string | null;
  existingApplicationId: string | null;
}

export interface ResumeRecord {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  text: string;
  uploadedAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface MemoryResponse {
  user: PublicUser;
  resume: ResumeRecord | null;
  preferences: UserPreferences;
  history: JobAnalysisRecord[];
  quota: {
    used: number;
    limit: number;
    remaining: number;
    date: string;
  };
}
