import { EntityRepository, raw } from '@mikro-orm/postgresql';

import { Media, MediaStatus } from '../entities/media.entity';

export class MediaRepository extends EntityRepository<Media> {
  async findByOwner(ownerId: string): Promise<Media[]> {
    return this.find(
      { ownerId, status: MediaStatus.CONFIRMED },
      { orderBy: { createdAt: 'DESC' } },
    );
  }

  async findOrphansCreatedBefore(before: Date): Promise<Media[]> {
    return this.find({
      createdAt: { $lt: before },
      $or: [
        { status: MediaStatus.PENDING },
        {
          id: {
            $nin: raw(
              `select media_id from restaurant_medias union select media_id from reward_medias`,
            ),
          },
        },
      ],
    });
  }
}
