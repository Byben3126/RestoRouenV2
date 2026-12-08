import 'dotenv/config';

import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'crypto';
import { Client } from 'pg';

import { v2Id } from './v1-ids';

const MAX_SIZE = 10 * 1024 * 1024;

const TYPES = [
  {
    mimeType: 'image/jpeg',
    extension: 'jpg',
    matches: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mimeType: 'image/png',
    extension: 'png',
    matches: (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  },
  {
    mimeType: 'image/webp',
    extension: 'webp',
    matches: (b: Buffer) =>
      b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  },
];

type Image = { body: Buffer; mimeType: string; extension: string };

async function download(url: string): Promise<Image> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  if (body.length > MAX_SIZE) throw new Error(`${(body.length / 1024 / 1024).toFixed(1)} Mo`);
  const type = TYPES.find((t) => t.matches(body));
  if (!type) throw new Error('type non pris en charge');
  return { body, mimeType: type.mimeType, extension: type.extension };
}

function parseImages(images: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(images ?? '[]');
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable ${name} manquante`);
  return value;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function main() {
  const mode = process.argv[2];
  if (mode !== '--check' && mode !== '--run') {
    throw new Error('Usage : migrate-v1-images.ts --check | --run');
  }
  const apiUrl = requireEnv('V1_API_URL').replace(/\/$/, '');
  const bucket = mode === '--run' ? requireEnv('S3_BUCKET') : '';
  const s3 = new S3Client({ region: process.env.AWS_REGION });

  const v1 = new Client({ connectionString: requireEnv('V1_DATABASE_URL') });
  await v1.connect();
  const v1Restaurants = await v1
    .query<{ id: number; images: string | null }>(
      `select id, images from restaurant where images is not null order by id`,
    )
    .then((result) => result.rows)
    .finally(() => v1.end());

  const v2 = new Client({ connectionString: requireEnv('DATABASE_URL') });
  await v2.connect();
  try {
    const { rows } = await v2.query<{ id: string; user_id: string }>(
      `select id, user_id from restaurant where id = any($1)`,
      [v1Restaurants.map((r) => v2Id('restaurant', r.id))],
    );
    const v2Restaurants = new Map(rows.map((r) => [r.id, r]));

    let copied = 0;
    const problems: string[] = [];
    for (const r of v1Restaurants) {
      const paths = parseImages(r.images);
      if (!paths.length) continue;

      const target = v2Restaurants.get(v2Id('restaurant', r.id));
      if (!target) {
        problems.push(`restaurant ${r.id} : absent de la V2 (${paths.length} images)`);
        continue;
      }

      const images: Image[] = [];
      for (const path of paths) {
        const url = /^https?:\/\//.test(path) ? path : `${apiUrl}${path}`;
        try {
          images.push(await download(url));
        } catch (error) {
          problems.push(`restaurant ${r.id} : ${path} (${message(error)})`);
        }
      }
      if (images.length < paths.length) continue;

      if (mode === '--run') {
        const medias: (Image & { id: string; key: string })[] = [];
        for (const image of images) {
          const key = `${target.user_id}/${randomUUID()}.${image.extension}`;
          await s3.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: key,
              Body: image.body,
              ContentType: image.mimeType,
            }),
          );
          medias.push({ id: randomUUID(), key, ...image });
        }

        await v2.query('begin');
        try {
          await v2.query(`delete from restaurant_medias where restaurant_id = $1`, [target.id]);
          for (const media of medias) {
            await v2.query(
              `insert into media (id, key, owner_id, mime_type, size, status, created_at)
              values ($1, $2, $3, $4, $5, 'confirmed', now())`,
              [media.id, media.key, target.user_id, media.mimeType, media.body.length],
            );
            await v2.query(
              `insert into restaurant_medias (restaurant_id, media_id) values ($1, $2)`,
              [target.id, media.id],
            );
          }
          await v2.query('commit');
        } catch (error) {
          await v2.query('rollback');
          throw error;
        }
      }

      copied += images.length;
      console.log(
        `restaurant ${r.id} : ${images.length} images ${mode === '--run' ? 'copiées' : 'OK'}`,
      );
    }

    console.log(`\n${copied} images ${mode === '--run' ? 'copiées' : 'prêtes à copier'}`);
    if (problems.length) {
      console.log(`\n── Problèmes, restaurant ignoré (${problems.length}) ──`);
      for (const problem of problems) console.log(`  ${problem}`);
    }
  } finally {
    await v2.end();
  }
}

main().catch((error: unknown) => {
  console.error(`\n${message(error)}`);
  process.exit(1);
});
