/**
 * Ties the pure matching logic to the database: assigning new rides, full rebuilds, manual edits
 * and naming.
 */
import { randomUUID } from 'node:crypto';
import { nameClimbs } from '../climbs/naming.ts';
import type { DB } from '../db/connection.ts';
import { stmt } from '../db/stmt.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { haversineM } from '../geo/geo.ts';
import { logger } from '../logger.ts';
import { getRide, loadAllShapes, loadShape } from '../rides/repo.ts';
import {
  TrackCache,
  clusterRides,
  compareRides,
  findBestRoute,
  medoid,
  type RideShape,
} from './clustering.ts';
import type { Geocoder } from './geocoder.ts';
import {
  LOOP_MAX_GAP_M,
  fallbackName,
  farthestPoint,
  geoName,
  pickTitleName,
  uniqueName,
} from './naming.ts';
import * as plannedRepo from './plannedRepo.ts';
import { parseRatedName, type RouteSurface } from './rating.ts';
import * as routes from './routeRepo.ts';
import { DEFAULT_MATCH_SETTINGS, findDeviations, type MatchSettings } from './similarity.ts';

export class RouteService {
  #db: DB;
  #settings: MatchSettings;
  #geocoder: Geocoder;

  constructor(db: DB, geocoder: Geocoder, settings: MatchSettings = DEFAULT_MATCH_SETTINGS) {
    this.#db = db;
    this.#geocoder = geocoder;
    this.#settings = settings;
  }

  get settings(): MatchSettings {
    return this.#settings;
  }

  /**
   * Puts a (new) ride on its best matching route, or starts a new route. Synchronous so it can run
   * inside the import transaction. Returns the route id.
   */
  assignRide(rideId: string): string | null {
    const db = this.#db;
    const shape = loadShape(db, rideId);
    if (!shape) return null;
    const cache = new TrackCache(this.#settings.toleranceM);
    const candidates = routes
      .candidateRoutes(db, routes.rideCells(db, rideId))
      .filter((c) => c.referenceRideId !== rideId)
      .map((c) => ({ routeId: c.routeId, reference: loadShape(db, c.referenceRideId) }))
      .filter((c): c is { routeId: string; reference: RideShape } => c.reference !== null);

    const match = findBestRoute(shape, candidates, this.#settings, cache);
    if (match) {
      routes.assignRideToRoute(db, rideId, match.routeId, match, 'auto');
      this.recenterRoute(match.routeId, cache);
      return match.routeId;
    }
    const routeId = randomUUID();
    routes.createRoute(db, routeId, rideId);
    routes.assignRideToRoute(db, rideId, routeId, { score: 1, direction: 'forward' }, 'auto');
    return routeId;
  }

  /** Recomputes the route's reference (medoid) and every member's similarity to it. */
  recenterRoute(routeId: string, cache = new TrackCache(this.#settings.toleranceM)): void {
    const db = this.#db;
    const members = routes
      .routeMemberIds(db, routeId)
      .map((id) => loadShape(db, id))
      .filter((s): s is RideShape => s !== null);
    if (members.length === 0) {
      routes.deleteRoute(db, routeId);
      return;
    }
    const reference = medoid(members, this.#settings, cache);
    routes.setReference(db, routeId, reference.id);
    for (const m of members) {
      const cmp = compareRides(m, reference, this.#settings, cache);
      stmt(db, `UPDATE rides SET route_similarity = ?, route_direction = ? WHERE id = ?`).run(
        cmp.score,
        cmp.direction,
        m.id
      );
    }
  }

  /**
   * Re-clusters all rides from scratch. Manual assignments stay together, existing route ids (and
   * their names) are reused for the clusters that share most rides with them.
   */
  rebuild(): { routes: number; rides: number; ms: number } {
    const db = this.#db;
    const started = Date.now();
    const shapes = loadAllShapes(db);
    const manual = stmt(
      db,
      `SELECT id, route_id FROM rides WHERE route_assignment = 'manual' AND route_id IS NOT NULL`
    ).all() as Array<{ id: string; route_id: string }>;
    const fixed = new Map(manual.map((m) => [m.id, m.route_id]));
    const clusters = clusterRides(shapes, this.#settings, fixed);

    const oldRoutes = new Map(routes.listRouteRows(db).map((r) => [r.id, r]));
    const previous = new Map<string, string>(); // ride -> old route
    for (const r of stmt(
      db,
      `SELECT id, route_id FROM rides WHERE route_id IS NOT NULL`
    ).all() as Array<{
      id: string;
      route_id: string;
    }>) {
      previous.set(r.id, r.route_id);
    }

    db.transaction(() => {
      // Manually pinned groups keep their route id; then the biggest clusters pick theirs.
      const usedOld = new Set(clusters.flatMap((c) => (c.fixedKey ? [c.fixedKey] : [])));
      const ordered = [...clusters].sort(
        (a, b) =>
          Number(!!b.fixedKey) - Number(!!a.fixedKey) ||
          b.members.length - a.members.length ||
          a.key.localeCompare(b.key)
      );
      const origins = new Map<string, string[]>(); // route -> old routes of its rides
      for (const c of ordered) {
        const votes = new Map<string, number>();
        for (const m of c.members) {
          const old = previous.get(m.rideId);
          if (old && !usedOld.has(old)) votes.set(old, (votes.get(old) ?? 0) + 1);
        }
        const reused =
          c.fixedKey ??
          [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
        const routeId = reused ?? randomUUID();
        if (reused) {
          usedOld.add(reused);
          routes.setReference(db, reused, c.referenceId);
        } else {
          routes.createRoute(db, routeId, c.referenceId);
        }
        for (const m of c.members) {
          const assignment = fixed.has(m.rideId) ? 'manual' : 'auto';
          routes.assignRideToRoute(db, m.rideId, routeId, m, assignment);
        }
        origins.set(
          routeId,
          c.members.flatMap((m) => previous.get(m.rideId) ?? [])
        );
      }
      routes.deleteEmptyRoutes(db);
      for (const [routeId, from] of origins) {
        for (const old of new Set(from)) {
          if (!routes.getRoute(db, old)) this.#inheritRating(oldRoutes.get(old), routeId);
        }
      }
    })();

    const ms = Date.now() - started;
    logger.info(`Route rebuild: ${shapes.length} rides → ${clusters.length} routes in ${ms} ms`);
    return { routes: clusters.length, rides: shapes.length, ms };
  }

  // ---- manual edits ---------------------------------------------------------------------------

  /** Moves a ride to another route, or to a new route of its own when `targetRouteId` is null. */
  moveRide(rideId: string, targetRouteId: string | null): string {
    const db = this.#db;
    const ride = getRide(db, rideId);
    if (!ride) throw new NotFoundError('Ride not found');
    if (targetRouteId && !routes.getRoute(db, targetRouteId))
      throw new NotFoundError('Route not found');
    return db.transaction(() => {
      const from = ride.route_id;
      const fromRow = from ? routes.getRoute(db, from) : undefined;
      let target = targetRouteId;
      if (!target) {
        target = randomUUID();
        routes.createRoute(db, target, rideId);
      }
      // Pin the whole target route: the user decided these rides belong together.
      stmt(db, `UPDATE rides SET route_assignment = 'manual' WHERE route_id = ?`).run(target);
      routes.assignRideToRoute(db, rideId, target, null, 'manual');
      this.recenterRoute(target);
      if (from && from !== target) {
        this.recenterRoute(from);
        if (!routes.getRoute(db, from)) this.#inheritRating(fromRow, target);
      }
      return target;
    })();
  }

  /** Merges `sourceId` into `targetId`; the merged rides count as manually assigned. */
  mergeRoutes(sourceId: string, targetId: string): void {
    const db = this.#db;
    if (sourceId === targetId) return;
    const source = routes.getRoute(db, sourceId);
    if (!source || !routes.getRoute(db, targetId)) {
      throw new NotFoundError('Route not found');
    }
    db.transaction(() => {
      stmt(
        db,
        `UPDATE rides SET route_id = ?, route_assignment = 'manual' WHERE route_id IN (?, ?)`
      ).run(targetId, sourceId, targetId);
      routes.deleteRoute(db, sourceId);
      this.#inheritRating(source, targetId);
      this.recenterRoute(targetId);
    })();
  }

  /** Renames a route. A rating typed in front ("5SG …") is stored as such, not as part of the name. */
  rename(routeId: string, name: string): void {
    const db = this.#db;
    const route = routes.getRoute(db, routeId);
    if (!route) throw new NotFoundError('Route not found');
    const rated = parseRatedName(name);
    const next = (rated ? rated.rest || route.name : null) ?? name.trim();
    if (routes.isNameTaken(db, next, routeId))
      throw new ConflictError('Another route already has this name');
    routes.setRouteName(db, routeId, next, 'user');
    if (rated) this.rate(routeId, rated.surface ? rated : { stars: rated.stars });
  }

  /** The user's rating; fields left out stay as they are, null clears them. */
  rate(routeId: string, patch: { stars?: number | null; surface?: RouteSurface | null }): void {
    const db = this.#db;
    const route = routes.getRoute(db, routeId);
    if (!route) throw new NotFoundError('Route not found');
    const { stars = route.stars, surface = route.surface } = patch;
    routes.setRouteRating(db, routeId, { stars, surface }, 'user');
  }

  /** Takes over a rating read from a name, unless the user rated the route by hand. */
  #rateFromName(route: routes.RouteRow, rated: ReturnType<typeof parseRatedName>): boolean {
    if (!rated || route.rating_source === 'user') return false;
    if (route.stars === rated.stars && route.surface === rated.surface) return false;
    routes.setRouteRating(this.#db, route.id, rated, 'name');
    return true;
  }

  /** An unrated route keeps the rating of a route that was absorbed into it. */
  #inheritRating(from: routes.RouteRow | undefined, intoId: string): void {
    const into = routes.getRoute(this.#db, intoId);
    if (!from?.rating_source || !into || into.rating_source) return;
    routes.setRouteRating(this.#db, intoId, from, from.rating_source);
  }

  // ---- planned-route suggestions (explicit user decisions only) --------------------------------

  /**
   * The user accepted a suggested planned route: the group takes its name (protected like a
   * manual rename) and rating and is linked to it, so its rides show the planned route.
   */
  acceptPlannedName(routeId: string, plannedRouteId: string, score: number | null = null): string {
    const db = this.#db;
    const route = routes.getRoute(db, routeId);
    if (!route) throw new NotFoundError('Route not found');
    const planned = plannedRepo.getPlannedRoute(db, plannedRouteId);
    if (!planned?.name?.trim()) throw new NotFoundError('Planned route not found');
    return db.transaction(() => {
      plannedRepo.saveDecision(db, routeId, plannedRouteId, 'accepted', score);
      const rated = parseRatedName(planned.name);
      this.#rateFromName(route, rated);
      const name = uniqueName(rated?.rest || planned.name!.trim(), (n) =>
        routes.isNameTaken(db, n, routeId)
      );
      routes.setRouteName(db, routeId, name, 'user');
      return name;
    })();
  }

  /** The user rejected a suggested pair: it is never suggested again. */
  rejectPlannedName(routeId: string, plannedRouteId: string, score: number | null = null): void {
    const db = this.#db;
    if (!routes.getRoute(db, routeId)) throw new NotFoundError('Route not found');
    if (!plannedRepo.getPlannedRoute(db, plannedRouteId))
      throw new NotFoundError('Planned route not found');
    plannedRepo.saveDecision(db, routeId, plannedRouteId, 'rejected', score);
  }

  /** Removes an accepted planned-route label; the (user) name stays. */
  unlinkPlannedRoute(routeId: string): void {
    if (!plannedRepo.removeAcceptedLink(this.#db, routeId)) {
      throw new NotFoundError('Route has no planned route');
    }
  }

  // ---- deviations -----------------------------------------------------------------------------

  deviation(rideId: string) {
    const db = this.#db;
    const ride = getRide(db, rideId);
    if (!ride) throw new NotFoundError('Ride not found');
    const route = ride.route_id ? routes.getRoute(db, ride.route_id) : undefined;
    if (!route?.reference_ride_id || route.reference_ride_id === rideId) {
      return {
        routeId: route?.id ?? null,
        referenceRideId: route?.reference_ride_id ?? null,
        detours: [],
        skipped: [],
        detourLengthM: 0,
        skippedLengthM: 0,
      };
    }
    const a = loadShape(db, rideId);
    const b = loadShape(db, route.reference_ride_id);
    if (!a || !b) throw new NotFoundError('Ride geometry missing');
    return {
      routeId: route.id,
      referenceRideId: b.id,
      ...findDeviations(a.line, b.line, this.#settings),
    };
  }

  // ---- naming ---------------------------------------------------------------------------------

  /**
   * Gives every route without a user-chosen name the best automatic name: a custom ride title if
   * any member has one, else place names, else a fallback. Names climbs too. Async because of geocoding; never runs
   * inside a transaction.
   */
  async nameRoutes(): Promise<number> {
    const db = this.#db;
    let changed = 0;
    for (const route of routes.routesNeedingName(db)) {
      const members = routes.memberTitles(db, route.id);
      if (members.length === 0) continue;
      const titleName = pickTitleName(
        members.map((m) => ({ title: m.title, time: Date.parse(m.t) || 0 }))
      );
      let next: { name: string; source: routes.NameSource } | null;

      if (titleName) {
        const rated = parseRatedName(titleName);
        if (this.#rateFromName(route, rated)) changed++;
        next = { name: rated?.rest || titleName, source: 'title' };
      } else if (route.name_source === 'geo' && route.name) {
        continue; // stable: don't re-geocode routes that already have a place name
      } else {
        next = await this.#placeBasedName(route.reference_ride_id, members[0]?.bike_type ?? null);
      }
      if (!next) continue;
      const base = next.name;
      if (
        route.name &&
        (route.name === base || route.name.startsWith(`${base} (`)) &&
        route.name_source === next.source
      ) {
        continue;
      }
      const name = uniqueName(base, (n) => routes.isNameTaken(db, n, route.id));
      routes.setRouteName(db, route.id, name, next.source);
      changed++;
    }
    await nameClimbs(db, this.#geocoder);
    return changed;
  }

  async #placeBasedName(
    referenceRideId: string | null,
    bikeType: string | null
  ): Promise<{ name: string; source: routes.NameSource } | null> {
    if (!referenceRideId) return null;
    const shape = loadShape(this.#db, referenceRideId);
    if (!shape || shape.line.length === 0) return null;
    const start = shape.line[0]!;
    const end = shape.line[shape.line.length - 1]!;
    const isLoop = haversineM(start.lat, start.lng, end.lat, end.lng) < LOOP_MAX_GAP_M;
    const far = farthestPoint(shape.line);
    const startPlace = await this.#geocoder.placeName(start.lat, start.lng);
    if (!startPlace) return { name: fallbackName(shape.lengthM, bikeType), source: 'fallback' };
    const farPlace = await this.#geocoder.placeName(far.lat, far.lng);
    const endPlace = isLoop ? null : await this.#geocoder.placeName(end.lat, end.lng);
    return {
      name: geoName({ startPlace, farPlace, endPlace, isLoop, lengthM: shape.lengthM }),
      source: 'geo',
    };
  }
}
