# ---- Build stage ----
FROM rust:1.97-slim AS builder
WORKDIR /app
COPY . .
RUN cargo build --release --locked

# ---- Runtime stage ----
FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 app
COPY --from=builder /app/target/release/blog-api /usr/local/bin/blog-api
USER app
EXPOSE 3000
ENV APP_ADDR=0.0.0.0:3000 RUST_LOG=info
CMD ["blog-api"]
