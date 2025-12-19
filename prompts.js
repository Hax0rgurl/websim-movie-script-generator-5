// LLM prompt builders
import { __enqueue, __withRetry } from './utils.js';

let wsChat = null;

export function initPrompts() {
  if (!window.websim) {
    setTimeout(initPrompts, 100);
    return;
  }
  wsChat = (args) => __enqueue(() => __withRetry(() => window.websim.chat.completions.create(args)));
}

export async function nanoBananaVisualPrompt({ movieTitle, genreIdea, eraSetting, photoStyle, shot, characterSheet, continuityImageUrl, shotObjects }) {
  const continuityInstruction = continuityImageUrl
    ? "5.  **Scene Continuity (CRITICAL):** A reference image from the immediately preceding shot is provided. Maintain the overall composition, lighting, environment, and character appearances from this reference as a direct visual baseline. The current action should be a logical continuation from this previous shot."
    : "5.  **Action:** Describe the action of the scene. Be concise and visual. Remove all non-visual elements like dialogue, sounds, or internal thoughts.";

  const completion = await wsChat({
    messages: [
      {
        role: "system",
        content: `You are an expert prompt engineer for the Gemini 2.5 Flash image generation model. Convert a scene description into a single, dense, visual-only prompt using the NANO BANANA methodology to LOCK: location, character features, wardrobe, and objects.
Rules:
1) STYLE FIRST: begin with photoStyle; add precise cinematography/lighting.
2) SCENE COMPOSITION: camera, angle, lens, lighting, depth of field.
3) LOCATION LOCK (CRITICAL): specify ONE definitive location; preserve layout, furniture, windows, signage, palette, lighting across shots in this location.
4) CHARACTER LOCK (ABSOLUTE): for EACH character include a sheet with immutable physical features and WARDROBE LOCK; perfectly replicate reference face/hair/build.
5) ${continuityInstruction}
6) OBJECTS LOCK: enumerate every prop/item characters hold/wear/use in this shot; include exact names and placements.
7) QUALITY: photorealistic, hyperdetailed, filmic color, sharp focus. FORBIDDEN: text/dialogue on screen.
SIGNATURE: end with token "NANO BANANA".
Output ONLY JSON: {"prompt":"<your_prompt>"}`
      },
      { role: "user", content: JSON.stringify({ movieTitle, genreIdea, eraSetting, photoStyle, shot, characterSheet, continuityImageUrl, objects: shotObjects || [] }) }
    ],
    json: true
  });
  const { prompt } = JSON.parse(completion.content || '{"prompt":""}');
  return prompt;
}

export { wsChat };