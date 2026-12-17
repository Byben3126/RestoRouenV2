import { ApiProperty } from '@nestjs/swagger';

import { Exclude, Expose, Transform, plainToInstance } from 'class-transformer';

import { MediaDto } from '../../../common/dto/media.dto';
import { CustomerDto } from '../../customer/dto/customer.dto';
import type { Restaurant } from '../../restaurant/entities/restaurant.entity';
import { Promotion, PromotionAudience, PromotionStatus } from '../entities/promotion.entity';

@Exclude()
export class PromotionDto {
  @Expose() id!: string;
  @Expose() name!: string;
  @Expose() audience!: PromotionAudience;
  @Expose() status!: PromotionStatus;
  @Expose() scheduledAt!: Date;
  @Expose() expiresAt!: Date;
  @Expose() createdAt!: Date;
  @Expose() updatedAt!: Date;
  // Statistiques et clients ciblés : réservés au propriétaire
  @Expose({ groups: ['owner'] }) usedCount!: number;
  @Expose({ groups: ['owner'] }) targetCount!: number;

  @ApiProperty({ type: () => CustomerDto, isArray: true })
  @Expose({ groups: ['owner'] })
  @Transform(({ obj }: { obj: Promotion }) =>
    plainToInstance(
      CustomerDto,
      obj.targetedCustomers.getItems(false).map((pt) => pt.customer),
    ),
  )
  targetedCustomers!: CustomerDto[];
}

@Exclude()
export class PromotionRestaurantDto {
  @Expose() id!: string;
  @Expose() name!: string;

  @Expose()
  @Transform(({ obj }: { obj: Restaurant }) =>
    plainToInstance(MediaDto, obj.medias.isInitialized() ? obj.medias.getItems() : [], {
      excludeExtraneousValues: true,
    }),
  )
  medias!: MediaDto[];
}

/** Promotion vue par un client, tous restaurants confondus : on indique de quel restaurant elle vient */
@Exclude()
export class UserPromotionDto extends PromotionDto {
  @Expose()
  @Transform(({ obj }: { obj: Promotion }) =>
    plainToInstance(PromotionRestaurantDto, obj.restaurant, { excludeExtraneousValues: true }),
  )
  restaurant!: PromotionRestaurantDto;
}

@Exclude()
export class PaginatedUserPromotionsDto {
  @Expose()
  @Transform(({ obj }: { obj: { items: Promotion[] } }) =>
    plainToInstance(UserPromotionDto, obj.items, { excludeExtraneousValues: true }),
  )
  items!: UserPromotionDto[];

  @Expose() total!: number;
  @Expose() page!: number;
  @Expose() limit!: number;
}
