use axum::{extract::Path, http::StatusCode, routing::get, Json, Router};

pub fn router() -> Router {
    Router::new()
        .route("/", get(list_users).post(create_user))
        .route("/{id}", get(get_user))
}

async fn list_users() -> Json<Vec<String>> { Json(vec![]) }

async fn create_user() -> StatusCode { StatusCode::CREATED }

async fn get_user(Path(id): Path<u32>) -> Result<Json<String>, StatusCode> {
    // it's a demo: only id 1 exists
    if id == 1 { Ok(Json("Ada".to_string())) } else { Err(StatusCode::NOT_FOUND) }
}
