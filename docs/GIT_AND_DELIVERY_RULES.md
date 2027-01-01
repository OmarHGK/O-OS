# O-OS — Git, Documentation & Delivery Rules (MANDATORY)

## 1. Mandatory Remote Repository Synchronization
- **Remote URL:** `https://github.com/OmarHGK/O-OS.git`
- **NON-NEGOTIABLE RULE:** **Any and every update, milestone, fix, or feature addition MUST be committed and pushed to `https://github.com/OmarHGK/O-OS.git`.**
- Never leave completed work unpushed locally. After each phase/milestone (and before ending any turn/swarm session):
  1. Run verification (`tsc --noEmit`, tests, build).
  2. Stage and commit with clear, descriptive Conventional Commit messages (e.g., `feat(bridge): implement DWM acrylic and SMTC media daemon`, `feat(finder): add Miller Columns and Spacebar Quick Look`).
  3. Push to `origin main` (`git push origin main`).

## 2. README & Documentation Hygiene
- Keep `README.md` **polished, accurate, and impressive** at all times:
  - Update setup/run/build instructions as soon as scripts are added (`pnpm install`, `pnpm run build:bridge`, `pnpm dev`, `pnpm dist`).
  - Keep screenshots, keyboard shortcut tables, feature checklists, and safety/recovery instructions (`Ctrl+Alt+Shift+R`) up to date.
  - Never leave placeholder or broken links in `README.md`.

## 3. Quality & Safety Gates Before Every Push
- `pnpm run typecheck` (`tsc --noEmit`) passes with zero errors.
- `native/build-bridge.ps1` compiles `o-os-bridge.exe` with zero errors.
- `pnpm test` (Vitest suite) passes 100%.
- `pnpm run build` succeeds cleanly.
- Verify no temporary files, `node_modules/`, compiled binaries, or personal secrets are committed (keep `.gitignore` clean).
- Verify safe taskbar & WorkArea restoration before any release build.
