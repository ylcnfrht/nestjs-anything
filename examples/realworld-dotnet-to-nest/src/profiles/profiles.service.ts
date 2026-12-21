// ported from: Features/Profiles/ProfileReader.cs, Features/Followers/Add.cs, Features/Followers/Delete.cs
import { Injectable } from '@nestjs/common';
import { Expose, plainToInstance } from 'class-transformer';
import type { Persons } from '@prisma/client';
import { PrismaService } from '../db/prisma.service';
import { notFound } from '../common/errors';

export class ProfileJson {
  @Expose() username!: string | null;
  @Expose() bio!: string | null;
  @Expose() image!: string | null;
  @Expose() following!: boolean;
}
export const profileJson = (p: Persons, following: boolean) => plainToInstance(ProfileJson, { username: p.Username, bio: p.Bio, image: p.Image, following }, { excludeExtraneousValues: true });

@Injectable()
export class ProfilesService {
  constructor(private readonly db: PrismaService) {}

  async read(username: string, viewer: number | undefined) {
    const person = await this.db.persons.findFirst({ where: { Username: username } });
    if (!person) throw notFound('profile');
    const following = viewer ? !!(await this.db.followedPeople.findUnique({ where: { ObserverId_TargetId: { ObserverId: viewer, TargetId: person.PersonId } } })) : false;
    return { profile: profileJson(person, following) };
  }

  // Following yourself is allowed; following twice changes nothing.
  async follow(username: string, viewer: number) {
    const target = await this.db.persons.findFirst({ where: { Username: username } });
    if (!target) throw notFound('profile');
    const key = { ObserverId: viewer, TargetId: target.PersonId };
    await this.db.followedPeople.upsert({ where: { ObserverId_TargetId: key }, create: key, update: {} });
    return this.read(username, viewer);
  }

  async unfollow(username: string, viewer: number) {
    const target = await this.db.persons.findFirst({ where: { Username: username } });
    if (!target) throw notFound('profile');
    await this.db.followedPeople.deleteMany({ where: { ObserverId: viewer, TargetId: target.PersonId } });
    return this.read(username, viewer);
  }
}
