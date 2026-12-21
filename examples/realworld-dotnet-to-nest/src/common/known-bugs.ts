// ported from: Features/Articles/Create.cs, Features/Articles/Edit.cs
// Bugs of the API that clients can see, kept on purpose: each one is a recorded case the gate checks, and fixing it
// would change an answer. All in one place, so they are easy to find and to drop after the cutover.
// Each throws a plain Error, which ApiErrorFilter answers with 500 {"errors":"InternalServerError"}; nothing is written.
// (Quirks that are data, not errors, live with their data: ArticlesService.view (author.following is always false
// outside lists), CommentsService.view (the same for comment authors), ArticlesService.list (the feed also honors
// tag/author/favorited; a negative limit means no limit).)
export const KnownBugs = {
  // A null item in tagList: creating an article looks the tag up by a null key (an exception), editing one inserts
  // an article tag without a tag (a NOT NULL failure). Both roll the whole request back: 500, nothing saved.
  tagList(tags: (string | null)[] | null | undefined): string[] | null | undefined {
    if (tags?.some((t) => t === null)) throw new Error('quirk: null item in tagList');
    return tags as string[] | null | undefined;
  },
};
