Modularization Plan, Rubric, and Reasoning (Phase 1 — Simple App with Multiple Scripts)

Overview
- Objective: Keep a simple, working app while mapping a modular architecture that can be progressively extracted without breaking functionality.
- Approach: Phase 1 moves only stateless UI components into a separate module and documents the intended modular boundaries. The core logic and state remain inline to minimize risk.

Why a phased approach?
- Stability: Current UX is complex (LLM orchestration, rate limiting, image generation, persistence). Moving everything at once risks regressions.
- Clarity: Documenting module boundaries first ensures future refactors follow a clear contract.
- Simplicity: The first page continues to use multiple scripts (import map, module for components, UMD React, Babel, JSZip), so no bundler is required and no top-level async pitfalls are introduced.

Module Map (Now and Next)
- index.html (now): 
  - Multiple scripts: import map, components.js (module), React UMD, ReactDOM UMD, Babel, JSZip, and a tiny module to expose WebsimSocket.
  - React app (inline script via Babel): Orchestrates state, LLM calls, image gen, persistence, and export.
- components.js (now):
  - Stateless, presentational only: SplashPage, TutorialPage, ProgressHUD.
  - Consumed via window.Components.
- Phase 2 targets (to be created later):
  - utils.js: Rate limiter, retry, sleep, uuid, urlToDataUrl, getSceneKey, wrappers to websim.chat/imageGen.
  - prompts.js: nanoBananaVisualPrompt and tightly-scoped prompt builders.
  - data.js: WebsimSocket init, saveProjectState, loadProjectState, schema constants.
  - features/characters.js: buildCharacterSpec, generateCharacterProfiles, generateCharacterAvatar, generateExtrasAvatarsForAll.
  - features/script.js: generateScript, extractCharactersFromScript.
  - features/storyboard.js: generateMinute, generateImageForShot, regenerateShot.
  - features/export.js: exportPitchDeck, storeImageLocally.
- Phase 3:
  - Replace UMD React + Babel with ESM React via import map.
  - Split MainApp and App shell into App.jsx, import modules directly.
  - Optional: route-level code-splitting and dynamic imports.

Function & Responsibility Rubric (Authoritative Placement)
1) UI Components (components.js)
- SplashPage(props): Landing CTA. No side effects.
- TutorialPage(props): “How it works”. No side effects.
- ProgressHUD({ progress }): Non-blocking top bar. Purely controlled via props.

2) Core App State & Orchestration (index.html inline for Phase 1 → App.jsx in Phase 3)
- MainApp(): Owns global state and orchestrates flows.
  - State: movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract, minutes, finalScript, progress, loading flags.
  - Derived gating: canProceedToCharacters, canProceedToScript, canProceedToMinutes.
  - Actions:
    - generateCharacterProfiles(characterIndexToRegenerate?)
    - generateCharacterAvatar(index, profiles)
    - generateExtrasAvatarsForAll(profiles)
    - generateScript()
    - extractCharactersFromScript()
    - generateMinute(minuteNumber)
    - generateImageForShot(shot, minute, shotNumber, isRegenerate, previousShotImageUrl)
    - regenerateShot(minuteIndex, shotIndex)
    - exportPitchDeck()
    - storeImageLocally(imageUrl, imageKey)
    - handleUploadFaceRef(index)
  - Persistence:
    - saveProjectState(state) via WebsimSocket upsert.
    - Load by title slug on change.

3) Data & Persistence (data.js — Phase 2)
- room = new WebsimSocket({ schema })
- saveProjectState(state)
- loadProjectState(id)
- Schema DTO: {
  movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract,
  zipFileUrl, characterProfiles, extrasProfiles, finalScript
}

4) Utils (utils.js — Phase 2)
- Rate-limit & retry: __enqueue(job), __run(), __sleep(ms), __withRetry(fn)
- urlToDataUrl(url): Safe CORS fetch + DataURL conversion
- uuidv4()
- getSceneKey(env)
- wsChat(args), wsImageGen(args): queued wrappers around websim APIs

5) Prompts (prompts.js — Phase 2)
- nanoBananaVisualPrompt(payload): Returns JSON { prompt } using strict locks
- Character prompts: creation/refinement JSON schemas
- Script prompts: screenplay format constraints

6) Features (features/* — Phase 2)
- characters.js:
  - buildCharacterSpec(c)
  - generateCharacterProfiles(characterIndexToRegenerate?)
  - generateCharacterAvatar(index, profiles)
  - generateExtrasAvatarsForAll(profiles)
- script.js:
  - generateScript()
  - extractCharactersFromScript()
- storyboard.js:
  - generateMinute(minuteNumber)
  - generateImageForShot(shot, minute, shotNumber, isRegenerate, previousShotImageUrl)
  - regenerateShot(minuteIndex, shotIndex)
- export.js:
  - exportPitchDeck()
  - storeImageLocally(imageUrl, imageKey)

Design Principles & Reasoning (Verbose)
- Separation of Concerns:
  - Components are pure, state-free, and reusable; they render only based on props.
  - Orchestration lives in the App-level module so all async and cross-cutting concerns are centralized.
  - Feature modules group logical units (characters, script, storyboard, export), making it easy to test and reason about.
- Performance & Stability:
  - Rate-limit queue + exponential backoff is centralized to protect API quotas and prevent cascading failures.
  - Continuity strategy (sceneRefs + previousShotImageUrl) ensures visual coherence without over-fetching.
- Extensibility:
  - The data layer abstracts WebsimSocket; future schemas or overlays can be swapped without touching UI.
  - Prompt builders isolate LLM changes; model-specific tuning doesn’t leak across the app.
- Accessibility & UX:
  - ProgressHUD is non-blocking and lives at the top so long operations are visible without freezing UX.
  - Step gating prevents invalid flows and reduces user error.
- Risk Mitigation:
  - Phase 1 preserves the inline script and current runtime environment (UMD React + Babel) to avoid top-level await or ESM migration issues.
  - Future phases are strictly additive, with clear contracts already defined.

What “Start with a simple app” means here
- We keep the existing experience intact; no new state machines or router.
- We extracted only presentational components to components.js.
- We documented a clear path to full modularity with zero functional changes today.

First Page Using Multiple Scripts (Explicit)
- index.html loads:
  - import map (for WebsimSocket ESM)
  - components.js (module)
  - React UMD + ReactDOM UMD
  - Babel Standalone (for inline JSX-like transpilation)
  - JSZip for packaging
  - Tiny module exposing WebsimSocket into window for compatibility
- This satisfies “start with the first page which uses multiple scripts,” while setting up for future module extraction.

How to proceed next (Phase 2)
- Create utils.js and move rate-limit, retry, wrappers, and helpers.
- Create prompts.js and move nanoBananaVisualPrompt, plus character/script prompt builders.
- Create data.js for schema and persistence helpers.
- Create features/* modules, import them into the inline app or App.jsx (when we migrate to ESM React).
- Replace inline implementations with imported functions gradually, feature by feature.

