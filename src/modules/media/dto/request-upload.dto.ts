import { ApiProperty } from '@nestjs/swagger';

import { IsIn, IsNumber, IsOptional, Max } from 'class-validator';

const MB = 1024 * 1024;

export const MEDIA_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;

export type MediaMimeType = keyof typeof MEDIA_EXTENSIONS;

export class RequestUploadDto {
  @ApiProperty({ enum: Object.keys(MEDIA_EXTENSIONS), example: 'image/webp' })
  @IsIn(Object.keys(MEDIA_EXTENSIONS))
  mimeType!: MediaMimeType;

  @ApiProperty({ example: 2097152, required: false, description: 'Taille en bytes (max 10 Mo)' })
  @IsOptional()
  @IsNumber()
  @Max(10 * MB)
  size?: number;
}
