// ported from: Features/Comments/Create.cs, Domain/Comment.cs
import { Expose, Type } from 'class-transformer';
import { ValidateNested } from 'class-validator';
import { BLANK } from '../common/errors';
import { Shape } from '../common/json-body';
import { NotEmpty } from '../common/validation';
import { ProfileJson } from '../profiles/profiles.service';

export const CommentShapes = {
  create: { kind: 'object', type: 'Conduit.Features.Comments.Create+Model', positional: true, fields: { comment: { kind: 'object', type: 'Conduit.Features.Comments.Create+CommentData', positional: true, fields: { body: { kind: 'string' } } } } },
} satisfies Record<string, Shape>;

export class NewComment {
  @NotEmpty(BLANK) body?: string | null;
}
export class CreateCommentRequest {
  @ValidateNested() @Type(() => NewComment) comment!: NewComment;
}

export class CommentJson {
  @Expose() id!: number;
  @Expose() body!: string | null;
  @Expose() @Type(() => ProfileJson) author!: ProfileJson;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}
