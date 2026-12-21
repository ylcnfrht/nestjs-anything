// ported from: app/models/domain/users.py, app/models/domain/profiles.py, app/models/domain/articles.py, app/models/domain/comments.py, app/models/domain/rwmodel.py, app/models/common.py
// behavior of: profiles, articles, comments}.py
// The domain objects the use cases return; timestamps already in the API's text form.

export interface User {
  id: number;
  username: string;
  email: string;
  bio: string;
  image: string | null;
  salt: string;
  hashedPassword: string | null;
}

export interface Profile {
  username: string;
  bio: string;
  image: string | null;
  following: boolean;
}

export interface Article {
  id: number;
  slug: string;
  title: string;
  description: string;
  body: string;
  tags: string[];
  author: Profile;
  favorited: boolean;
  favoritesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: number;
  body: string;
  author: Profile;
  createdAt: string;
  updatedAt: string;
}

// convert_datetime_to_realworld: isoformat() of the UTC time with "Z"; microseconds only when not zero, then six digits
export function apiTime(pg: string): string {
  const m = /^(\d{4,}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.(\d+))?\+00$/.exec(pg);
  if (!m) throw new Error(`unexpected timestamp ${pg}`);
  return `${m[1]}T${m[2]}${m[3] ? `.${m[3].padEnd(6, '0')}` : ''}Z`;
}
