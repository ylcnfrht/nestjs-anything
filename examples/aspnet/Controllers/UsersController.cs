using Microsoft.AspNetCore.Mvc;

namespace Demo.Controllers;

[ApiController]
[Route("api/[controller]")]
public class UsersController : ControllerBase
{
    private readonly UserStore _store;
    public UsersController(UserStore store) { _store = store; }

    [HttpGet]
    public IEnumerable<User> List() => _store.All();

    [HttpGet("{id:int}")]
    public ActionResult<User> Get(int id)
    {
        var user = _store.Find(id);
        if (user is null) return NotFound(new { error = "not found" });
        return user;
    }

    [HttpPost]
    public ActionResult<User> Create([FromBody] User user) => CreatedAtAction(nameof(Get), new { id = user.Id }, _store.Add(user));
}
