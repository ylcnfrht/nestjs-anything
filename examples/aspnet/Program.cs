var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllers();
builder.Services.AddSingleton<UserStore>();
var app = builder.Build();
app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { ok = true }));
var admin = app.MapGroup("/admin");
admin.MapDelete("/cache/{key}", (string key) => Results.NoContent());
app.Run();
