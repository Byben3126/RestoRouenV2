import { INestApplication } from '@nestjs/common';

import { MikroORM, RequestContext } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';

import { Media, MediaStatus } from '../src/modules/media/entities/media.entity';
import { MediaService } from '../src/modules/media/media.service';
import { S3Service } from '../src/modules/media/s3.service';
import { Restaurant } from '../src/modules/restaurant/entities/restaurant.entity';
import { Reward } from '../src/modules/reward/entities/reward.entity';
import {
  TEST_USER_ID,
  cleanBaseFixtures,
  createTestApp,
  seedBaseFixtures,
} from './helpers/app.helper';

const mockS3Service = {
  getPresignedUploadUrl: jest.fn().mockResolvedValue('https://s3.test/upload'),
  exists: jest.fn().mockResolvedValue(true),
  deleteMany: jest.fn().mockResolvedValue(undefined),
  getCloudfrontUrl: jest.fn((key: string) => `https://cdn.test/${key}`),
};

describe('Media purge (integration)', () => {
  let app: INestApplication;
  let orm: MikroORM;
  let em: EntityManager;
  let restaurantId: string;

  const TWO_DAYS_AGO = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

  const createMedia = (name: string, status: MediaStatus, createdAt: Date) =>
    em.fork().create(Media, {
      key: `${TEST_USER_ID}/${name}.jpg`,
      ownerId: TEST_USER_ID,
      status,
      createdAt,
    });

  beforeAll(async () => {
    const ctx = await createTestApp({
      extraOverrides: (builder) => builder.overrideProvider(S3Service).useValue(mockS3Service),
    });
    app = ctx.app;
    orm = ctx.orm;
    em = ctx.em;
    ({ restaurantId } = await seedBaseFixtures(em));
  });

  afterAll(async () => {
    await em.fork().nativeDelete(Reward, { restaurant: restaurantId });
    await em.fork().nativeDelete(Media, { ownerId: TEST_USER_ID });
    await cleanBaseFixtures(em, restaurantId);
    await app.close();
  });

  it('deletes old pending and unattached medias, from S3 then the database', async () => {
    const fork = em.fork();
    const media = {
      oldPending: createMedia('old-pending', MediaStatus.PENDING, TWO_DAYS_AGO),
      recentPending: createMedia('recent-pending', MediaStatus.PENDING, new Date()),
      oldOrphan: createMedia('old-orphan', MediaStatus.CONFIRMED, TWO_DAYS_AGO),
      recentOrphan: createMedia('recent-orphan', MediaStatus.CONFIRMED, new Date()),
      onRestaurant: createMedia('on-restaurant', MediaStatus.CONFIRMED, TWO_DAYS_AGO),
      onReward: createMedia('on-reward', MediaStatus.CONFIRMED, TWO_DAYS_AGO),
    };
    for (const item of Object.values(media)) fork.persist(item);
    const restaurant = await fork.findOneOrFail(Restaurant, restaurantId);
    restaurant.mediaIds = [media.onRestaurant.id];
    fork.create(Reward, {
      restaurant,
      name: 'Café offert',
      pointRequired: 10,
      medias: [media.onReward],
    } as any);
    await fork.flush();

    await RequestContext.create(orm.em, () => app.get(MediaService).purgeOrphans());

    const deletedKeys = (mockS3Service.deleteMany.mock.calls as string[][][]).flat(2);
    expect(deletedKeys).toEqual(
      expect.arrayContaining([media.oldPending.key, media.oldOrphan.key]),
    );
    for (const kept of [
      media.recentPending,
      media.recentOrphan,
      media.onRestaurant,
      media.onReward,
    ])
      expect(deletedKeys).not.toContain(kept.key);

    const remaining = await em.fork().find(Media, { ownerId: TEST_USER_ID });
    expect(remaining.map((m) => m.key).sort()).toEqual(
      [media.recentPending, media.recentOrphan, media.onRestaurant, media.onReward]
        .map((m) => m.key)
        .sort(),
    );
  });
});
