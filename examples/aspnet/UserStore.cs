public record User(int Id, string Name);

public class UserStore
{
    private readonly List<User> _users = [new(1, "Ada"), new(2, "Linus")];
    public IEnumerable<User> All() => _users;
    public User? Find(int id) => _users.FirstOrDefault(u => u.Id == id);
    public User Add(User u) { var saved = u with { Id = _users.Count + 1 }; _users.Add(saved); return saved; }
}
