import { ApiProperty } from '@nestjs/swagger';

import { IsInt, IsString, Max, Min } from 'class-validator';

const MB = 1024 * 1024;

export class RequestUploadDto {
  @ApiProperty({ example: 'image/webp' })
  @IsString()
  mimeType!: string;

  @ApiProperty({ example: 2097152, description: 'Taille en bytes (max 10 Mo)' })
  @IsInt()
  @Min(1)
  @Max(10 * MB)
  size!: number;
}
