package demo;

import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/users")
public class UserController {
  private final UserRepository repo;

  public UserController(UserRepository repo) { this.repo = repo; }

  @GetMapping
  public List<User> list() { return repo.findAll(); }

  @GetMapping("/{id}")
  public ResponseEntity<User> get(@PathVariable long id) {
    return repo.findById(id).map(ResponseEntity::ok).orElse(ResponseEntity.notFound().build());
  }

  @PostMapping(value = "", consumes = "application/json")
  public ResponseEntity<User> create(@RequestBody User user) {
    return ResponseEntity.status(201).body(repo.save(user));
  }

  @RequestMapping(value = "/{id}", method = RequestMethod.DELETE)
  public void delete(@PathVariable long id) { repo.deleteById(id); }
}
