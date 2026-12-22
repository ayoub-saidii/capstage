import { describe, expect, it } from 'vitest';
import {
  extractPlainTextFromHtml,
  fetchJobPageSafely,
  hashPassword,
  isBlockedHostname,
  isBlockedIp,
  RemoteFetchError,
  SsrfError,
  verifyPassword,
} from '../server/security.ts';
import { extractResumeText, FileParseError } from '../server/fileParser.ts';
import { AppStore } from '../server/store.ts';

describe('Sécurité serveur : mots de passe, SSRF et extraction HTML', () => {
  it('hache et vérifie un mot de passe avec scrypt + sel aléatoire', () => {
    const h1 = hashPassword('MotDePasseSolide!2026');
    const h2 = hashPassword('MotDePasseSolide!2026');
    expect(h1).not.toBe(h2);
    expect(verifyPassword('MotDePasseSolide!2026', h1)).toBe(true);
    expect(verifyPassword('MauvaisMotDePasse', h1)).toBe(false);
  });

  it('bloque les adresses IP privées, loopback, métadonnées cloud et IPv6 locales', () => {
    expect(isBlockedIp('127.0.0.1')).toBe(true);
    expect(isBlockedIp('10.0.0.12')).toBe(true);
    expect(isBlockedIp('172.16.4.2')).toBe(true);
    expect(isBlockedIp('192.168.1.50')).toBe(true);
    expect(isBlockedIp('169.254.169.254')).toBe(true);
    expect(isBlockedIp('::1')).toBe(true);
    expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIp('fd00::1')).toBe(true);
    expect(isBlockedIp('fe80::1')).toBe(true);

    expect(isBlockedIp('93.184.216.34')).toBe(false);
    expect(isBlockedHostname('localhost')).toBe(true);
    expect(isBlockedHostname('metadata.google.internal')).toBe(true);
    expect(isBlockedHostname('careers.example.com')).toBe(false);
  });

  it('bloque une redirection vers une IP interne lors du fetch sécurisé', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      });

    await expect(
      fetchJobPageSafely('https://exemple.fr/offre', {
        fetchImpl: mockFetch,
        validateUrl: async (url) => {
          const parsed = new URL(url);
          if (parsed.hostname === '169.254.169.254') {
            throw new SsrfError('Accès refusé : adresse privée.');
          }
          return parsed;
        },
      })
    ).rejects.toThrow(SsrfError);
  });

  it('renvoie une erreur claire lorsque le lien est inaccessible ou trop redirigé', async () => {
    const loopFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://exemple.fr/boucle' },
      });

    await expect(
      fetchJobPageSafely('https://exemple.fr/depart', {
        fetchImpl: loopFetch,
        validateUrl: async (url) => new URL(url),
      })
    ).rejects.toThrow(RemoteFetchError);
  });

  it('supprime les scripts et styles lors de la conversion HTML -> texte brut', () => {
    const html = `
      <html>
        <head><title>Stage Dev</title><script>alert("xss")</script><style>body{color:red}</style></head>
        <body><main><h1>Stage Développement Web</h1><p>Nous cherchons un étudiant motivé.</p></main></body>
      </html>
    `;
    const text = extractPlainTextFromHtml(html);
    expect(text).toContain('Stage Développement Web');
    expect(text).not.toContain('alert("xss")');
    expect(text).not.toContain('color:red');
  });
});

describe('Validation des fichiers CV (limite 5 Mo & intégrité)', () => {
  it('accepte un CV texte UTF-8 valide', async () => {
    const text =
      'Camille Martin - Étudiant Informatique L3. Compétences : Python, TypeScript, SQL, Git.';
    const res = await extractResumeText({
      fileName: 'cv-camille.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(text, 'utf8'),
    });
    expect(res.text).toContain('TypeScript');
  });

  it('rejette un faux PDF corrompu ou un fichier illisible', async () => {
    await expect(
      extractResumeText({
        fileName: 'faux.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('Ceci nest pas un vrai PDF', 'utf8'),
      })
    ).rejects.toThrow(FileParseError);
  });

  it('rejette un fichier dépassant 5 Mo', async () => {
    const tooBig = Buffer.alloc(5 * 1024 * 1024 + 10, 0x41);
    await expect(
      extractResumeText({
        fileName: 'gros-cv.txt',
        mimeType: 'text/plain',
        buffer: tooBig,
      })
    ).rejects.toThrow(/5 Mo/);
  });

  it('rejette un format non supporté', async () => {
    await expect(
      extractResumeText({
        fileName: 'script.exe',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('MZ0000'),
      })
    ).rejects.toThrow(FileParseError);
  });
});

describe('Isolation par utilisateur et quota quotidien', () => {
  it('applique et rembourse le quota quotidien et supprime toutes les données du compte', () => {
    const store = new AppStore({ persistToDisk: false });
    const u1 = store.createUser({
      id: 'user-1',
      email: 'u1@test.fr',
      displayName: 'User Un',
      passwordHash: hashPassword('Test1234!'),
      createdAt: new Date().toISOString(),
    });
    expect(store.consumeQuota(u1.id, 1)).toBe(true);
    expect(store.consumeQuota(u1.id, 1)).toBe(false);
    store.refundQuota(u1.id);
    expect(store.getQuotaStatus(u1.id, 1).remaining).toBe(1);

    store.setResume(u1.id, {
      fileName: 'cv.txt',
      mimeType: 'text/plain',
      sizeBytes: 50,
      text: 'Contenu test suffisamment long pour être valide dans le store.',
      uploadedAt: new Date().toISOString(),
    });
    store.deleteAccount(u1.id);
    expect(store.findUserById(u1.id)).toBeUndefined();
    expect(store.getResume(u1.id)).toBeNull();
  });
});
