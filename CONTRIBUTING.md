# Contributing to BorgDock

Thanks for taking a look. BorgDock is maintained by one person, so a short issue before a large pull request saves us both time.

## Issues

- **Bugs:** say what you did, what you expected and what happened, with the BorgDock version (Settings → Updates) and your OS. The log is at `%APPDATA%\BorgDock\logs\borgdock.log` on Windows; attach the lines around the problem.
- **Ideas:** describe the problem you have, not only the feature you want.
- **Security problems:** never in a public issue. See [SECURITY.md](SECURITY.md).

## Pull requests

1. Run `bun install` at the repository root, then `bun run tauri dev` to start the app.
2. Keep a pull request to one change. Write a test first for new behaviour (vitest next to the code, `cargo test` for Rust).
3. Before you push: `bun run lint`, `bun run test` and, in `src/BorgDock.Tauri`, `bunx tsc -b`. A change to Rust commands also needs `bun run bindings`.
4. A change to what a screen shows needs a screenshot in the pull request, and a Storybook story when the component has one.
5. Use made-up data in fixtures, tests, stories and screenshots (`acme`, `example.com`). This repository is public: no real company, customer, host or person names.

[CLAUDE.md](CLAUDE.md) explains the architecture and the traps we have already fallen into. It is written for coding agents, and it is the best map of the code for people too.

## Licence

By contributing you agree that your contribution is licensed under the [MIT licence](LICENSE).
