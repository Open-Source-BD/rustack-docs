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

`docker compose up -d --build` `.env` থেকে `NEXT_PUBLIC_SITE_URL` নিয়ে ইমেজ বিল্ডে পাঠায়; এটি `.env`-এ না দিলে সাইট noindex হয়ে যাবে।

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

### সাইট URL ও ইনডেক্সিং

canonical URL, sitemap, hreflang আর Open Graph-এর জন্য সাইটের পাবলিক URL লাগে:

- `NEXT_PUBLIC_SITE_URL` সেট থাকলে সেটাই ব্যবহার হয় (যেমন `https://docs.example.com`)।
- Vercel-এ `VERCEL_PROJECT_PRODUCTION_URL` নিজে থেকেই ব্যবহার হয়।
- কিছুই না থাকলে `http://localhost:3000`।

URL জানা থাকলে এবং `VERCEL_ENV` সেট না থাকলে বা `production` হলেই সাইট ইনডেক্সযোগ্য হয়। Vercel preview, বা ভ্যারিয়েবল ছাড়া
Docker/Jenkins বিল্ডে `robots.txt` সব ব্লক করে, প্রতিটি পেজে `noindex, nofollow` বসে, আর বিল্ডে `[seo] Site is not indexable...` ছাপা হয়।
এটা ইচ্ছাকৃত। Docker-এ `--build-arg NEXT_PUBLIC_SITE_URL=https://docs.example.com` দিন; Jenkins-এ `Jenkinsfile`-এ env var হিসেবে সেট করুন।

### Google-এ সাবমিট

1. Vercel: Project, Settings, Environment Variables-এ **Production**-এর জন্য `NEXT_PUBLIC_SITE_URL` যোগ করুন, তারপর redeploy করুন।
2. Search Console: Add property, **Domain** বেছে DNS TXT রেকর্ড দিয়ে verify করুন।
3. Sitemaps-এ `https://<আপনার-ডোমেইন>/sitemap.xml` সাবমিট করুন।
4. URL Inspection-এ `/en/` আর `/bn/` দিয়ে Request indexing করুন।

লোকালি যাচাই: `make verify-seo`।

## CI/CD

- `Jenkinsfile`: lint → typecheck → generator যাচাই → বিল্ড → `main` ব্রাঞ্চে `deploy/deploy.sh` (SSH credential: `rustack-deploy`)।
- `.github/workflows/ci.yml`: GitHub Actions-এ একই চেক, বিল্ড করা সাইট artifact হিসেবে।

বিস্তারিত: `README.md`।
