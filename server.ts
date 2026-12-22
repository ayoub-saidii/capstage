import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  buildDuplicateKey,
  findDuplicateApplication,
} from './src/shared/analysis.ts';
import {
  AnalyzeJobRequestSchema,
  ConfirmAddSchema,
  DEFAULT_DAILY_QUOTA,
  FetchUrlSchema,
  LoginSchema,
  MAX_FILE_SIZE_BYTES,
  PreferencesSchema,
  ProposeAddSchema,
  RegisterSchema,
  ResumeTextSaveSchema,
  UpdateApplicationSchema,
  type PublicUser,
} from './src/shared/types.ts';
import { extractResumeText, FileParseError } from './server/fileParser.ts';
import {
  AiServiceError,
  analyzeJobWithGemini,
  InvalidAiResponseError,
  proposeAddToolCallWithGemini,
} from './server/geminiAgent.ts';
import {
  fetchJobPageSafely,
  generateSessionToken,
  hashPassword,
  parseCookies,
  RemoteFetchError,
  SsrfError,
  verifyPassword,
} from './server/security.ts';
import { AppStore } from './server/store.ts';
import { rateLimit } from './server/rateLimit.ts';

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
      sessionToken?: string;
    }
  }
}

dotenv.config({ path: ['.env.local', '.env'] });

const SESSION_COOKIE = 'capstage_session';
const DAILY_QUOTA_LIMIT = Math.max(
  1,
  Number.parseInt(process.env.DAILY_ANALYSIS_QUOTA || String(DEFAULT_DAILY_QUOTA), 10) ||
    DEFAULT_DAILY_QUOTA
);

const app = express();
const store = new AppStore({ persistToDisk: true });

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '8mb' }));

// Security headers (iframe-safe: no X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') return proto.split(',')[0].trim() === 'https';
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = 7 * 24 * 60 * 60;
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractToken(req: Request): { token?: string; source: 'bearer' | 'cookie' | 'none' } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE]) {
    return { token: cookies[SESSION_COOKIE], source: 'cookie' };
  }
  return { source: 'none' };
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const { token, source } = extractToken(req);
  const user = store.getSessionUser(token);
  if (!user || !token) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }

  // CSRF defense for cookie-authenticated mutations
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (source === 'cookie' && isMutation) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '')
      .toString()
      .split(',')[0]
      .trim();

    let originMatches = false;
    if (typeof origin === 'string' && host) {
      try {
        originMatches = new URL(origin).host === host;
      } catch {
        originMatches = false;
      }
    }

    if (requestedWith !== 'fetch' && !originMatches) {
      res.status(403).json({ error: 'Origine de requête non autorisée.' });
      return;
    }
  }

  req.user = user;
  req.sessionToken = token;
  next();
}

function formatZodError(issues: Array<{ message: string }>): string {
  return issues[0]?.message || 'Données invalides.';
}

// =========================================================================
// Auth routes
// =========================================================================

app.post('/api/auth/register', rateLimit(5, 60 * 60_000), (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }

  const { email, password, displayName } = parsed.data;
  if (store.findUserByEmail(email)) {
    res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    return;
  }

  const newUser = {
    id: crypto.randomUUID(),
    email: email.toLowerCase(),
    displayName,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  const publicUser = store.createUser(newUser);
  const token = generateSessionToken();
  store.createSession(publicUser.id, token);
  setSessionCookie(req, res, token);

  res.status(201).json({ user: publicUser, token });
});

app.post('/api/auth/login', rateLimit(10, 15 * 60_000), (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }

  const { email, password } = parsed.data;
  const user = store.findUserByEmail(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Identifiants incorrects.' });
    return;
  }

  const token = generateSessionToken();
  store.createSession(user.id, token);
  setSessionCookie(req, res, token);

  res.json({ user: store.toPublicUser(user), token });
});

app.post('/api/auth/logout', (req, res) => {
  const { token } = extractToken(req);
  if (token) store.deleteSession(token);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const { token } = extractToken(req);
  const user = store.getSessionUser(token);
  if (!user) {
    res.status(401).json({ error: 'Non connecté.' });
    return;
  }
  res.json({
    user,
    quota: store.getQuotaStatus(user.id, DAILY_QUOTA_LIMIT),
  });
});

// =========================================================================
// Memory, Resume & Preferences
// =========================================================================

app.get('/api/memory', requireAuth, (req, res) => {
  const user = req.user!;
  res.json({
    user,
    resume: store.getResume(user.id),
    preferences: store.getPreferences(user.id),
    history: store.getAnalysesForUser(user.id),
    quota: store.getQuotaStatus(user.id, DAILY_QUOTA_LIMIT),
  });
});

app.put('/api/preferences', requireAuth, (req, res) => {
  const parsed = PreferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }
  store.setPreferences(req.user!.id, parsed.data);
  res.json({ preferences: parsed.data });
});

app.post('/api/resume/text', requireAuth, (req, res) => {
  const parsed = ResumeTextSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }
  const buffer = Buffer.from(parsed.data.text, 'utf8');
  if (buffer.byteLength > MAX_FILE_SIZE_BYTES) {
    res.status(413).json({ error: 'Le CV dépasse la limite autorisée de 5 Mo.' });
    return;
  }
  const record = {
    fileName: parsed.data.fileName,
    mimeType: 'text/plain',
    sizeBytes: buffer.byteLength,
    text: parsed.data.text,
    uploadedAt: new Date().toISOString(),
  };
  store.setResume(req.user!.id, record);
  res.status(201).json({ resume: record });
});

app.post('/api/resume/upload', requireAuth, async (req, res) => {
  const body = req.body as { fileName?: unknown; mimeType?: unknown; contentBase64?: unknown };
  if (
    typeof body?.fileName !== 'string' ||
    typeof body?.contentBase64 !== 'string' ||
    body.contentBase64.length === 0
  ) {
    res.status(400).json({ error: 'Fichier manquant ou format de requête invalide.' });
    return;
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(body.contentBase64, 'base64');
  } catch {
    res.status(400).json({ error: 'Contenu de fichier invalide.' });
    return;
  }

  if (buffer.byteLength > MAX_FILE_SIZE_BYTES) {
    res.status(413).json({ error: 'Le fichier dépasse la limite maximale de 5 Mo.' });
    return;
  }

  try {
    const extracted = await extractResumeText({
      fileName: body.fileName,
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : '',
      buffer,
    });
    const record = {
      fileName: extracted.fileName,
      mimeType: extracted.mimeType,
      sizeBytes: buffer.byteLength,
      text: extracted.text,
      uploadedAt: new Date().toISOString(),
    };
    store.setResume(req.user!.id, record);
    res.status(201).json({ resume: record });
  } catch (err) {
    if (err instanceof FileParseError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(422).json({ error: 'Impossible de lire ce fichier CV.' });
  }
});

app.delete('/api/resume', requireAuth, (req, res) => {
  store.deleteResume(req.user!.id);
  res.json({ ok: true });
});

app.delete('/api/history/:id', requireAuth, (req, res) => {
  const ok = store.deleteAnalysis(req.user!.id, String(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Analyse introuvable.' });
    return;
  }
  res.json({ ok: true });
});

app.delete('/api/history', requireAuth, (req, res) => {
  const removed = store.clearHistory(req.user!.id);
  res.json({ ok: true, removed });
});

app.delete('/api/account', requireAuth, (req, res) => {
  const userId = req.user!.id;
  store.deleteAccount(userId);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// =========================================================================
// Safe Job URL Fetch (SSRF-protected) & AI Analysis
// =========================================================================

app.post('/api/jobs/fetch-url', requireAuth, async (req, res) => {
  const parsed = FetchUrlSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }

  try {
    const result = await fetchJobPageSafely(parsed.data.url);
    res.json(result);
  } catch (err) {
    if (err instanceof SsrfError) {
      res.status(403).json({ error: err.message });
      return;
    }
    if (err instanceof RemoteFetchError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(502).json({
      error: "Lien inaccessible. Vous pouvez coller le texte de l'offre directement.",
    });
  }
});

app.post('/api/analyze', requireAuth, async (req, res) => {
  const userId = req.user!.id;
  const resume = store.getResume(userId);
  if (!resume) {
    res.status(400).json({
      error: "Enregistrez d'abord votre CV dans l'onglet Mon CV avant d'analyser une offre.",
    });
    return;
  }

  const parsed = AnalyzeJobRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }

  const allowed = store.consumeQuota(userId, DAILY_QUOTA_LIMIT);
  if (!allowed) {
    res.status(429).json({
      error: `Quota quotidien atteint (${DAILY_QUOTA_LIMIT} analyses / jour). Réessayez demain.`,
    });
    return;
  }

  try {
    const analysis = await analyzeJobWithGemini({
      userId,
      cvText: resume.text,
      jobText: parsed.data.jobText,
      sourceUrl: parsed.data.sourceUrl ?? null,
      preferences: store.getPreferences(userId),
    });

    store.addAnalysis(analysis);
    res.status(201).json({
      analysis,
      quota: store.getQuotaStatus(userId, DAILY_QUOTA_LIMIT),
    });
  } catch (err) {
    store.refundQuota(userId);
    if (err instanceof InvalidAiResponseError) {
      res.status(502).json({ error: err.message });
      return;
    }
    if (err instanceof AiServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(502).json({ error: "Erreur inattendue lors de l'analyse IA." });
  }
});

// =========================================================================
// Agent Tool Calling (Proposal -> Explicit Confirmation -> Duplicate-safe Write)
// =========================================================================

app.post('/api/agent/propose-add', requireAuth, rateLimit(20, 24 * 60 * 60_000, (req) => req.user!.id), async (req, res) => {
  const parsed = ProposeAddSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }

  const analysis = store.getAnalysisById(req.user!.id, parsed.data.analysisId);
  if (!analysis) {
    res.status(404).json({ error: 'Analyse introuvable.' });
    return;
  }

  const existingApps = store.getApplicationsForUser(req.user!.id);

  try {
    const proposal = await proposeAddToolCallWithGemini({
      analysis,
      existingApplications: existingApps,
    });
    res.json({ proposal });
  } catch (err) {
    if (err instanceof InvalidAiResponseError) {
      res.status(502).json({ error: err.message });
      return;
    }
    if (err instanceof AiServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(502).json({
      error: "Impossible de préparer la proposition d'ajout de l'agent.",
    });
  }
});

app.post('/api/agent/confirm-add', requireAuth, (req, res) => {
  const parsed = ConfirmAddSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }

  const userId = req.user!.id;
  const analysis = store.getAnalysisById(userId, parsed.data.analysisId);
  if (!analysis) {
    res.status(404).json({ error: 'Analyse introuvable.' });
    return;
  }

  const existingApps = store.getApplicationsForUser(userId);
  const duplicate = findDuplicateApplication(existingApps, {
    entreprise: parsed.data.entreprise,
    titre: parsed.data.titre,
    sourceUrl: analysis.sourceUrl,
  });

  if (duplicate) {
    res.status(409).json({
      error: duplicate.reason,
      existingApplicationId: duplicate.match.id,
    });
    return;
  }

  const now = new Date().toISOString();
  const application = {
    id: crypto.randomUUID(),
    userId,
    analysisId: analysis.id,
    titre: parsed.data.titre,
    entreprise: parsed.data.entreprise,
    lieu: parsed.data.lieu ?? null,
    dateLimite: parsed.data.dateLimite ?? null,
    sourceUrl: analysis.sourceUrl,
    score: analysis.scoreDetail.score,
    colonne: parsed.data.colonne,
    notes: parsed.data.notes,
    duplicateKey: buildDuplicateKey(parsed.data.entreprise, parsed.data.titre),
    createdAt: now,
    updatedAt: now,
  };

  store.addApplication(application);
  store.markAnalysisAdded(userId, analysis.id, application.id);

  res.status(201).json({ application });
});

// =========================================================================
// Kanban Tracker Board CRUD
// =========================================================================

app.get('/api/applications', requireAuth, (req, res) => {
  res.json({ applications: store.getApplicationsForUser(req.user!.id) });
});

app.patch('/api/applications/:id', requireAuth, (req, res) => {
  const parsed = UpdateApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error.issues) });
    return;
  }

  const updated = store.updateApplication(
    req.user!.id,
    String(req.params.id),
    parsed.data
  );
  if (!updated) {
    res.status(404).json({ error: 'Candidature introuvable.' });
    return;
  }
  res.json({ application: updated });
});

app.delete('/api/applications/:id', requireAuth, (req, res) => {
  const ok = store.deleteApplication(req.user!.id, String(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Candidature introuvable.' });
    return;
  }
  res.json({ ok: true });
});

// Handle malformed JSON bodies cleanly
app.use((err: Error & { type?: string }, _req: Request, res: Response, next: NextFunction) => {
  if (err && err.type === 'entity.too.large') {
    res.status(413).json({ error: 'Requête trop volumineuse (limite : 5 Mo pour les fichiers).' });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Corps JSON malformé.' });
    return;
  }
  next(err);
});

async function startServer(): Promise<void> {
  const port = Number(process.env.PORT || 3000);
  // `npm start` force le mode production (compatible Windows, macOS et Linux).
  const isProd =
    process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';
  if (isProd && !fs.existsSync(path.resolve(process.cwd(), 'dist'))) {
    throw new Error("Dossier dist absent : lancez d'abord `npm run build`.");
  }

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`CapStage server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
