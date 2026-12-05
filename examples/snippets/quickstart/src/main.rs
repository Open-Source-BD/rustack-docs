use axum::{Json, Router, extract::Path, routing::get};
use serde::Serialize;
use serde_json::{Value, json};
use tokio::net::TcpListener;

// A response type. `Serialize` lets Axum turn it into JSON.
#[derive(Serialize)]
struct Greeting {
    message: String,
}

// GET /health -> {"status":"ok"}
async fn health() -> Json<Value> {
    Json(json!({ "status": "ok" }))
}

// GET /hello/{name} -> {"message":"Hello, Khan!"}
async fn hello(Path(name): Path<String>) -> Json<Greeting> {
    Json(Greeting { message: format!("Hello, {name}!") })
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/health", get(health))
        .route("/hello/{name}", get(hello));

    let listener = TcpListener::bind("0.0.0.0:3000").await.unwrap();
    println!("listening on http://localhost:3000");
    axum::serve(listener, app).await.unwrap();
}
