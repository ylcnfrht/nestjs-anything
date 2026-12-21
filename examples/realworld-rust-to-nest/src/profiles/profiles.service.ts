// ported from: src/database/profiles.rs
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Follow, User } from '../database/entities';
import { Panic } from '../common/known-bugs';

@Injectable()
export class ProfilesService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>, @InjectRepository(Follow) private readonly follows: Repository<Follow>) {}

  async find(username: string, userId?: number) {
    const user = await this.users.findOneBy({ username });
    if (!user) return null;
    const following = userId !== undefined && (await this.follows.existsBy({ follower: userId, followed: user.id }));
    return { user, following };
  }

  // "Cannot load followed": an unknown name panics (500), and so does a failing insert (yourself, twice, a gone user)
  private async followed(username: string) {
    const user = await this.users.findOneBy({ username });
    if (!user) throw new Panic('Cannot load followed');
    return user;
  }

  async follow(username: string, followerId: number) {
    const user = await this.followed(username);
    await this.follows.insert({ followed: user.id, follower: followerId });
    return user;
  }

  async unfollow(username: string, followerId: number) {
    const user = await this.followed(username);
    await this.follows.delete({ follower: followerId, followed: user.id });
    return user;
  }
}
