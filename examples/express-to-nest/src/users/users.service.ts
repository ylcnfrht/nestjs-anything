import { Injectable } from '@nestjs/common';

export interface User {
  id: number;
  name?: string;
  [key: string]: unknown;
}

// Same in-memory seed as examples/express/db.js, so a fresh process starts from the recording's state.
@Injectable()
export class UsersService {
  private readonly users: User[] = [{ id: 1, name: 'Ada' }, { id: 2, name: 'Linus' }];

  list(): User[] {
    return this.users;
  }

  find(id: number): User | undefined {
    return this.users.find((u) => u.id === id);
  }

  // Like the legacy `{ id, ...u }`: a client-sent id overrides the generated one.
  add(u: Partial<User>): User {
    const user = { id: this.users.length + 1, ...u };
    this.users.push(user);
    return user;
  }
}
