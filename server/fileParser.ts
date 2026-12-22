import mammoth from 'mammoth';
import { MAX_CV_TEXT_LENGTH, MAX_FILE_SIZE_BYTES } from '../src/shared/types.ts';

export class FileParseError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'FileParseError';
    this.statusCode = statusCode;
  }
}

const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46]); // %PDF
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK.. (DOCX)

function isValidExtension(fileName: string): 'pdf' | 'docx' | 'txt' | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'txt';
  return null;
}

export function sanitizeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() || 'cv.txt';
  return base.replace(/[^\w.\- ()éèêëàâäîïôöùûüç]/gi, '_').slice(0, 120) || 'cv.txt';
}

export async function extractResumeText(params: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<{ fileName: string; mimeType: string; text: string }> {
  const safeName = sanitizeFileName(params.fileName);

  if (params.buffer.byteLength === 0) {
    throw new FileParseError('Le fichier est vide.', 400);
  }
  if (params.buffer.byteLength > MAX_FILE_SIZE_BYTES) {
    throw new FileParseError('Le fichier dépasse la taille maximale autorisée de 5 Mo.', 413);
  }

  const ext = isValidExtension(safeName);
  const mime = (params.mimeType || '').toLowerCase();

  let detected: 'pdf' | 'docx' | 'txt' | null = ext;
  if (!detected) {
    if (mime === 'application/pdf') detected = 'pdf';
    else if (
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      detected = 'docx';
    } else if (mime.startsWith('text/')) {
      detected = 'txt';
    }
  }

  if (!detected) {
    throw new FileParseError(
      'Format non pris en charge. Importez un fichier PDF, DOCX ou texte (.txt).',
      415
    );
  }

  let text = '';

  if (detected === 'pdf') {
    if (params.buffer.byteLength < 4 || !params.buffer.subarray(0, 4).equals(PDF_MAGIC)) {
      throw new FileParseError('Fichier PDF illisible ou corrompu (signature invalide).', 422);
    }
    try {
      const { extractText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(params.buffer));
      const result = await extractText(pdf, { mergePages: true });
      text = Array.isArray(result.text) ? result.text.join('\n') : String(result.text || '');
    } catch {
      throw new FileParseError(
        'Impossible de lire le contenu de ce PDF. Vérifiez qu’il n’est pas protégé par mot de passe ou scanné en image.',
        422
      );
    }
  } else if (detected === 'docx') {
    if (params.buffer.byteLength < 4 || !params.buffer.subarray(0, 4).equals(ZIP_MAGIC)) {
      throw new FileParseError('Fichier DOCX illisible ou corrompu (signature invalide).', 422);
    }
    try {
      const result = await mammoth.extractRawText({ buffer: params.buffer });
      text = result.value || '';
    } catch {
      throw new FileParseError(
        'Impossible de lire ce fichier DOCX. Exportez-le au format texte ou PDF.',
        422
      );
    }
  } else {
    // TXT / MD: reject likely binary buffers containing null bytes
    if (params.buffer.subarray(0, 1024).includes(0)) {
      throw new FileParseError('Le fichier texte semble contenir des données binaires illisibles.', 422);
    }
    text = params.buffer.toString('utf8');
  }

  const cleaned = text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();

  if (cleaned.length < 40) {
    throw new FileParseError(
      'Texte extrait insuffisant (minimum 40 caractères). Vérifiez que votre CV contient du texte sélectionnable.',
      422
    );
  }

  return {
    fileName: safeName,
    mimeType:
      detected === 'pdf'
        ? 'application/pdf'
        : detected === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'text/plain',
    text: cleaned.slice(0, MAX_CV_TEXT_LENGTH),
  };
}
