# Choreographer app: instructions for AI assistants

Jason's TDM 155AI final project: a web app for a choreographer's whole process. Vite + React + TypeScript, no server; projects and audio are saved in IndexedDB. Read `README.md` for the code map, and `../01-user-flow-draft.md` and `../02-decisions.md` for the design and what Jason has decided.

- Counts are the backbone: anything placed in time (notes, formations, comments) should attach to a position in an original song (Source id + song time) so it survives edits to the cut. Use `src/lib/counts.ts`.
- Priority stages: music cut, notes, blocking. Ask before large design decisions; Jason wants ideas worked out in conversation first.
- Check with `pnpm build` (typecheck + build). Try changes in the browser; `__choreo.addTestSong()` makes test music.
- **Saving steps:** each finished step gets an annotated git tag (`step-NN-short-name`) and a page in the portfolio at `portfolio-site/content/final/choreographer/process/progress/step-NN-….md`, with screenshots in `_images/`. The page has "What was built" (Claude may write it) and "What went well" / "What I didn't like" (Jason's own words; leave as "Coming soon.").
- **Portfolio changes go to the `choreographer-progress` branch** of the portfolio repo (JasonLin8888/tdm155ai-portfolio), never `main`: `main` is the live site, and a separate Claude session manages it and merges from the branch. Pushing tags from the cloud session is blocked, so tell Jason the `git tag … && git push origin <tag>` command to run.
