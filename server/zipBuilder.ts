import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  '.next',
  '.git',
  '.data',
  'coverage',
  'playwright-report',
  'test-results',
  'build',
]);

function shouldExcludeFile(relativePath: string): boolean {
  const base = path.basename(relativePath);
  if (base === '.DS_Store' || base.endsWith('.zip') || base.endsWith('.log')) {
    return true;
  }
  // Exclut tout fichier .env contenant potentiellement des secrets, mais conserve .env.example
  if (base.startsWith('.env') && base !== '.env.example') {
    return true;
  }
  return false;
}

function collectFiles(rootDir: string, currentDir: string, zip: JSZip): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const absPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, absPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      collectFiles(rootDir, absPath, zip);
    } else if (entry.isFile()) {
      if (shouldExcludeFile(relPath)) continue;
      const content = fs.readFileSync(absPath);
      zip.file(relPath, content);
    }
  }
}

export async function buildProjectZipBuffer(rootDir = process.cwd()): Promise<Buffer> {
  const zip = new JSZip();
  collectFiles(rootDir, rootDir, zip);
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
