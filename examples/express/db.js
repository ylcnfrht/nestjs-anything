const users = [{ id: 1, name: 'Ada' }, { id: 2, name: 'Linus' }];
exports.list = () => users;
exports.find = (id) => users.find((u) => u.id === id);
exports.add = (u) => { const user = { id: users.length + 1, ...u }; users.push(user); return user; };
