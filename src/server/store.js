// Lưu phòng chơi: Postgres nếu có DATABASE_URL, nếu không thì ghi file JSON.
import fs from 'node:fs/promises';
import path from 'node:path';

function fileStore(dir) {
  const file = (code) => path.join(dir, `${code}.json`);
  return {
    kind: 'file',
    async init() { await fs.mkdir(dir, { recursive: true }); },
    async loadAll() {
      const rooms = [];
      for (const name of await fs.readdir(dir)) {
        if (!name.endsWith('.json')) continue;
        try { rooms.push(JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'))); }
        catch (e) { console.warn(`Bỏ qua file hỏng ${name}: ${e.message}`); }
      }
      return rooms;
    },
    async save(room) {
      const tmp = `${file(room.code)}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(room));
      await fs.rename(tmp, file(room.code));
    },
    async remove(code) { await fs.rm(file(code), { force: true }); },
  };
}

async function pgStore(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 3 });
  pool.on('error', (e) => console.error('Postgres:', e.message));
  return {
    kind: 'postgres',
    async init() { await pool.query('CREATE TABLE IF NOT EXISTS rooms (code text PRIMARY KEY, data jsonb NOT NULL)'); },
    async loadAll() { return (await pool.query('SELECT data FROM rooms')).rows.map((r) => r.data); },
    async save(room) {
      await pool.query('INSERT INTO rooms VALUES ($1, $2) ON CONFLICT (code) DO UPDATE SET data = $2', [room.code, JSON.stringify(room)]);
    },
    async remove(code) { await pool.query('DELETE FROM rooms WHERE code = $1', [code]); },
  };
}

export async function createStore({ databaseUrl, dataDir }) {
  const store = databaseUrl ? await pgStore(databaseUrl) : fileStore(dataDir);
  await store.init();
  return store;
}
