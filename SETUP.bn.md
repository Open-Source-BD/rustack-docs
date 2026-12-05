# Rustack Docs — চালানো ও ডিপ্লয় (বাংলা)

দরকার: **Node.js 24** (22.12+ এও চলে, `.nvmrc` দেখুন)। Docker ঐচ্ছিক।

```bash
unzip rustack-docs.zip && cd rustack-docs
make help                 # সব কমান্ডের তালিকা
```

## লোকালি চালানো

| কাজ | কমান্ড | ঠিকানা |
| --- | --- | --- |
| ডেভেলপমেন্ট (hot reload) | `make dev` | http://localhost:3000 |
| প্রোডাকশন বিল্ড + প্রিভিউ | `make build && make preview` | http://localhost:4000 |
| Docker-এ (Node লাগবে না) | `make docker-up` | http://localhost:8080 |
| Docs + Blog API + PostgreSQL | `make docker-api` (র‍্যান্ডম `JWT_SECRET` সহ `.env` নিজেই তৈরি হয়) | :8080 ও :3000/health |
| সব যাচাই | `make check` | |

`make` না থাকলে: `npm ci`, তারপর `npm run dev` / `npm run build` / `npm start`।
সার্চ (Pagefind) শুধু বিল্ডের পর কাজ করে, `npm run dev`-এ নয়।

## Ubuntu 24.04 সার্ভারে ডিপ্লয়

সাইটটি ডোমেইন বা সাবডোমেইনের রুটে (যেমন `docs.example.com`) থাকতে হবে, সাব-পাথে নয়।

```bash
# ১. সার্ভারে একবার (HTTPS-এর জন্য DNS আগে থেকেই সার্ভারে পয়েন্ট করা থাকতে হবে):
sudo bash deploy/ubuntu/setup-server.sh docs.example.com you@example.com

# ২. নিজের মেশিন বা CI থেকে, প্রতিবার রিলিজে:
make env                      # তারপর .env-এ DEPLOY_HOST=deploy@your-server দিন
make deploy                   # বিল্ড → নতুন release ফোল্ডারে rsync → atomic switch
make rollback                 # দরকার হলে আগের রিলিজে ফেরত
```

শেষ ৫টি রিলিজ `/var/www/rustack-docs/releases/`-এ থাকে; `out` হলো লাইভ রিলিজের symlink।

## Docker

```bash
docker build -t rustack-docs .
docker run -d -p 8080:80 --restart unless-stopped rustack-docs
```

TLS আপনার বিদ্যমান reverse proxy / load balancer-এ রাখুন। হেলথ চেক: `/healthz`।

## যেকোনো স্ট্যাটিক হোস্ট

`make zip` → `rustack-docs-static.zip`। Netlify, Cloudflare Pages, S3 + CloudFront বা cPanel-এ আপলোড করুন।

## Vercel

স্ট্যাটিক এক্সপোর্ট, তাই কোনো server function লাগে না। `vercel.json` আর `engines.node: 24.x` আগে থেকেই সেট করা।

- ড্যাশবোর্ড: GitHub/GitLab-এ push করুন, তারপর *Add New → Project → Import*। Framework: **Next.js**, বাকি সেটিং default।
- CLI: প্রজেক্ট রুট থেকে `npx vercel` (preview) / `npx vercel --prod` (production)।

Blog API (Rust) Vercel-এ চলবে না, ওটা Docker বা নিজের সার্ভারে চালান।

## CI/CD

- `Jenkinsfile`: lint → typecheck → generator যাচাই → বিল্ড → `main` ব্রাঞ্চে `deploy/deploy.sh` (SSH credential: `rustack-deploy`)।
- `.github/workflows/ci.yml`: GitHub Actions-এ একই চেক, বিল্ড করা সাইট artifact হিসেবে।

বিস্তারিত: `README.md`।
