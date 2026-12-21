const users = [{ id: 1, name: 'Ada' }, { id: 2, name: 'Linus' }];
export const list = () => users;
export const find = (id) => users.find((u) => u.id === id);
export const add = (u) => {
  const user = { id: users.length + 1, ...u };
  users.push(user);
  return user;
};
