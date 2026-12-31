import { DOWNLOAD_LIMIT, LimitedDownload } from './limited-download.js';
import { loadEnv } from './load-env.js';
import { importOverture } from './overture-places.js';
import { PrismaService } from './prisma.service.js';

const MIB = 1024 * 1024;

// The only code that contacts Overture, and it only runs when somebody starts it.
loadEnv();
const prisma = new PrismaService();
const download = new LimitedDownload(fetch);
try {
  console.log('Importing the software companies of Ankara from Overture…');
  const { release, imported, unusable } = await importOverture(
    prisma,
    download,
  );
  console.log(`Imported ${imported} companies of the release ${release}.`);
  if (unusable > 0) console.log(`Left out ${unusable} unusable records.`);
} catch (error) {
  console.error('The import failed, the earlier companies are unchanged.');
  console.error(error);
  process.exitCode = 1;
} finally {
  const downloaded = (download.received / MIB).toFixed(1);
  const limit = DOWNLOAD_LIMIT / MIB;
  console.log(`Downloaded ${downloaded} MiB of at most ${limit} MiB.`);
  await prisma.$disconnect();
}
