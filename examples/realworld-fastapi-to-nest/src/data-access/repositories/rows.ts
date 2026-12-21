// ported from: app/db/queries/tables.py, app/models/domain/rwmodel.py
// behavior of: asyncpg Record rows
// Row shapes the queries return; timestamps stay PostgreSQL text until they are formatted for the API.

export type UserRow = {
  id: number;
  username: string;
  email: string;
  salt: string;
  hashedPassword: string | null;
  bio: string;
  image: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ArticleRow = {
  id: number;
  slug: string;
  title: string;
  description: string;
  body: string;
  created_at: string;
  updated_at: string;
  author_username: string;
};

export type CommentRow = {
  id: number;
  body: string;
  created_at: string;
  updated_at: string;
  author_username: string;
};
