# Groovy (the choreographer app): instructions for AI assistants

Jason's TDM 155AI final project, named **Groovy** (tagline "Get groovy"): a web app for a choreographer's whole process. Vite + React + TypeScript, no server; projects and audio are saved in IndexedDB. Read `README.md` for the code map, and `../01-user-flow-draft.md` and `../02-decisions.md` for the design and what Jason has decided.

- Counts are the backbone: anything placed in time (notes, formations, comments) should attach to a position in an original song (Source id + song time) so it survives edits to the cut. Use `src/lib/counts.ts`.
- Priority stages: music cut, notes, blocking. Ask before large design decisions; Jason wants ideas worked out in conversation first.
- Check with `pnpm build` (typecheck + build). Try changes in the browser; `__choreo.addTestSong()` makes test music.
- **Saving steps:** each finished step gets a page in the portfolio at `portfolio-site/content/final/choreographer/process/progress/step-NN-….md`, with screenshots in `_images/`. The page has "What was built" (Claude may write it) and "What went well" / "What I didn't like" (Jason's own words; leave as "Coming soon."). The page's "Code:" line links to the step's commit (`github.com/JasonLin8888/choreographer/tree/<sha>`); no git tags.
- **Portfolio changes go to the `choreographer-progress` branch** of the portfolio repo (JasonLin8888/tdm155ai-portfolio), never `main`: `main` is the live site, and a separate Claude session manages it and merges from the branch.
- **Project notes on the site:** Jason wants anything relevant to the project on the portfolio. `../02-decisions.md` is mirrored at `portfolio-site/content/final/choreographer/process/decisions.md` (and `../01-user-flow-draft.md` at `brainstorming/user-flow-draft.md`): when the decisions file changes, update the site copy too, on the `choreographer-progress` branch.
