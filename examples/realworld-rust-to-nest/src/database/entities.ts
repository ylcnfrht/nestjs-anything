// ported from: src/schema.rs, src/models/user.rs, src/models/article.rs, src/models/comment.rs, migrations/2018-01-17-111620_create_users/up.sql, migrations/2018-01-21-124435_create_articles/up.sql, migrations/2018-01-22-100014_create_favorites/up.sql, migrations/2018-01-22-100158_create_follows/up.sql, migrations/2018-02-15-210142_create_comments/up.sql
// The legacy tables as they are (created by the legacy migrations; never synchronized or migrated from here).
import { Column, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn() id!: number;
  @Column('text') username!: string;
  @Column('text') email!: string;
  @Column('text', { nullable: true }) bio!: string | null;
  @Column('text', { nullable: true }) image!: string | null;
  @Column('text') hash!: string;
}

@Entity('articles')
export class Article {
  @PrimaryGeneratedColumn() id!: number;
  @Column('text') slug!: string;
  @Column('text') title!: string;
  @Column('text') description!: string;
  @Column('text') body!: string;
  @Column('int') author!: number;
  @Column('text', { array: true, name: 'tag_list' }) tag_list!: string[];
  @Column('timestamptz', { name: 'created_at' }) created_at!: Date;
  @Column('timestamptz', { name: 'updated_at' }) updated_at!: Date;
  @Column('int', { name: 'favorites_count' }) favorites_count!: number;
}

@Entity('comments')
export class Comment {
  @PrimaryGeneratedColumn() id!: number;
  @Column('text') body!: string;
  @Column('int') article!: number;
  @Column('int') author!: number;
  @Column('timestamptz', { name: 'created_at' }) created_at!: Date;
  @Column('timestamptz', { name: 'updated_at' }) updated_at!: Date;
}

@Entity('favorites')
export class Favorite {
  @PrimaryColumn('int') user!: number;
  @PrimaryColumn('int') article!: number;
}

@Entity('follows')
export class Follow {
  @PrimaryColumn('int') follower!: number;
  @PrimaryColumn('int') followed!: number;
}

export const ENTITIES = [User, Article, Comment, Favorite, Follow];
