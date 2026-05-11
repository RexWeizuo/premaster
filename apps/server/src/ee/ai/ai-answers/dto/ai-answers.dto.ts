import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class AiAnswersDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  query: string;

  @IsOptional()
  @IsUUID()
  spaceId?: string;

  @IsOptional()
  limit?: number;

  @IsOptional()
  @IsUUID()
  creatorId?: string;
}
