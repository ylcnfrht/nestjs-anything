// ported from: app/db/repositories/profiles.py, app/models/domain/profiles.py, app/api/routes/profiles.py, app/api/dependencies/profiles.py
import { Injectable } from '@nestjs/common';
import { ProfilesRepository } from '../data-access/repositories/profiles.repository';
import { UsersRepository } from '../data-access/repositories/users.repository';
import { DomainError } from './errors';
import type { Profile } from './models';

@Injectable()
export class ProfilesService {
  constructor(
    private readonly users: UsersRepository,
    private readonly profiles: ProfilesRepository,
  ) {}

  // get_profile_by_username: following is looked up only for a signed-in requester
  async get(username: string, requester?: { username: string }): Promise<Profile> {
    const user = await this.users.byUsername(username);
    if (!user) throw new DomainError('user-not-found');
    const profile: Profile = { username: user.username, bio: user.bio, image: user.image, following: false };
    if (requester) {
      const following = await this.profiles.isFollowing(requester.username, user.username);
      if (following === undefined) throw new Error('is-user-following-for-another returned no row'); // None["is_following"]: 500
      profile.following = following;
    }
    return profile;
  }

  async follow(profile: Profile, user: { username: string }): Promise<Profile> {
    if (user.username === profile.username) throw new DomainError('cannot-follow-self');
    if (profile.following) throw new DomainError('already-following');
    await this.profiles.follow(user.username, profile.username);
    return { ...profile, following: true };
  }

  async unfollow(profile: Profile, user: { username: string }): Promise<Profile> {
    if (user.username === profile.username) throw new DomainError('cannot-unfollow-self');
    if (!profile.following) throw new DomainError('not-following');
    await this.profiles.unfollow(user.username, profile.username);
    return { ...profile, following: false };
  }
}
