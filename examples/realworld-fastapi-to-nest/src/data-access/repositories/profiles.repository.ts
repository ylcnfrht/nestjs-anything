// ported from: app/db/repositories/profiles.py, app/db/queries/sql/profiles.sql
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Database } from '../database';

@Injectable()
export class ProfilesRepository {
  constructor(private readonly database: Database) {}

  // is-user-following-for-another^ (kept as SQL: its LEFT JOIN answers false, not "no row", for an unknown follower)
  async isFollowing(followerUsername: string, followingUsername: string): Promise<boolean> {
    const r = await this.database.db.execute<{ is_following: boolean }>(sql`SELECT CASE WHEN following_id IS NULL THEN FALSE ELSE TRUE END AS is_following
      FROM users u LEFT OUTER JOIN followers_to_followings f ON u.id = f.follower_id
        AND f.following_id = (SELECT id FROM users WHERE username = ${followingUsername})
      WHERE u.username = ${followerUsername} LIMIT 1`);
    return r.rows[0]?.is_following;
  }

  // subscribe-user-to-another! inside a transaction
  follow(followerUsername: string, followingUsername: string) {
    return this.database.transaction((tx) =>
      tx.execute(sql`INSERT INTO followers_to_followings (follower_id, following_id)
        VALUES ((SELECT id FROM users WHERE username = ${followerUsername}), (SELECT id FROM users WHERE username = ${followingUsername}))`),
    );
  }

  // unsubscribe-user-from-another! inside a transaction
  unfollow(followerUsername: string, followingUsername: string) {
    return this.database.transaction((tx) =>
      tx.execute(sql`DELETE FROM followers_to_followings
        WHERE follower_id = (SELECT id FROM users WHERE username = ${followerUsername})
          AND following_id = (SELECT id FROM users WHERE username = ${followingUsername})`),
    );
  }
}
