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
              `select m.id from restaurant r
              cross join jsonb_array_elements_text(r.media_ids) as e(media_id)
              join media m on m.id::text = e.media_id
              union select media_id from reward_medias`,
            ),
          },
        },
      ],
    });
  }
}
