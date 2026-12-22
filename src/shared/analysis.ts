import type {
  ApplicationRecord,
  RawJobAnalysis,
  ScoreBreakdown,
  SkillStatus,
  VerifiedSkillComparison,
} from './types.ts';

/**
 * Normalise une chaîne pour une comparaison stricte mais insensible
 * aux variations d'espaces, retours à la ligne, guillemets typographiques et casse.
 */
export function normalizeForMatch(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Vérifie de manière déterministe si une citation prétendument extraite du CV
 * apparaît réellement mot pour mot dans le texte du CV normalisé.
 */
export function verifyExactCitation(cvText: string, citation: string | null): boolean {
  if (!citation) return false;
  const trimmed = citation.trim();
  // Rejette les citations trop courtes ou vides qui pourraient correspondre par hasard
  if (trimmed.length < 3) return false;

  const normCv = normalizeForMatch(cvText);
  const normCitation = normalizeForMatch(trimmed);
  if (!normCitation || !normCv) return false;

  return normCv.includes(normCitation);
}

/**
 * Vérifie les citations IA contre le texte réel du CV.
 * Si une compétence annoncée "presente" ou "partielle" ne dispose d'aucune citation
 * vérifiée dans le CV, elle est déclassée à "manquante" pour empêcher toute hallucination.
 */
export function verifySkillComparisons(
  cvText: string,
  raw: RawJobAnalysis
): VerifiedSkillComparison[] {
  return raw.comparaison.map((item) => {
    const cleanCitation = item.citationCv?.trim() || null;

    if (item.statut === 'manquante') {
      return {
        competence: item.competence,
        importance: item.importance,
        statutIA: item.statut,
        statutVerifie: 'manquante',
        citationCv: null,
        citationVerifiee: false,
        noteVerification: null,
        explication: item.explication,
      };
    }

    const isVerified = verifyExactCitation(cvText, cleanCitation);

    if (isVerified) {
      return {
        competence: item.competence,
        importance: item.importance,
        statutIA: item.statut,
        statutVerifie: item.statut,
        citationCv: cleanCitation,
        citationVerifiee: true,
        noteVerification: 'Citation exacte confirmée dans le CV.',
        explication: item.explication,
      };
    }

    return {
      competence: item.competence,
      importance: item.importance,
      statutIA: item.statut,
      statutVerifie: 'manquante' as SkillStatus,
      citationCv: cleanCitation,
      citationVerifiee: false,
      noteVerification: cleanCitation
        ? 'Citation non retrouvée mot pour mot dans le CV — compétence reclassée en manquante.'
        : 'Aucune citation fournie — compétence reclassée en manquante.',
      explication: item.explication,
    };
  });
}

/**
 * Calcule la liste des mots-clés manquants directement depuis les statuts vérifiés par le code.
 * Priorise les compétences requises avant les souhaitées, sans doublon.
 */
export function computeMissingKeywords(
  verified: VerifiedSkillComparison[]
): string[] {
  const seen = new Set<string>();
  const missing: string[] = [];

  const sorted = [...verified].sort((a, b) => {
    if (a.importance === b.importance) return 0;
    return a.importance === 'requise' ? -1 : 1;
  });

  for (const item of sorted) {
    if (item.statutVerifie === 'manquante') {
      const key = normalizeForMatch(item.competence);
      if (key && !seen.has(key)) {
        seen.add(key);
        missing.push(item.competence);
      }
    }
  }

  return missing;
}

/**
 * Calcule un score de correspondance déterministe sur 100 à partir des seuls statuts vérifiés.
 * Pondération : 70 % compétences requises, 30 % compétences souhaitées.
 * - présente = 1.0
 * - partielle = 0.5
 * - manquante = 0.0
 * Si une catégorie est vide, 100 % du poids va à l'autre catégorie.
 */
export function computeDeterministicScore(
  verified: VerifiedSkillComparison[]
): ScoreBreakdown {
  const required = verified.filter((v) => v.importance === 'requise');
  const preferred = verified.filter((v) => v.importance === 'souhaitee');

  const points = (list: VerifiedSkillComparison[]) =>
    list.reduce((acc, item) => {
      if (item.statutVerifie === 'presente') return acc + 1;
      if (item.statutVerifie === 'partielle') return acc + 0.5;
      return acc;
    }, 0);

  const reqMatched = required.filter((v) => v.statutVerifie === 'presente').length;
  const reqPartial = required.filter((v) => v.statutVerifie === 'partielle').length;
  const prefMatched = preferred.filter((v) => v.statutVerifie === 'presente').length;
  const prefPartial = preferred.filter((v) => v.statutVerifie === 'partielle').length;

  const unverifiedCitationsCount = verified.filter(
    (v) => v.statutIA !== 'manquante' && !v.citationVerifiee
  ).length;

  let rawRatio = 0;
  if (required.length > 0 && preferred.length > 0) {
    rawRatio =
      0.7 * (points(required) / required.length) +
      0.3 * (points(preferred) / preferred.length);
  } else if (required.length > 0) {
    rawRatio = points(required) / required.length;
  } else if (preferred.length > 0) {
    rawRatio = points(preferred) / preferred.length;
  } else {
    rawRatio = 0;
  }

  return {
    score: Math.round(rawRatio * 100),
    requiredTotal: required.length,
    requiredMatched: reqMatched,
    requiredPartial: reqPartial,
    preferredTotal: preferred.length,
    preferredMatched: prefMatched,
    preferredPartial: prefPartial,
    unverifiedCitationsCount,
  };
}

/**
 * Filtre le plan de lettre pour n'appuyer les paragraphes que sur des compétences
 * effectivement vérifiées (présentes ou partielles) dans le CV.
 */
export function sanitizeCoverLetterPlan(
  planLettre: RawJobAnalysis['planLettre'],
  verified: VerifiedSkillComparison[]
): RawJobAnalysis['planLettre'] {
  const verifiedSet = new Set(
    verified
      .filter((v) => v.statutVerifie !== 'manquante')
      .map((v) => normalizeForMatch(v.competence))
  );

  return planLettre.map((section) => ({
    section: section.section,
    points: section.points,
    competencesAppuyees: section.competencesAppuyees.filter((skill) =>
      verifiedSet.has(normalizeForMatch(skill))
    ),
  }));
}

/**
 * Génère une clé canonique pour empêcher les doublons d'offres dans le tableau.
 */
export function buildDuplicateKey(entreprise: string, titre: string): string {
  const cleanCompany = normalizeForMatch(entreprise).replace(/[^a-z0-9]+/g, '');
  const cleanTitle = normalizeForMatch(titre).replace(/[^a-z0-9]+/g, '');
  return `${cleanCompany}::${cleanTitle}`;
}

export function normalizeUrlForDedup(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    parsed.hash = '';
    const paramsToStrip = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'ref',
      'trk',
    ];
    for (const p of paramsToStrip) {
      parsed.searchParams.delete(p);
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.origin.toLowerCase()}${cleanPath}${parsed.search}`;
  } catch {
    return null;
  }
}

export function findDuplicateApplication(
  existing: ApplicationRecord[],
  candidate: {
    entreprise: string;
    titre: string;
    sourceUrl?: string | null;
  }
): { match: ApplicationRecord; reason: string } | null {
  const candidateKey = buildDuplicateKey(candidate.entreprise, candidate.titre);
  const candidateUrl = normalizeUrlForDedup(candidate.sourceUrl);

  for (const app of existing) {
    const existingUrl = normalizeUrlForDedup(app.sourceUrl);
    if (candidateUrl && existingUrl && candidateUrl === existingUrl) {
      return {
        match: app,
        reason: 'Une candidature avec le même lien source existe déjà dans votre tableau.',
      };
    }
    if (app.duplicateKey === candidateKey && candidateKey !== '::') {
      return {
        match: app,
        reason: `Une candidature pour « ${app.titre} » chez ${app.entreprise} existe déjà dans votre tableau.`,
      };
    }
  }

  return null;
}

/**
 * Vérifie qu'une URL externe est sûre à afficher dans un href (jamais javascript: ou data:).
 */
export function getSafeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
