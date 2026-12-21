use actix_web::{get, post, web, App, HttpResponse, HttpServer, Responder};

#[get("/users/{id}")]
async fn get_user(path: web::Path<u32>) -> impl Responder {
    let id = path.into_inner();
    HttpResponse::Ok().json(serde_json::json!({ "id": id }))
}

#[post("/users")]
async fn create_user() -> impl Responder { HttpResponse::Created().finish() }

async fn health() -> impl Responder { HttpResponse::Ok().body("ok") }

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    HttpServer::new(|| App::new().service(get_user).service(create_user).route("/health", web::get().to(health)))
        .bind(("127.0.0.1", std::env::var("PORT").unwrap().parse::<u16>().unwrap()))?
        .run()
        .await
}
