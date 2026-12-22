import fs from 'node:fs';
import path from 'node:path';
import { buildProjectZipBuffer } from '../server/zipBuilder.ts';

async function main() {
  const outPath = path.resolve(process.cwd(), 'capstage-job-tracker-agent.zip');
  const buffer = await buildProjectZipBuffer(process.cwd());
  fs.writeFileSync(outPath, buffer);
  console.log(`ZIP généré : ${outPath} (${buffer.byteLength} octets)`);
}

main().catch((err) => {
  console.error('Erreur génération ZIP :', err);
  process.exit(1);
});
