Function & Responsibility Rubric (What goes where and why)

1) UI Components (components.js)
- SplashPage(props): Pure presentational. Renders landing CTA.
- TutorialPage(props): Pure presentational. Renders how-it-works steps.
- ProgressHUD({ progress }): Displays single top progress bar; must be controlled via props only.

2) Core App State & Orchestration (index.html inline → App.jsx later)
- MainApp(): Owns global state: title, plot, genre, era, photoStyle, minutesToExtract, minutes, finalScript, loading flags.
- Step navigation & gating: Derived booleans (canProceedToCharacters, canProceedToScript, canProceedToMinutes).
- Event handlers: generateCharacterProfiles, generateScript, generateMinute, exportPitchDeck, regenerateShot, handleUploadFaceRef.
- Progress controls: showProgress(message, percent), hideProgress(delay).

3) Data & Persistence (data.js - future)
- room = new WebsimSocket({ schema }): Initialize socket with schema.
- saveProjectState(state): Upsert project state by id (slugified title).
- loadProjectState(id): Fetch latest project state by id.
- DTO Contracts: { movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract, zipFileUrl, characterProfiles, extrasProfiles, finalScript }.

4) Utils (utils.js - future)
- __enqueue(job), __run(), __sleep(ms), __withRetry(fn): Rate-limit & retry wrappers to protect API calls.
- urlToDataUrl(url): Safe fetch with CORS check; convert to data URL for image inputs.
- uuidv4(): Generate IDs for new character/extras records.
- getSceneKey(env): Normalize location strings for continuity mapping.

5) Prompt Builders & LLM Calls (prompts.js - future)
- nanoBananaVisualPrompt(payload): Returns dense visual prompt JSON via wsChat; enforces locks (location/character/wardrobe/objects).
- Character generation/refinement prompts: system+user content for characters & extras.
- Script generation prompts: screenplay format constraints.

6) Feature Modules (features/* - future)
- characters.js:
  - buildCharacterSpec(c): Assemble immutable physical and wardrobe lines for prompts.
  - generateCharacterProfiles(characterIndexToRegenerate?): LLM call + merge logic.
  - generateCharacterAvatar(index, profiles): Avatar by character sheet; handles faceRef.
  - generateExtrasAvatarsForAll(profiles): Batch extras portrait generation.
- script.js:
  - generateScript(): Leverages defined characters, produces screenplay text.
  - extractCharactersFromScript(): Parse screenplay for character names.
- storyboard.js:
  - generateMinute(minuteNumber): Creates 12-shot breakdown via LLM; orchestrates per-shot image generation.
  - generateImageForShot(shot, minute, shotNumber, isRegenerate, previousShotImageUrl): Prompt assembly + imageGen + continuity.
  - regenerateShot(minuteIndex, shotIndex): Re-run one shot; preserve continuity.
- export.js:
  - exportPitchDeck(): Build ZIP (HTML + images + screenplay), upload via websim.upload, trigger download.
  - storeImageLocally(imageUrl, imageKey): Cache blobs to avoid refetch when possible.

7) Styling & Accessibility
- styles.css: Keep consistent neon aesthetic. Ensure readable contrasts, avoid intrusive animations. ProgressHUD should be non-blocking and unobtrusive.

Inter-module Contracts:
- Components consume props only, no direct side effects.
- Feature modules return Promises and accept data structures from App state.
- Utils expose pure functions; no UI dependencies.
- Data module strictly handles persistence and schema; no UI.

Testing & Safety:
- Phase 1 changes do not alter state or logic paths; only move presentational components.
- Ensure fallbacks when avatars/refs are missing.
- Keep async/await inside async functions only; no top-level await.

