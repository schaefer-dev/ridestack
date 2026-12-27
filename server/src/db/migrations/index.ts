import type { Migration } from '../migrate.ts';
import { baseline } from './001_baseline.ts';
import { tracksRoutesGarmin } from './002_tracks_routes_garmin.ts';
import { hammerhead } from './003_hammerhead.ts';
import { plannedRoutes } from './004_planned_routes.ts';
import { ridePower } from './005_ride_power.ts';
import { bikeMaintenance } from './006_bike_maintenance.ts';
import { indoorRides } from './007_indoor_rides.ts';
import { ratingsSpots } from './008_ratings_spots.ts';
import { climbs } from './009_climbs.ts';
import { rideSensors } from './010_ride_sensors.ts';

/** Append-only. Never edit a migration that has shipped; add a new one instead. */
export const migrations: readonly Migration[] = [
  baseline,
  tracksRoutesGarmin,
  hammerhead,
  plannedRoutes,
  ridePower,
  bikeMaintenance,
  indoorRides,
  ratingsSpots,
  climbs,
  rideSensors,
];
