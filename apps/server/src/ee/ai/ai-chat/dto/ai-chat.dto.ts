import {
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreateChatDto {}

export class ListChatsDto {
  @IsOptional()
  limit?: number;

  @IsOptional()
  @IsString()
  cursor?: string;
}

export class ChatInfoDto {
  @IsNotEmpty()
  @IsUUID()
  chatId: string;
}

export class DeleteChatDto {
  @IsNotEmpty()
  @IsUUID()
  chatId: string;
}

export class UpdateChatDto {
  @IsNotEmpty()
  @IsUUID()
  chatId: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  title: string;
}

export class SearchChatsDto {
  @IsNotEmpty()
  @IsString()
  query: string;
}

export class SendMessageDto {
  @IsOptional()
  @IsUUID()
  chatId?: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(100000)
  content: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  mentionedPageIds?: string[];

  @IsOptional()
  @IsUUID()
  contextPageId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  attachmentIds?: string[];
}
