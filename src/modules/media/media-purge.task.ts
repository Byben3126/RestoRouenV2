import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { MikroORM, RequestContext } from '@mikro-orm/core';

import { MediaService } from './media.service';

@Injectable()
export class MediaPurgeTask {
  private readonly logger = new Logger(MediaPurgeTask.name);

  constructor(
    private readonly orm: MikroORM,
    private readonly mediaService: MediaService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOrphans() {
    try {
      const count = await RequestContext.create(this.orm.em, () =>
        this.mediaService.purgeOrphans(),
      );
      this.logger.log(`${count} orphan medias purged`);
    } catch (error) {
      this.logger.error('Media purge failed', error);
    }
  }
}
