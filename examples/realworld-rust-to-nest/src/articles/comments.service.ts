// ported from: src/database/comments.rs
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Article, Comment, User } from '../database/entities';
import { commentJson } from '../database/json';
import { Panic } from '../common/known-bugs';

const USER_COLUMNS = ['id', 'username', 'email', 'bio', 'image', 'hash'];

@Injectable()
export class CommentsService {
  constructor(
    @InjectRepository(Comment) private readonly comments: Repository<Comment>,
    @InjectRepository(Article) private readonly articles: Repository<Article>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  // "Cannot find article id" / "Error loading author" panic (500) before anything is written
  async create(authorId: number, slug: string, body: string) {
    const article = await this.articles.findOne({ select: { id: true }, where: { slug } });
    if (!article) throw new Panic('Cannot find article id');
    const author = await this.users.findOneBy({ id: authorId });
    if (!author) throw new Panic('Error loading author');
    const res = await this.comments.createQueryBuilder().insert().values({ body, author: authorId, article: article.id }).returning('*').execute();
    return commentJson(res.raw[0], author);
  }

  // comments INNER JOIN articles INNER JOIN users, no ORDER BY (PostgreSQL's order); an unknown slug is an empty list
  async findBySlug(slug: string) {
    const rows: (Comment & Record<string, unknown>)[] = await this.comments
      .createQueryBuilder('comments')
      .innerJoin(Article, 'articles', 'comments.article = articles.id')
      .innerJoin(User, 'users', 'comments.author = users.id')
      .select('comments.*')
      .addSelect(USER_COLUMNS.map((c) => `users.${c} AS author_${c}`))
      .where('articles.slug = :slug', { slug })
      .getRawMany();
    return rows.map((r) => commentJson(r, Object.fromEntries(USER_COLUMNS.map((c) => [c, r[`author_${c}`]])) as unknown as User));
  }

  // known-bugs: the ownership check never stops anything, so this deletes the comment by id alone; errors are logged
  async delete(commentId: number) {
    try {
      await this.comments.delete({ id: commentId });
    } catch (err) {
      console.error('comments::delete:', err);
    }
  }
}
