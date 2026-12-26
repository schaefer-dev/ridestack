import type { Migration } from '../migrate.ts';

const RATED_NAME = /^\s*([1-6])S([GR])?(?![\p{L}\p{N}])\s*/u;

const SPOT_TAG: Record<string, string> = {
  loose_gravel: 'loose_gravel',
  sand: 'loose_gravel',
  mud: 'mud',
  rocks: 'technical',
  roots: 'technical',
  technical: 'technical',
  steep: 'steep',
  traffic: 'traffic',
  poor_surface: 'poor_surface',
};

/**
 * - Stars and surface become route fields; until now they were a prefix of the name ("5SG …").
 * - Spots (one point, one tag) replace rated sections. Existing sections are copied as spots; the
 *   `sections` table stays as it was but is no longer used.
 */
export const ratingsSpots: Migration = {
  version: 8,
  name: 'ratings-spots',
  up(db) {
    db.exec(`
      ALTER TABLE routes ADD COLUMN stars INTEGER CHECK(stars BETWEEN 1 AND 6);
      ALTER TABLE routes ADD COLUMN surface TEXT CHECK(surface IN ('gravel', 'road'));
      ALTER TABLE routes ADD COLUMN rating_source TEXT CHECK(rating_source IN ('name', 'user'));

      CREATE TABLE spots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        tag TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const routes = db
      .prepare(`SELECT id, name, name_source FROM routes WHERE name IS NOT NULL ORDER BY id`)
      .all() as Array<{ id: string; name: string; name_source: string | null }>;
    const taken = db.prepare(`SELECT 1 FROM routes WHERE name = ? AND id != ?`);
    const update = db.prepare(
      `UPDATE routes SET name = ?, stars = ?, surface = ?, rating_source = ? WHERE id = ?`
    );
    for (const r of routes) {
      const m = RATED_NAME.exec(r.name);
      if (!m) continue;
      const rest = r.name.slice(m[0].length).trim() || r.name;
      let name = rest;
      for (let i = 2; taken.get(name, r.id); i++) name = `${rest} (${i})`;
      const surface = m[2] === 'G' ? 'gravel' : m[2] === 'R' ? 'road' : null;
      update.run(name, Number(m[1]), surface, r.name_source === 'user' ? 'user' : 'name', r.id);
    }

    const sections = db.prepare(`SELECT * FROM sections ORDER BY created_at, id`).all() as Array<{
      start_lat: number;
      start_lng: number;
      track_segment: string | null;
      rating: string | null;
      surface_tags: string | null;
      notes: string | null;
      created_at: string | null;
    }>;
    const insert = db.prepare(
      `INSERT INTO spots (lat, lng, tag, note, created_at)
       VALUES (?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`
    );
    for (const s of sections) {
      const line = json<Array<[number, number]>>(s.track_segment) ?? [];
      const [lat, lng] = line[Math.floor(line.length / 2)] ?? [s.start_lat, s.start_lng];
      const tag = (json<string[]>(s.surface_tags) ?? []).map((t) => SPOT_TAG[t]).find(Boolean);
      const good = s.rating === 'excellent' || s.rating === 'good';
      insert.run(lat, lng, tag ?? (good ? 'great' : 'poor_surface'), s.notes, s.created_at);
    }
  },
};

function json<T>(value: string | null): T | null {
  try {
    return value === null ? null : (JSON.parse(value) as T);
  } catch {
    return null;
  }
}
