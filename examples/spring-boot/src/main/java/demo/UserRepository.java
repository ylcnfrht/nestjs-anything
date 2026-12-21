package demo;

import java.util.*;
import org.springframework.stereotype.Component;

@Component
public class UserRepository {
  private final Map<Long, User> users = new LinkedHashMap<>();

  public UserRepository() {
    users.put(1L, new User(1L, "Ada"));
    users.put(2L, new User(2L, "Linus"));
  }

  public List<User> findAll() { return new ArrayList<>(users.values()); }
  public Optional<User> findById(long id) { return Optional.ofNullable(users.get(id)); }
  public User save(User u) { User saved = new User((long) users.size() + 1, u.name()); users.put(saved.id(), saved); return saved; }
  public void deleteById(long id) { users.remove(id); }
}
