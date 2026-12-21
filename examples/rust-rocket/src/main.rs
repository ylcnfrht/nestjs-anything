#[macro_use] extern crate rocket;

#[get("/<id>")]
fn get_user(id: u32) -> String { format!("user {}", id) }

#[get("/search?<q>")]
fn search(q: &str) -> String { q.to_string() }

#[get("/files/<path..>")]
fn files(path: std::path::PathBuf) -> String { path.display().to_string() }

#[launch]
fn rocket() -> _ {
    rocket::build().mount("/api/users", routes![get_user, search]).mount("/", routes![files])
}
