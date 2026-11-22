/**
 * npm run garmin:backfill-indoor
 * Records distance/duration of every Garmin indoor ride in the history (list summaries only, no
 * downloads), so the indoor bike's chain usage covers rides synced before this was tracked.
 */
import { bootstrap } from '../bootstrap.ts';
import { loadConfig } from '../config.ts';

const services = await bootstrap(loadConfig());
if (!services.garminSync) {
  console.error('GARMIN_API_KEY is not set in .env');
  process.exit(1);
}
const r = await services.garminSync.backfillIndoor();
console.log(`${r.seen} Garmin activities checked, ${r.indoor} indoor ride(s) recorded.`);
services.db.close();
