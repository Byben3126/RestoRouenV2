import { Migrator } from '@mikro-orm/migrations';
import { MikroORM } from '@mikro-orm/postgresql';
import { join } from 'node:path';

const BASELINE = 'Migration20261205204609';

async function migrate() {
  const orm = await MikroORM.init({
    clientUrl: process.env.DATABASE_URL,
    entities: [],
    discovery: { warnWhenNoEntities: false },
    migrations: { path: join(__dirname, 'infrastructure/database/migrations') },
    extensions: [Migrator],
  });

  try {
    const migrator = orm.getMigrator();
    const executed = await migrator.getExecutedMigrations();
    if (executed.length === 0) {
      const [{ exists }] = await orm.em
        .getConnection()
        .execute<{ exists: boolean }[]>(`select to_regclass('public.user') is not null as exists`);
      if (exists) {
        await orm.em
          .getConnection()
          .execute('insert into mikro_orm_migrations (name) values (?)', [BASELINE]);
        console.log(`${BASELINE} marquée comme exécutée (schéma déjà en place)`);
      }
    }

    const applied = await migrator.up();
    console.log(`${applied.length} migration(s) appliquée(s)`);
  } finally {
    await orm.close();
  }
}

migrate().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
