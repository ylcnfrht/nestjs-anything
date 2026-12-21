// ported from: app/models/schemas/users.py, app/models/schemas/rwschema.py, app/models/domain/users.py, app/api/routes/authentication.py, app/api/routes/users.py
// behavior of: UserInCreate, UserInUpdate)
import { EmailField, EmbeddedModel, From, TextField, UrlField } from '../validation/fields';

export class LoginUser {
  @EmailField() email!: string;
  @TextField() password!: string;
}

// fields in the order the API validates them: email and password first, then username
export class RegistrationUser {
  @EmailField() email!: string;
  @TextField() password!: string;
  @TextField() username!: string;
}

export class UserChanges {
  @TextField({ optional: true }) username?: string | null;
  @EmailField({ optional: true }) email?: string | null;
  @TextField({ optional: true }) password?: string | null;
  @TextField({ optional: true }) bio?: string | null;
  @UrlField({ optional: true }) image?: string | null;
}

@From('body')
export class LoginRequest {
  @EmbeddedModel(LoginUser, { ormMode: true }) user!: LoginUser;
}

@From('body')
export class RegistrationRequest {
  @EmbeddedModel(RegistrationUser, { ormMode: true }) user!: RegistrationUser;
}

// UserInUpdate is a plain model (no orm_mode): a non-object user must convert with dict()
@From('body')
export class UserChangesRequest {
  @EmbeddedModel(UserChanges, { ormMode: false }) user!: UserChanges;
}
