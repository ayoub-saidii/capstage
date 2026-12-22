import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';
import { MAX_JOB_TEXT_LENGTH } from '../src/shared/types.ts';

const MAX_FETCH_BYTES = 2 * 1024 * 1024; // 2 Mo
const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

/**
 * Vérifie qu'une adresse IPv4 n'est pas privée, loopback, link-local,
 * réservée, multicast ou métadonnées cloud.
 */
export function isBlockedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

/**
 * Vérifie qu'une adresse IPv6 n'est pas loopback, locale, privée ou mappée vers une IPv4 interdite.
 */
export function isBlockedIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  const v4Mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Mapped) {
    return isBlockedIPv4(v4Mapped[1]);
  }
  // IPv4-mapped hex form ::ffff:xxxx:xxxx
  const v4MappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (v4MappedHex) {
    const hi = parseInt(v4MappedHex[1], 16);
    const lo = parseInt(v4MappedHex[2], 16);
    const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isBlockedIPv4(dotted);
  }
  // Unique Local Addresses fc00::/7 (fc.. / fd..)
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  // Link-local fe80::/10
  if (
    lower.startsWith('fe8') ||
    lower.startsWith('fe9') ||
    lower.startsWith('fea') ||
    lower.startsWith('feb')
  ) {
    return true;
  }
  // Multicast ff00::/8
  if (lower.startsWith('ff')) return true;
  // Documentation 2001:db8::/32
  if (lower.startsWith('2001:db8:') || lower.startsWith('2001:0db8:')) return true;
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isBlockedIPv4(ip);
  if (version === 6) return isBlockedIPv6(ip);
  return true;
}

export function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata'
  ) {
    return true;
  }
  return false;
}

export async function assertSafeRemoteUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfError('URL invalide.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfError('Seuls les protocoles HTTP et HTTPS sont autorisés.');
  }

  if (parsed.username || parsed.password) {
    throw new SsrfError('Les identifiants intégrés dans une URL sont interdits.');
  }

  const host = parsed.hostname;
  if (isBlockedHostname(host)) {
    throw new SsrfError('Accès refusé à une adresse locale ou interne.');
  }

  // Literal IP inside URL
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (net.isIP(bareHost) !== 0) {
    if (isBlockedIp(bareHost)) {
      throw new SsrfError('Accès refusé : adresse IP privée ou réservée.');
    }
    return parsed;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new SsrfError('Impossible de résoudre le nom de domaine du lien.');
  }

  if (!records || records.length === 0) {
    throw new SsrfError('Aucune adresse réseau trouvée pour ce domaine.');
  }

  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new SsrfError('Accès refusé : le domaine pointe vers une adresse privée ou réservée.');
    }
  }

  return parsed;
}

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

export class RemoteFetchError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'RemoteFetchError';
    this.statusCode = statusCode;
  }
}

export function extractPlainTextFromHtml(html: string): string {
  const $ = cheerio.load(html);
  $('script, style, noscript, iframe, svg, nav, footer, header, form').remove();
  const title = $('title').text().trim();
  const bodyText = ($('main, article, [role="main"]').first().text() || $('body').text() || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const combined = title && !bodyText.includes(title) ? `${title}\n\n${bodyText}` : bodyText;
  return combined.slice(0, MAX_JOB_TEXT_LENGTH);
}

/**
 * Récupère le texte brut d'une offre distante avec protection SSRF complète :
 * - protocoles http/https uniquement
 * - résolution DNS + blocage des IP privées/loopback/link-local à chaque redirection
 * - max 3 redirections manuelles
 * - timeout 8s et taille max 2 Mo
 */
export async function fetchJobPageSafely(
  initialUrl: string,
  options?: {
    fetchImpl?: typeof fetch;
    validateUrl?: (url: string) => Promise<URL>;
  }
): Promise<{ finalUrl: string; text: string }> {
  const doFetch = options?.fetchImpl ?? fetch;
  const validate = options?.validateUrl ?? assertSafeRemoteUrl;

  let currentUrl = (await validate(initialUrl)).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    let response: Response;
    try {
      response = await doFetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'CapStageBot/1.0 (+Student Portfolio Tracker)',
          Accept: 'text/html, text/plain;q=0.9, */*;q=0.1',
        },
      });
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new RemoteFetchError('Délai dépassé lors de la lecture du lien (8 s).', 504);
      }
      throw new RemoteFetchError("Lien inaccessible : impossible d'atteindre le serveur distant.", 502);
    }

    clearTimeout(timer);

    // Handle HTTP redirects manually with re-validation on every hop
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new RemoteFetchError('Redirection invalide renvoyée par le site distant.', 502);
      }
      if (hop === MAX_REDIRECTS) {
        throw new RemoteFetchError('Trop de redirections détectées (maximum 3).', 502);
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = (await validate(nextUrl)).toString();
      continue;
    }

    if (!response.ok) {
      throw new RemoteFetchError(
        `Le site distant a refusé la lecture (code HTTP ${response.status}). Collez le texte de l'offre directement.`,
        502
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('text/plain') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      throw new RemoteFetchError(
        "Le lien ne renvoie pas une page texte ou HTML lisible. Collez le texte de l'offre directement.",
        415
      );
    }

    const contentLength = Number(response.headers.get('content-length') || '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_FETCH_BYTES) {
      throw new RemoteFetchError('Page distante trop volumineuse (limite : 2 Mo).', 413);
    }

    // Stream read with hard byte cap
    const reader = response.body?.getReader();
    let rawBody = '';
    if (reader) {
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_FETCH_BYTES) {
          await reader.cancel();
          throw new RemoteFetchError('Page distante trop volumineuse (limite : 2 Mo).', 413);
        }
        chunks.push(value);
      }
      rawBody = Buffer.concat(chunks).toString('utf8');
    } else {
      rawBody = await response.text();
      if (Buffer.byteLength(rawBody, 'utf8') > MAX_FETCH_BYTES) {
        throw new RemoteFetchError('Page distante trop volumineuse (limite : 2 Mo).', 413);
      }
    }

    const text = contentType.includes('text/plain')
      ? rawBody.trim().slice(0, MAX_JOB_TEXT_LENGTH)
      : extractPlainTextFromHtml(rawBody);

    if (text.length < 40) {
      throw new RemoteFetchError(
        "Cette page contient trop peu de texte exploitable (peut-être générée en JavaScript). Collez l'offre manuellement.",
        422
      );
    }

    return { finalUrl: currentUrl, text };
  }

  throw new RemoteFetchError('Impossible de récupérer le contenu du lien.', 502);
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}
