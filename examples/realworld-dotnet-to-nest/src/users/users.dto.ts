// ported from: Features/Users/Create.cs, Features/Users/Login.cs, Features/Users/Edit.cs, Features/Users/User.cs
import { Expose, Type } from 'class-transformer';
import { ValidateIf, ValidateNested } from 'class-validator';
import { BLANK, INVALID, PASSWORD_TOO_SHORT } from '../common/errors';
import { Shape } from '../common/json-body';
import { EmailAddress, MaxLength, MinLength, NotEmpty } from '../common/validation';

const text: Shape = { kind: 'string' };
// What the bodies may contain (and the type names their binding errors mention).
export const UserShapes = {
  register: { kind: 'object', type: 'Conduit.Features.Users.Create+Command', positional: true, fields: { user: { kind: 'object', type: 'Conduit.Features.Users.Create+UserData', positional: true, fields: { username: text, email: text, password: text } } } },
  login: { kind: 'object', type: 'Conduit.Features.Users.Login+Command', positional: true, fields: { user: { kind: 'object', type: 'Conduit.Features.Users.Login+UserData', fields: { email: text, password: text } } } },
  update: { kind: 'object', type: 'Conduit.Features.Users.Edit+Command', positional: true, fields: { user: { kind: 'object', type: 'Conduit.Features.Users.Edit+UserData', fields: { username: text, email: text, password: text, bio: text, image: text } } } },
} satisfies Record<string, Shape>;

export class NewUser {
  @NotEmpty(BLANK) @MaxLength(256, 'User Username') username?: string | null;
  @NotEmpty(BLANK, { stop: true }) @MaxLength(320, 'User Email', { stop: true }) @EmailAddress(INVALID, { stop: true }) email?: string | null;
  @NotEmpty(BLANK) @MinLength(8, PASSWORD_TOO_SHORT) password?: string | null;
}
export class RegisterRequest {
  @ValidateNested() @Type(() => NewUser) user!: NewUser;
}

export class Credentials {
  @NotEmpty(BLANK, { stop: true }) @EmailAddress(INVALID, { stop: true }) email?: string | null;
  @NotEmpty(BLANK) password?: string | null;
}
export class LoginRequest {
  @ValidateNested() @Type(() => Credentials) user!: Credentials;
}

// A field that is absent keeps its value; a field that is present is checked (null included).
export class UserChanges {
  @ValidateIf((o) => 'username' in o) @NotEmpty(BLANK) @MaxLength(256, 'User Username') username?: string | null;
  @ValidateIf((o) => 'email' in o) @NotEmpty(BLANK, { stop: true }) @MaxLength(320, 'User Email', { stop: true }) @EmailAddress(INVALID, { stop: true }) email?: string | null;
  @ValidateIf((o) => 'password' in o) @NotEmpty(BLANK) @MinLength(8, PASSWORD_TOO_SHORT) password?: string | null;
  bio?: string | null;
  image?: string | null;
}
export class UpdateUserRequest {
  @ValidateNested() @Type(() => UserChanges) user!: UserChanges;
}

export class UserJson {
  @Expose() username!: string | null;
  @Expose() email!: string | null;
  @Expose() bio!: string | null;
  @Expose() image!: string | null;
  @Expose() token!: string;
}
