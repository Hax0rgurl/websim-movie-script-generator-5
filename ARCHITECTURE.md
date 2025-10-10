High-Level Modularization Plan (Phase 1 → Phase 3)

Phase 1 (non-breaking, minimal extraction):
- Extract stateless UI components (SplashPage, TutorialPage, ProgressHUD) into components.js loaded as a module.
- Keep main logic, state, and rendering flow in the existing inline Babel script to avoid regressions.
- Provide a shared window.Components namespace accessed by the existing code.

Phase 2 (progressive modularization):
- Create utils.js: shared helpers (rate-limit queue, sleep, websim wrappers, urlToDataUrl, getSceneKey).
- Create prompts.js: nanoBananaVisualPrompt and any LLM prompt builders.
- Create data.js: WebsimSocket init, persistence helpers (saveProjectState, loadProjectState), schema management.
- Create features/*: characters.js (profile generation, avatar generation), script.js (screenplay generation), storyboard.js (minute breakdown, shot image generation), export.js (ZIP export).
- App.jsx: move React app wiring into a module; maintain window.App mount to preserve entry point.

Phase 3 (full module migration):
- Replace UMD React + Babel with ESM React via import map, split into modules with type=module.
- Ensure all async/await contexts are within async functions; remove inline Babel reliance.
- Add route-level splits or dynamic imports if needed.

Design Goals:
- Zero visual regressions, keep current UX intact.
- Incremental refactor so any failure is localized.
- Strong separation of concerns by feature.
- Use window.* namespaces to interop with legacy inline code until Phase 3.

File/Folder Map:
- index.html: bootstraps import maps + modules; minimal inline for root mount (until Phase 3).
- styles.css: unchanged (global styling).
- components.js: stateless presentational components.
- utils.js: common utils, rate-limiting, websim wrappers (future).
- prompts.js: prompt building and LLM helpers (future).
- data.js: DB schema, persistence (future).
- features/characters.js: character generation and avatar pipelines (future).
- features/script.js: screenplay generation (future).
- features/storyboard.js: minute breakdown + image generation (future).
- features/export.js: ZIP export and upload (future).