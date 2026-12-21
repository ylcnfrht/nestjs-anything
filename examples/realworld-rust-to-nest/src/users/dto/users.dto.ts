// ported from: src/routes/users.rs (NewUser, LoginUser, UpdateUser), src/database/users.rs (UpdateUserData)
// Body DTOs: `static serde` is the shape serde reads (JsonBodyPipe), the decorators are the validator rules.
import { Type } from 'class-transformer';
import { IsDefined, IsEmail, MinLength, ValidateNested } from 'class-validator';
import type { StructSpec } from '../../compat/serde-json';
import { BLANK } from '../../common/body/validation';

export class NewUserData {
  @IsDefined({ message: BLANK }) @MinLength(1, { message: 'length' }) username?: string;
  // #[validate(email)]: the validator crate's HTML5 address rule (dotless and [IP] domains are fine)
  @IsDefined({ message: BLANK }) @IsEmail({ require_tld: false, allow_ip_domain: true }, { message: 'email' }) email?: string;
  @IsDefined({ message: BLANK }) @MinLength(8, { message: 'length' }) password?: string;
}
export class NewUserBody {
  static serde: StructSpec = { fields: [['user', 'struct', { fields: [['username', 'option<string>'], ['email', 'option<string>'], ['password', 'option<string>']] }]] };
  @ValidateNested() @Type(() => NewUserData) user!: NewUserData;
}

// LoginUserData has no #[validate]: only extract's "can't be blank"
export class LoginUserData {
  @IsDefined({ message: BLANK }) email?: string;
  @IsDefined({ message: BLANK }) password?: string;
}
export class LoginUserBody {
  static serde: StructSpec = { fields: [['user', 'struct', { fields: [['email', 'option<string>'], ['password', 'option<string>']] }]] };
  @ValidateNested() @Type(() => LoginUserData) user!: LoginUserData;
}

// UpdateUserData: no validation at all
export class UpdateUserData {
  username?: string;
  email?: string;
  bio?: string;
  image?: string;
  password?: string;
}
export class UpdateUserBody {
  static serde: StructSpec = {
    fields: [['user', 'struct', { fields: [['username', 'option<string>'], ['email', 'option<string>'], ['bio', 'option<string>'], ['image', 'option<string>'], ['password', 'option<string>']] }]],
  };
  @Type(() => UpdateUserData) user!: UpdateUserData;
}
