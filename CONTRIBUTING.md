# Contributing to Rustack Docs

Thanks for helping. Fixes, new pages, translations and bug reports are all welcome.

## Before you start

- For a small fix (typo, broken link, wrong code), open a pull request directly.
- For a new page, a new section or a large change, [open an issue](https://github.com/Open-Source-BD/rustack-docs/issues/new/choose)
  first so we can agree on the scope.
- Be kind. This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up

Requirements: Node.js 24 (`.nvmrc`), npm. Rust and Docker only if you change the Rust examples.

```bash
git clone https://github.com/<you>/rustack-docs.git && cd rustack-docs
npm ci
npm run dev          # http://localhost:3000
```

## Writing or changing a page

1. Every page is listed in `lib/nav.ts` (slug, English and Bangla title, level).
2. The English page lives in `content/en/<slug>.mdx`, the Bangla page in `content/bn/<slug>.mdx`, at the same path.
3. Link to other pages as `/docs/<slug>`; the language prefix is added for you.
4. Code in the docs must come from code that compiles in `examples/blog-api` or `examples/snippets/*`.
   Change the example first, check it builds, then copy it into the page.

See the README section [Writing a page](README.md#writing-a-page) for front matter and MDX components.

## Translating to Bangla

- A Bangla page that does not exist yet falls back to English with a notice, so partial work is fine:
  translate one page per pull request.
- Keep code, identifiers, commands and file names in English. Translate prose, headings and comments in prose.
- Keep the English anchor on translated headings so links keep working: `## পারফরম্যান্স \{#performance}`.
- UI strings (buttons, labels) live in `lib/i18n.ts`; every key needs both `en` and `bn`.
- Common technical terms (database, query, migration, middleware) may stay in English where that reads more
  naturally to Bangladeshi developers.

## Checks before you open a pull request

```bash
make check     # lint, typecheck, playground and schema designer generators
npm test       # unit tests
```

If you changed the playground or the schema designer UI:

```bash
npm run build
npm run check:playground-ui
npm run check:schema-designer-ui
```

If you changed Rust code:

```bash
cd examples/blog-api && docker compose up -d && cargo test -- --test-threads=1 && cargo build --examples
```

CI runs the same checks on every pull request.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org): `docs: …`, `fix(playground): …`, `feat(schema-designer): …`.
- One topic per pull request. Describe what changed and why; add a screenshot for visible changes.
- User-facing changes get a line in `CHANGELOG.md` under an `Unreleased` heading.

## License

By contributing you agree that your contribution is licensed under the project's dual
[MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE) license, without any additional terms.
