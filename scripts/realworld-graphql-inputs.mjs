#!/usr/bin/env node
// GraphQL inputs for the Spring RealWorld app (examples/realworld-spring-legacy, Netflix DGS at /graphql), used by
// scripts/try-realworld-spring-graphql.mjs. Every root field of src/main/resources/schema/schema.graphqls, signed in
// with the JWT header and anonymous, cursor pagination (first/after, last/before) on articles, feed, profile
// connections and comments, and the errors DGS answers (validation, not found, not allowed, Java exceptions).
// Values from answers are kept with "save" (dotted paths into the JSON) and used as {{name}}. Users are synthetic.
// Usage: node scripts/realworld-graphql-inputs.mjs > inputs-graphql.jsonl
const out = [];
const J = { 'content-type': 'application/json' };
const as = (token) => (token ? { ...J, authorization: `Token {{${token}}}` } : J);
// One GraphQL request: query, variables, the caller's token, values to keep from the answer.
const gql = (name, query, variables, { token, save, operationName } = {}) =>
  out.push({
    name: `graphql: ${name}`,
    method: 'POST',
    path: '/graphql',
    headers: as(token),
    body: JSON.stringify({ query, ...(variables !== undefined ? { variables } : {}), ...(operationName ? { operationName } : {}) }),
    ...(save ? { save } : {}),
  });

const PROFILE = 'username bio image following';
const USER = `email username token profile { ${PROFILE} }`;
const ARTICLE = `slug title description body tagList favorited favoritesCount createdAt updatedAt author { ${PROFILE} }`;
const PAGE = 'pageInfo { hasNextPage hasPreviousPage startCursor endCursor }';
const CREATE_USER = `mutation CreateUser($input: CreateUserInput) { createUser(input: $input) { __typename ... on UserPayload { user { ${USER} } } ... on Error { message errors { key value } } } }`;

// Users
gql('register alice', CREATE_USER, { input: { email: 'alice@example.test', username: 'alice', password: 'Synthetic-pass-1' } }, { save: { alice: 'data.createUser.user.token' } });
gql('register bob', CREATE_USER, { input: { email: 'bob@example.test', username: 'bob', password: 'Synthetic-pass-2' } }, { save: { bob: 'data.createUser.user.token' } });
gql('register carol (unicode bio later)', CREATE_USER, { input: { email: 'carol@example.test', username: 'carol', password: 'Synthetic-pass-3' } }, { save: { carol: 'data.createUser.user.token' } });
gql('register: duplicate email and username', CREATE_USER, { input: { email: 'alice@example.test', username: 'alice', password: 'x' } });
gql('register: blank fields and a bad email', CREATE_USER, { input: { email: 'not-an-email', username: '', password: '' } });
gql('register: no input at all', 'mutation { createUser { __typename } }');
gql('login alice', 'mutation Login($email: String!, $password: String!) { login(email: $email, password: $password) { user { email username token } } }', { email: 'alice@example.test', password: 'Synthetic-pass-1' }, { save: { alice: 'data.login.user.token' } });
gql('login: wrong password', 'mutation Login($email: String!, $password: String!) { login(email: $email, password: $password) { user { email } } }', { email: 'alice@example.test', password: 'wrong' });
gql('login: unknown email, literal arguments', 'mutation { login(password: "x", email: "nobody@example.test") { user { email } } }');
gql('me: anonymous', '{ me { email username } }');
gql('me: alice', `query Me { me { ${USER} } }`, undefined, { token: 'alice' });
gql('me: a token nobody issued', '{ me { email } }', undefined, { token: 'nobody' });
gql('updateUser: bio and image', `mutation Update($changes: UpdateUserInput!) { updateUser(changes: $changes) { user { ${USER} } } }`, { changes: { bio: 'Writes about İstanbul 👍🏽', image: 'https://example.test/a.png' } }, { token: 'alice' });
gql('updateUser: anonymous answers null', 'mutation Update($changes: UpdateUserInput!) { updateUser(changes: $changes) { user { email } } }', { changes: { bio: 'x' } });
gql('updateUser: invalid email', 'mutation Update($changes: UpdateUserInput!) { updateUser(changes: $changes) { user { email } } }', { changes: { email: 'broken' } }, { token: 'carol' });
gql('updateUser: username taken', 'mutation Update($changes: UpdateUserInput!) { updateUser(changes: $changes) { user { email } } }', { changes: { username: 'bob' } }, { token: 'carol' });

// Articles
const CREATE = `mutation Create($input: CreateArticleInput!) { createArticle(input: $input) { article { ${ARTICLE} } } }`;
gql('createArticle 1 (alice)', CREATE, { input: { title: 'Dragons over GraphQL', description: 'Ever wonder how?', body: 'You have to believe', tagList: ['dragons', 'training'] } }, { token: 'alice' });
gql('createArticle 2 (alice)', CREATE, { input: { title: 'Second graphql post', description: 'More', body: 'Body two', tagList: ['training'] } }, { token: 'alice' });
gql('createArticle 3 (alice, no tags)', CREATE, { input: { title: 'Third graphql post', description: 'Even more', body: 'Body three' } }, { token: 'alice' });
gql('createArticle 4 (bob)', CREATE, { input: { title: 'Bob writes', description: 'Bob', body: 'Hello from Bob', tagList: ['bob', 'dragons', 'zz'] } }, { token: 'bob' });
gql('createArticle 5 (bob, unicode)', CREATE, { input: { title: 'Ünïcode İstanbul', description: 'ı and İ', body: '👍🏽', tagList: [] } }, { token: 'bob' });
gql('createArticle: anonymous', CREATE, { input: { title: 'Nope', description: 'x', body: 'x' } });
// One violation per request: with two, Spring lists them in a random order (a HashSet of violations; 118 to 82 in 200
// identical requests), so no recorded answer could be matched.
gql('createArticle: blank title', CREATE, { input: { title: '', description: 'x', body: 'x' } }, { token: 'alice' });
gql('createArticle: blank body', CREATE, { input: { title: 'No body', description: 'x', body: '' } }, { token: 'alice' });
gql('createArticle: duplicate title', CREATE, { input: { title: 'Second graphql post', description: 'x', body: 'x' } }, { token: 'bob' });
gql('article: anonymous', `query Article($slug: String!) { article(slug: $slug) { ${ARTICLE} } }`, { slug: 'dragons-over-graphql' });
gql('article: literal slug, signed in', `{ article(slug: "bob-writes") { ${ARTICLE} } }`, undefined, { token: 'alice' });
gql('article: unknown slug', 'query Article($slug: String!) { article(slug: $slug) { slug } }', { slug: 'no-such-article' });
gql('tags', '{ tags }');

// Lists and cursors
const LIST = `query List($first: Int, $after: String, $last: Int, $before: String, $tag: String, $author: String, $fav: String) { articles(first: $first, after: $after, last: $last, before: $before, withTag: $tag, authoredBy: $author, favoritedBy: $fav) { edges { cursor node { slug title tagList favorited favoritesCount author { username following } } } ${PAGE} } }`;
gql('articles: first 2', LIST, { first: 2 }, { save: { next: 'data.articles.pageInfo.endCursor' } });
gql('articles: first 2 after the end cursor', LIST, { first: 2, after: '{{next}}' });
gql('articles: last 2', LIST, { last: 2 }, { save: { prev: 'data.articles.pageInfo.startCursor' } });
gql('articles: last 2 before the start cursor', LIST, { last: 2, before: '{{prev}}' });
gql('articles: by tag', LIST, { first: 10, tag: 'dragons' });
gql('articles: by author, signed in', LIST, { first: 10, author: 'alice' }, { token: 'bob' });
gql('articles: neither first nor last', LIST, {});
gql('articles: first 0 (default page)', LIST, { first: 0 });
gql('articles: a cursor that is not a number', LIST, { first: 2, after: 'abc' });
gql('articles: literal first', '{ articles(first: 3) { edges { node { slug } } pageInfo { hasNextPage } } }');

// Favorites and follows
const FAV = `mutation Fav($slug: String!) { favoriteArticle(slug: $slug) { article { slug favorited favoritesCount } } }`;
const UNFAV = `mutation Unfav($slug: String!) { unfavoriteArticle(slug: $slug) { article { slug favorited favoritesCount } } }`;
gql('favoriteArticle (bob)', FAV, { slug: 'dragons-over-graphql' }, { token: 'bob' });
gql('favoriteArticle (carol)', FAV, { slug: 'dragons-over-graphql' }, { token: 'carol' });
gql('favoriteArticle (bob, second)', FAV, { slug: 'second-graphql-post' }, { token: 'bob' });
gql('favoriteArticle: unknown slug', FAV, { slug: 'nope' }, { token: 'bob' });
gql('favoriteArticle: anonymous', FAV, { slug: 'second-graphql-post' });
gql('unfavoriteArticle (carol)', UNFAV, { slug: 'dragons-over-graphql' }, { token: 'carol' });
gql('unfavoriteArticle: not a favorite', UNFAV, { slug: 'third-graphql-post' }, { token: 'carol' });
gql('unfavoriteArticle: anonymous', UNFAV, { slug: 'third-graphql-post' });
gql('article: anonymous after two favorites (favoritesCount stays 0 for anonymous readers)', 'query Article($slug: String!) { article(slug: $slug) { slug favorited favoritesCount } }', { slug: 'dragons-over-graphql' });
gql('articles: favorited by bob', LIST, { first: 10, fav: 'bob' }, { token: 'alice' });
const FOLLOW = `mutation Follow($u: String!) { followUser(username: $u) { profile { ${PROFILE} } } }`;
const UNFOLLOW = `mutation Unfollow($u: String!) { unfollowUser(username: $u) { profile { ${PROFILE} } } }`;
gql('followUser (bob follows alice)', FOLLOW, { u: 'alice' }, { token: 'bob' });
gql('followUser (carol follows bob)', FOLLOW, { u: 'bob' }, { token: 'carol' });
gql('followUser (carol follows alice)', FOLLOW, { u: 'alice' }, { token: 'carol' });
gql('followUser: unknown user', FOLLOW, { u: 'nobody' }, { token: 'bob' });
gql('followUser: anonymous', FOLLOW, { u: 'alice' });
gql('unfollowUser (carol unfollows alice)', UNFOLLOW, { u: 'alice' }, { token: 'carol' });
gql('unfollowUser: not following', UNFOLLOW, { u: 'alice' }, { token: 'carol' });
gql('unfollowUser: unknown user', UNFOLLOW, { u: 'nobody' }, { token: 'carol' });

// Feed and profiles
const FEED = `query Feed($first: Int, $after: String, $last: Int, $before: String) { feed(first: $first, after: $after, last: $last, before: $before) { edges { cursor node { slug tagList author { username following } } } ${PAGE} } }`;
gql('feed: bob, first 2', FEED, { first: 2 }, { token: 'bob', save: { feedNext: 'data.feed.pageInfo.endCursor' } });
gql('feed: bob, after the end cursor', FEED, { first: 2, after: '{{feedNext}}' }, { token: 'bob' });
gql('feed: bob, last 1', FEED, { last: 1 }, { token: 'bob' });
gql('feed: carol (follows bob)', FEED, { first: 5 }, { token: 'carol' });
gql('feed: alice follows nobody', FEED, { first: 5 }, { token: 'alice' });
// Follows people, but none of their articles is on the page: the legacy favorites count then runs "IN" with no ids.
gql('feed: bob, an empty page (a legacy SQL error)', FEED, { first: 2, after: '0' }, { token: 'bob' });
gql('feed: bob, an empty page backwards', FEED, { last: 2, before: '99999999999999' }, { token: 'bob' });
gql('feed: anonymous', FEED, { first: 2 });
gql('feed: neither first nor last', FEED, {}, { token: 'bob' });
const PROF = `query Profile($u: String!) { profile(username: $u) { profile { ${PROFILE} articles(first: 2) { edges { node { slug } } ${PAGE} } favorites(first: 5) { edges { node { slug } } } feed(first: 5) { edges { node { slug } } } } } }`;
gql('profile: alice, anonymous', PROF, { u: 'alice' });
gql('profile: alice, as bob (following)', PROF, { u: 'alice' }, { token: 'bob' });
gql('profile: bob (favorites, feed of the people he follows)', PROF, { u: 'bob' }, { token: 'carol' });
gql('profile: unknown user', 'query Profile($u: String!) { profile(username: $u) { profile { username } } }', { u: 'nobody' });
gql('profile: literal, connection without first', '{ profile(username: "alice") { profile { username articles { edges { node { slug } } } } } }');

// Comments
const ADD = `mutation Add($slug: String!, $body: String!) { addComment(slug: $slug, body: $body) { comment { id body createdAt updatedAt author { ${PROFILE} } } } }`;
gql('addComment 1 (bob)', ADD, { slug: 'dragons-over-graphql', body: 'First!' }, { token: 'bob', save: { c1: 'data.addComment.comment.id' } });
gql('addComment 2 (carol)', ADD, { slug: 'dragons-over-graphql', body: 'İstanbul 👍🏽' }, { token: 'carol', save: { c2: 'data.addComment.comment.id' } });
gql('addComment 3 (alice)', ADD, { slug: 'dragons-over-graphql', body: 'Thanks' }, { token: 'alice', save: { c3: 'data.addComment.comment.id' } });
gql('addComment 4 (bob)', ADD, { slug: 'dragons-over-graphql', body: 'Again' }, { token: 'bob' });
gql('addComment: anonymous', ADD, { slug: 'dragons-over-graphql', body: 'x' });
gql('addComment: unknown article', ADD, { slug: 'nope', body: 'x' }, { token: 'bob' });
gql('addComment: the comment\'s article (a DGS local-context quirk)', 'mutation Add($slug: String!, $body: String!) { addComment(slug: $slug, body: $body) { comment { id article { slug } } } }', { slug: 'second-graphql-post', body: 'quirk' }, { token: 'bob' });
const COMMENTS = `query Comments($slug: String!, $first: Int, $after: String, $last: Int, $before: String) { article(slug: $slug) { slug comments(first: $first, after: $after, last: $last, before: $before) { edges { cursor node { id body author { username following } } } ${PAGE} } } }`;
gql('comments: first 2', COMMENTS, { slug: 'dragons-over-graphql', first: 2 }, { save: { cNext: 'data.article.comments.pageInfo.endCursor' } });
gql('comments: first 2 after the end cursor', COMMENTS, { slug: 'dragons-over-graphql', first: 2, after: '{{cNext}}' }, { token: 'bob' });
gql('comments: last 2', COMMENTS, { slug: 'dragons-over-graphql', last: 2 }, { token: 'carol' });
gql('comments: first 10', COMMENTS, { slug: 'dragons-over-graphql', first: 10 });
gql('comments: neither first nor last', COMMENTS, { slug: 'dragons-over-graphql' });
gql('comments: an article without comments', COMMENTS, { slug: 'third-graphql-post', first: 3 });
const DEL = 'mutation Del($slug: String!, $id: ID!) { deleteComment(slug: $slug, id: $id) { success } }';
gql('deleteComment: not the author', DEL, { slug: 'dragons-over-graphql', id: '{{c1}}' }, { token: 'carol' });
gql('deleteComment: the author', DEL, { slug: 'dragons-over-graphql', id: '{{c1}}' }, { token: 'bob' });
gql('deleteComment: the article\'s author deletes another comment', DEL, { slug: 'dragons-over-graphql', id: '{{c2}}' }, { token: 'alice' });
gql('deleteComment: already gone', DEL, { slug: 'dragons-over-graphql', id: '{{c1}}' }, { token: 'bob' });
gql('deleteComment: anonymous', DEL, { slug: 'dragons-over-graphql', id: '{{c3}}' });

// Changing and deleting articles
const UPDATE = `mutation Update($slug: String!, $changes: UpdateArticleInput!) { updateArticle(slug: $slug, changes: $changes) { article { ${ARTICLE} } } }`;
gql('updateArticle: new title (alice)', UPDATE, { slug: 'third-graphql-post', changes: { title: 'Third graphql post, edited', body: 'New body' } }, { token: 'alice' });
gql('updateArticle: not the author', UPDATE, { slug: 'second-graphql-post', changes: { body: 'hijack' } }, { token: 'bob' });
gql('updateArticle: unknown slug', UPDATE, { slug: 'nope', changes: { body: 'x' } }, { token: 'alice' });
gql('updateArticle: anonymous', UPDATE, { slug: 'second-graphql-post', changes: { body: 'x' } });
const DELETE = 'mutation Delete($slug: String!) { deleteArticle(slug: $slug) { success } }';
gql('deleteArticle: not the author', DELETE, { slug: 'second-graphql-post' }, { token: 'bob' });
gql('deleteArticle: anonymous', DELETE, { slug: 'second-graphql-post' });
// toSlug lower-cases İ to i + U+0307, as Java's root-locale toLowerCase does
gql('deleteArticle (bob)', DELETE, { slug: 'ünïcode-i\u0307stanbul' }, { token: 'bob' });
gql('deleteArticle: unknown slug', DELETE, { slug: 'ünïcode-i\u0307stanbul' }, { token: 'bob' });

// Shapes: several root fields, aliases, fragments, operationName, __typename
gql('two root fields in one query', `{ tags me { username } }`, undefined, { token: 'carol' });
gql('aliases', '{ a: article(slug: "second-graphql-post") { t: title } b: tags }');
gql('a named fragment', 'query WithFragment { article(slug: "second-graphql-post") { ...Card } } fragment Card on Article { slug title author { username } }', undefined, { operationName: 'WithFragment' });
gql('two operations, operationName picks one', 'query A { tags } query B { article(slug: "second-graphql-post") { slug } }', undefined, { operationName: 'B' });
gql('__typename inside', '{ article(slug: "second-graphql-post") { __typename slug author { __typename username } } }');
gql('articles after everything was written', LIST, { first: 20 }, { token: 'carol' });

// The REST list over the same data: both APIs show the same articles (and it names the ids of those made here).
out.push({ name: 'rest: every article after the GraphQL writes', method: 'GET', path: '/articles?limit=100', headers: {} });
out.push({ name: 'rest: the comments left on the GraphQL article', method: 'GET', path: '/articles/dragons-over-graphql/comments', headers: {} });

// Documents the legacy engine refuses in its own words
gql('refused: an unknown fragment in a field', '{ article(slug: "second-graphql-post") { slug ...Missing } }');
gql('refused: a fragment on another type', '{ article(slug: "second-graphql-post") { ...P } } fragment P on Profile { username }');
gql('refused: a fragment nobody uses', '{ tags } fragment Unused on Article { slug }');
gql('refused: fields below a leaf', '{ tags { name } }');
gql('refused: an unknown directive', '{ tags @nope }');
gql('refused: one alias for two fields', '{ article(slug: "second-graphql-post") { a: slug a: title } }');
gql('refused: the same field with two arguments', '{ profile(username: "alice") { profile { username } } profile(username: "bob") { profile { username } } }');
gql('refused: an error after an emoji (columns count code points)', '{ article(slug: "👍🏽") { nope } }');

gql('refused: a conflict is reported after the other errors', '{ profile(username: "alice") profile(username: "bob") { profile { username } } }');
gql('refused: a wrong type in the second argument', '{ articles(withTag: "dragons", first: "x") { pageInfo { hasNextPage } } }');
out.push({ name: 'graphql: a request line and headers over 8 KB', method: 'GET', path: `/graphql?query=${'x'.repeat(9000)}`, headers: {} });
gql('register: the longest local part of an email', CREATE_USER, { input: { email: `${'l'.repeat(64)}@example.test`, username: 'longest', password: 'Synthetic-pass-4' } });
gql('register: one letter longer', CREATE_USER, { input: { email: `${'m'.repeat(65)}@example.test`, username: 'too_long', password: 'Synthetic-pass-5' } });

gql('refused: a conflict inside a fragment at the root', '{ ...R }\nfragment R on Query { profile(username: "alice") profile(username: "bob") { profile { username } } }');
gql('refused: a conflict two levels down, seen through a fragment', 'query($u: Int) { ...R } fragment R on Query { article(slug: "x") { a: slug a: title nope } }');
gql('refused: a fragment before its operation', 'fragment F on Article { a: slug a: title nope } { article(slug: "👍🏽") { ...F } zz }');

gql('refused: 2^31 for an Int variable', 'query($n: Int) { articles(first: $n) { pageInfo { hasNextPage } } }', { n: 2147483648 });
gql('refused: a variable nobody declared, used in a fragment', '{ ...R }\nfragment R on Query { article(slugX: $s) }');
gql('refused: a variable nobody declared', '{ article(slug: $s) { slug } }');

// The REST API over the same data afterwards: both show the same articles (and it names the ids of those made here).
const rest = (name, p) => out.push({ name: `rest: ${name}`, method: 'GET', path: p, headers: {} });
rest('every article after the GraphQL writes', '/articles?limit=100');
rest('the largest page size an int holds', '/articles?limit=2147483647');
rest('the smallest int', '/articles?limit=-2147483648');
rest('one above the largest int', '/articles?limit=2147483648');
rest('the comments left on the GraphQL article', '/articles/dragons-over-graphql/comments');

for (const o of out) console.log(JSON.stringify(o));
