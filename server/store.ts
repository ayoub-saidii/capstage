import fs from 'node:fs';
import path from 'node:path';
import type {
  ApplicationRecord,
  JobAnalysisRecord,
  PublicUser,
  ResumeRecord,
  UserPreferences,
} from '../src/shared/types.ts';
import { getTodayIsoDate } from './security.ts';

export interface StoredUser extends PublicUser {
  passwordHash: string;
}

export interface StoredSession {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface DatabaseState {
  users: StoredUser[];
  sessions: StoredSession[];
  resumes: Record<string, ResumeRecord>;
  preferences: Record<string, UserPreferences>;
  analyses: JobAnalysisRecord[];
  applications: ApplicationRecord[];
  quotas: Record<string, number>; // `${userId}:${YYYY-MM-DD}` -> count
}

const DEFAULT_PREFERENCES: UserPreferences = {
  targetRole: '',
  contractType: 'stage',
  preferredLocations: '',
  coverLetterTone: 'professionnel',
};

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

function createEmptyState(): DatabaseState {
  return {
    users: [],
    sessions: [],
    resumes: {},
    preferences: {},
    analyses: [],
    applications: [],
    quotas: {},
  };
}

export class AppStore {
  private state: DatabaseState;
  private readonly persistToDisk: boolean;

  constructor(options?: { persistToDisk?: boolean }) {
    this.persistToDisk = options?.persistToDisk ?? true;
    this.state = this.persistToDisk ? this.loadFromDisk() : createEmptyState();
    this.pruneExpiredSessions();
  }

  private loadFromDisk(): DatabaseState {
    try {
      if (!fs.existsSync(STORE_PATH)) {
        return createEmptyState();
      }
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseState>;
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        resumes: parsed.resumes && typeof parsed.resumes === 'object' ? parsed.resumes : {},
        preferences:
          parsed.preferences && typeof parsed.preferences === 'object'
            ? parsed.preferences
            : {},
        analyses: Array.isArray(parsed.analyses) ? parsed.analyses : [],
        applications: Array.isArray(parsed.applications) ? parsed.applications : [],
        quotas: parsed.quotas && typeof parsed.quotas === 'object' ? parsed.quotas : {},
      };
    } catch {
      return createEmptyState();
    }
  }

  private save(): void {
    if (!this.persistToDisk) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = path.resolve(DATA_DIR, `store.${process.pid}.${Date.now()}.tmp`);
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, STORE_PATH);
  }

  private pruneExpiredSessions(): void {
    const now = Date.now();
    const before = this.state.sessions.length;
    this.state.sessions = this.state.sessions.filter(
      (s) => Date.parse(s.expiresAt) > now
    );
    if (this.state.sessions.length !== before) {
      this.save();
    }
  }

  public findUserByEmail(email: string): StoredUser | undefined {
    const lower = email.toLowerCase();
    return this.state.users.find((u) => u.email.toLowerCase() === lower);
  }

  public findUserById(id: string): StoredUser | undefined {
    return this.state.users.find((u) => u.id === id);
  }

  public toPublicUser(user: StoredUser): PublicUser {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt,
    };
  }

  public createUser(user: StoredUser): PublicUser {
    this.state.users.push(user);
    this.state.preferences[user.id] = { ...DEFAULT_PREFERENCES };
    this.save();
    return this.toPublicUser(user);
  }

  public createSession(userId: string, token: string): StoredSession {
    const now = new Date();
    const session: StoredSession = {
      token,
      userId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
    };
    this.state.sessions.push(session);
    this.save();
    return session;
  }

  public getSessionUser(token: string | undefined): PublicUser | null {
    if (!token) return null;
    this.pruneExpiredSessions();
    const session = this.state.sessions.find((s) => s.token === token);
    if (!session) return null;
    const user = this.findUserById(session.userId);
    return user ? this.toPublicUser(user) : null;
  }

  public deleteSession(token: string): void {
    this.state.sessions = this.state.sessions.filter((s) => s.token !== token);
    this.save();
  }

  public getResume(userId: string): ResumeRecord | null {
    return this.state.resumes[userId] ?? null;
  }

  public setResume(userId: string, resume: ResumeRecord): void {
    this.state.resumes[userId] = resume;
    this.save();
  }

  public deleteResume(userId: string): void {
    delete this.state.resumes[userId];
    this.save();
  }

  public getPreferences(userId: string): UserPreferences {
    return this.state.preferences[userId] ?? { ...DEFAULT_PREFERENCES };
  }

  public setPreferences(userId: string, prefs: UserPreferences): void {
    this.state.preferences[userId] = prefs;
    this.save();
  }

  public getQuotaStatus(userId: string, limit: number): {
    used: number;
    limit: number;
    remaining: number;
    date: string;
  } {
    const date = getTodayIsoDate();
    const key = `${userId}:${date}`;
    const used = this.state.quotas[key] ?? 0;
    return {
      used,
      limit,
      remaining: Math.max(0, limit - used),
      date,
    };
  }

  public consumeQuota(userId: string, limit: number): boolean {
    const date = getTodayIsoDate();
    const key = `${userId}:${date}`;
    const used = this.state.quotas[key] ?? 0;
    if (used >= limit) return false;
    this.state.quotas[key] = used + 1;
    this.save();
    return true;
  }

  public refundQuota(userId: string): void {
    const date = getTodayIsoDate();
    const key = `${userId}:${date}`;
    const used = this.state.quotas[key] ?? 0;
    if (used > 0) {
      this.state.quotas[key] = used - 1;
      this.save();
    }
  }

  public addAnalysis(record: JobAnalysisRecord): void {
    this.state.analyses.unshift(record);
    this.save();
  }

  public getAnalysesForUser(userId: string): JobAnalysisRecord[] {
    return this.state.analyses.filter((a) => a.userId === userId);
  }

  public getAnalysisById(userId: string, analysisId: string): JobAnalysisRecord | null {
    return (
      this.state.analyses.find((a) => a.userId === userId && a.id === analysisId) ??
      null
    );
  }

  public markAnalysisAdded(
    userId: string,
    analysisId: string,
    applicationId: string
  ): void {
    const target = this.state.analyses.find(
      (a) => a.userId === userId && a.id === analysisId
    );
    if (target) {
      target.addedApplicationId = applicationId;
      this.save();
    }
  }

  public deleteAnalysis(userId: string, analysisId: string): boolean {
    const before = this.state.analyses.length;
    this.state.analyses = this.state.analyses.filter(
      (a) => !(a.userId === userId && a.id === analysisId)
    );
    if (this.state.analyses.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  public clearHistory(userId: string): number {
    const before = this.state.analyses.length;
    this.state.analyses = this.state.analyses.filter((a) => a.userId !== userId);
    const removed = before - this.state.analyses.length;
    if (removed > 0) {
      this.save();
    }
    return removed;
  }

  public getApplicationsForUser(userId: string): ApplicationRecord[] {
    return this.state.applications
      .filter((a) => a.userId === userId)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  public getApplicationById(userId: string, id: string): ApplicationRecord | null {
    return (
      this.state.applications.find((a) => a.userId === userId && a.id === id) ?? null
    );
  }

  public addApplication(record: ApplicationRecord): void {
    this.state.applications.unshift(record);
    this.save();
  }

  public updateApplication(
    userId: string,
    id: string,
    patch: Partial<Pick<ApplicationRecord, 'colonne' | 'notes' | 'dateLimite' | 'lieu'>>
  ): ApplicationRecord | null {
    const target = this.state.applications.find(
      (a) => a.userId === userId && a.id === id
    );
    if (!target) return null;
    if (patch.colonne !== undefined) target.colonne = patch.colonne;
    if (patch.notes !== undefined) target.notes = patch.notes;
    if (patch.dateLimite !== undefined) target.dateLimite = patch.dateLimite;
    if (patch.lieu !== undefined) target.lieu = patch.lieu;
    target.updatedAt = new Date().toISOString();
    this.save();
    return target;
  }

  public deleteApplication(userId: string, id: string): boolean {
    const before = this.state.applications.length;
    this.state.applications = this.state.applications.filter(
      (a) => !(a.userId === userId && a.id === id)
    );
    if (this.state.applications.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  public deleteAccount(userId: string): void {
    this.state.users = this.state.users.filter((u) => u.id !== userId);
    this.state.sessions = this.state.sessions.filter((s) => s.userId !== userId);
    delete this.state.resumes[userId];
    delete this.state.preferences[userId];
    this.state.analyses = this.state.analyses.filter((a) => a.userId !== userId);
    this.state.applications = this.state.applications.filter((a) => a.userId !== userId);
    for (const key of Object.keys(this.state.quotas)) {
      if (key.startsWith(`${userId}:`)) {
        delete this.state.quotas[key];
      }
    }
    this.save();
  }
}
