import { describe, expect, it } from 'vitest';
import {
  buildDuplicateKey,
  computeDeterministicScore,
  computeMissingKeywords,
  findDuplicateApplication,
  getSafeHref,
  sanitizeCoverLetterPlan,
  verifyExactCitation,
  verifySkillComparisons,
} from '../src/shared/analysis.ts';
import { InvalidAiResponseError, validateAndBuildAnalysis } from '../server/geminiAgent.ts';
import type { ApplicationRecord, RawJobAnalysis } from '../src/shared/types.ts';

const SAMPLE_CV = `
Lina Benali — Étudiante en Génie Logiciel (Bac+4)
Compétences : TypeScript, React, Node.js, SQL (PostgreSQL), Git.
Projet universitaire : Application de gestion de bibliothèque avec API REST Express et tests unitaires Vitest.
Langues : Français (natif), Anglais (B2).
`;

describe('Vérification exacte des citations et score déterministe', () => {
  it('confirme une citation exacte malgré les différences de casse et d’espaces', () => {
    expect(
      verifyExactCitation(SAMPLE_CV, 'typescript,   react, node.js')
    ).toBe(true);
    expect(
      verifyExactCitation(SAMPLE_CV, 'Application de gestion de bibliothèque')
    ).toBe(true);
  });

  it('rejette toute citation inventée ou trop courte', () => {
    expect(verifyExactCitation(SAMPLE_CV, 'Kubernetes et Terraform en production')).toBe(
      false
    );
    expect(verifyExactCitation(SAMPLE_CV, 'JS')).toBe(false);
    expect(verifyExactCitation(SAMPLE_CV, null)).toBe(false);
  });

  it('déclasse automatiquement une compétence dont la citation est absente du CV', () => {
    const raw: RawJobAnalysis = {
      titre: 'Stage Développeur Full-Stack',
      entreprise: 'Atelier Nord',
      lieu: 'Lyon',
      dateLimite: null,
      competencesRequises: ['TypeScript', 'Docker'],
      competencesSouhaitees: ['PostgreSQL'],
      comparaison: [
        {
          competence: 'TypeScript',
          importance: 'requise',
          statut: 'presente',
          citationCv: 'TypeScript, React, Node.js',
          explication: 'Mentionné dans les compétences.',
        },
        {
          competence: 'Docker',
          importance: 'requise',
          statut: 'presente',
          citationCv: 'Déploiement Docker Swarm sur AWS',
          explication: 'Prétendument présent mais absent.',
        },
        {
          competence: 'PostgreSQL',
          importance: 'souhaitee',
          statut: 'partielle',
          citationCv: 'SQL (PostgreSQL)',
          explication: 'Présent en base.',
        },
      ],
      planLettre: [
        {
          section: 'Compétences techniques',
          points: ['Valoriser le projet de bibliothèque.'],
          competencesAppuyees: ['TypeScript', 'Docker', 'PostgreSQL'],
        },
      ],
    };

    const verified = verifySkillComparisons(SAMPLE_CV, raw);
    expect(verified[0].statutVerifie).toBe('presente');
    expect(verified[0].citationVerifiee).toBe(true);
    expect(verified[1].statutVerifie).toBe('manquante');
    expect(verified[1].citationVerifiee).toBe(false);
    expect(verified[2].statutVerifie).toBe('partielle');

    const score = computeDeterministicScore(verified);
    // Requises : 1/2 = 0.5 * 70 = 35 ; Souhaitées : 0.5/1 = 0.5 * 30 = 15 => 50
    expect(score.score).toBe(50);
    expect(score.unverifiedCitationsCount).toBe(1);

    const missing = computeMissingKeywords(verified);
    expect(missing).toEqual(['Docker']);

    const plan = sanitizeCoverLetterPlan(raw.planLettre, verified);
    expect(plan[0].competencesAppuyees).toEqual(['TypeScript', 'PostgreSQL']);
  });

  it('calcule 100 % sur la seule catégorie présente lorsque l’autre est vide', () => {
    const score = computeDeterministicScore([
      {
        competence: 'React',
        importance: 'requise',
        statutIA: 'presente',
        statutVerifie: 'presente',
        citationCv: 'React',
        citationVerifiee: true,
        noteVerification: 'OK',
        explication: 'OK',
      },
      {
        competence: 'GraphQL',
        importance: 'requise',
        statutIA: 'manquante',
        statutVerifie: 'manquante',
        citationCv: null,
        citationVerifiee: false,
        noteVerification: null,
        explication: 'Absente.',
      },
    ]);
    expect(score.score).toBe(50);
  });

  it('rejette une réponse IA JSON invalide ou non conforme au schéma Zod', () => {
    expect(() =>
      validateAndBuildAnalysis({
        rawJsonText: 'not valid json {{{',
        userId: 'u1',
        cvText: SAMPLE_CV,
        jobText: 'Offre de test',
        sourceUrl: null,
      })
    ).toThrow(InvalidAiResponseError);

    expect(() =>
      validateAndBuildAnalysis({
        rawJsonText: JSON.stringify({ titre: 'Manque les autres champs' }),
        userId: 'u1',
        cvText: SAMPLE_CV,
        jobText: 'Offre de test',
        sourceUrl: null,
      })
    ).toThrow(InvalidAiResponseError);
  });
});

describe('Détection des doublons et liens sûrs', () => {
  const existing: ApplicationRecord[] = [
    {
      id: 'app-1',
      userId: 'u1',
      analysisId: null,
      titre: 'Stage Développeur Web',
      entreprise: 'Atelier Nord',
      lieu: 'Lyon',
      dateLimite: null,
      sourceUrl: 'https://exemple.fr/offres/123?utm_source=linkedin',
      score: 75,
      colonne: 'a_postuler',
      notes: '',
      duplicateKey: buildDuplicateKey('Atelier Nord', 'Stage Développeur Web'),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  it('détecte un doublon par nom d’entreprise et titre normalisés', () => {
    const dup = findDuplicateApplication(existing, {
      entreprise: '  atelier-nord ',
      titre: 'stage développeur web',
    });
    expect(dup).not.toBeNull();
    expect(dup?.match.id).toBe('app-1');
  });

  it('détecte un doublon par URL source malgré les paramètres de tracking', () => {
    const dup = findDuplicateApplication(existing, {
      entreprise: 'Autre Nom',
      titre: 'Autre Titre',
      sourceUrl: 'https://exemple.fr/offres/123/?utm_campaign=mail',
    });
    expect(dup).not.toBeNull();
  });

  it('bloque les protocoles dangereux dans les liens affichés', () => {
    expect(getSafeHref('javascript:alert(1)')).toBeNull();
    expect(getSafeHref('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(getSafeHref('https://exemple.fr/offre')).toBe('https://exemple.fr/offre');
  });
});
