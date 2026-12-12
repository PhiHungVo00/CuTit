import { createDbProvider, schema } from '../dist/db/client.js';

/** DB PGlite trong bộ nhớ đã migrate xong, cho test kho nội dung. */
export async function memDb() {
  const provider = createDbProvider({ DATABASE_URL: undefined, PGLITE_DIR: 'memory://' });
  const db = await provider.get();
  return { db, schema, close: () => provider.close() };
}
