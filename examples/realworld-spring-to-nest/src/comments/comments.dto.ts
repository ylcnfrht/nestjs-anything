import { Expose, Transform, Type } from 'class-transformer';
import { AsString, NotBlank } from '../common/validation';
import { isoMillis } from '../common/text';
import { ProfileJson } from '../articles/articles.dto';

export class NewCommentDto {
  @AsString() @NotBlank() body!: string;
}

const iso = (from: string) => Transform(({ obj }) => isoMillis(Number(obj[from])), { toClassOnly: true });

// updatedAt and the leaked cursor are the creation time too.
export class CommentJson {
  @Expose() id!: string;
  @Expose() body!: string;
  @Expose() @iso('created_at') createdAt!: string;
  @Expose() @iso('created_at') updatedAt!: string;
  @Expose() @Transform(({ obj }) => ({ data: isoMillis(Number(obj.created_at)) }), { toClassOnly: true }) cursor!: { data: string };
  @Expose() @Type(() => ProfileJson) author!: ProfileJson;
}
