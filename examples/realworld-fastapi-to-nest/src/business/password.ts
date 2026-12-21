// ported from: app/services/security.py, app/models/domain/users.py
// behavior of: change_password)
// bcrypt (12 rounds, $2b$) over salt + password, where the salt is itself a fresh bcrypt salt string.
import bcrypt from 'bcrypt';
import { refuseNulPassword } from '../common/known-bugs';

export function hashPassword(password: string): { salt: string; hashedPassword: string } {
  const salt = bcrypt.genSaltSync(12);
  refuseNulPassword(salt + password);
  return { salt, hashedPassword: bcrypt.hashSync(salt + password, 12) };
}

export function checkPassword(salt: string, password: string, hashed: string | null): boolean {
  refuseNulPassword(salt + password);
  return hashed != null && bcrypt.compareSync(salt + password, hashed);
}
