// Character generation and avatar management
import { buildCharacterSpec, uuidv4, urlToDataUrl } from '../utils.js';
import { nanoBananaVisualPrompt, wsChat } from '../prompts.js';

let wsImageGen = null;

export function initCharacters() {
  if (!window.websim) {
    setTimeout(initCharacters, 100);
    return;
  }
  wsImageGen = window.wsImageGen;
}

export function extractCharactersFromScript(finalScript) {
  if (!finalScript) return [];
  const characterPattern = /^([A-Z][A-Z\s.-]+)(?=\\s*$|\\s*\(.*\)\s*$)/gm;
  const matches = finalScript.match(characterPattern);
  if (!matches) return [];

  const uniqueCharacters = [...new Set(matches.map(name => name.trim()))];

  return uniqueCharacters.filter(char =>
    char.length > 1 &&
    !['FADE IN', 'FADE OUT', 'CUT TO', 'INTERIOR', 'EXTERIOR', 'INT.', 'EXT.', 'INT', 'EXT', 'CONTINUED', 'V.O.', 'O.S.'].some(keyword => char.startsWith(keyword)) &&
    !/^\\s*$/.test(char)
  );
}

export async function generateCharacterProfiles({
  movieTitle,
  plot,
  genreIdea,
  eraSetting,
  photoStyle,
  characterProfiles,
  extrasProfiles,
  finalScript,
  characterIndexToRegenerate = null
}) {
  let systemPromptContent, userPromptContent;

  if (characterIndexToRegenerate !== null) {
    const characterToRegenerate = characterProfiles[characterIndexToRegenerate];
    if (!characterToRegenerate) {
      throw new Error("Character not found for regeneration.");
    }

    systemPromptContent = `You are a world-class casting director and character designer. Your task is to **refine and enhance the profile for a specific character**, keeping their core identity intact.
The output MUST be a JSON object with a "characters" array containing only this single character.
CRITICAL: Do NOT change the character's name.
For the character, provide:
- name
- physical: { age, sex, hair, eyes, nose, mouth, body, bodyType }
- clothing: { shirtColor, shirtType, pants, pantsColorTypeLength, skirt, skirtColor, skirtTypeLength, shorts, shortsType, shortsLength } (use "N/A" when not worn)
- personality
- role
Return ONLY the JSON.`;

    userPromptContent = `Movie: ${movieTitle}
Plot: ${plot}
Genre: ${genreIdea}
Era: ${eraSetting}

Refine the character profile for **${characterToRegenerate.name}**. Maintain their name and core role, but enhance the physical and clothing descriptions to be even more specific and detailed for the AI image generator.
The current profile is:
${JSON.stringify(characterToRegenerate, null, 2)}

Make the new profile more detailed and visually descriptive. Do not change the name.`;

  } else {
    const characterNamesFromScript = extractCharactersFromScript(finalScript);
    const characterPromptInfo = characterNamesFromScript.length > 0
      ? `The screenplay has been written. The primary characters detected are: ${characterNamesFromScript.join(', ')}. Base your profiles on these characters.`
      : `Create 3-5 main characters for the movie concept.`;

    const existingCharactersPrompt = characterProfiles.length > 0
      ? `Current characters are already defined: ${JSON.stringify(characterProfiles.map(p => p.name))}. If the script introduces new characters, create profiles for them. If the script contains characters from the existing list, you can either ignore them or refine their profiles based on the script's context. The script is the source of truth for characters.`
      : ``;

    systemPromptContent = `You are a world-class casting director and character designer. Create hyper-detailed character profiles for a ${genreIdea} movie set in ${eraSetting}.
Output MUST be {"characters":[...], "extras":[...]}.
For "characters": primary cast with:
 - name
 - physical: { age, sex, hair, eyes, nose, mouth, body, bodyType } with precise, immutable values
 - clothing: { shirtColor, shirtType, pants, pantsColorTypeLength, skirt, skirtColor, skirtTypeLength, shorts, shortsType, shortsLength } (use "N/A" when not worn)
 - personality
 - role
For "extras": create 4-8 consistent, reusable extras labeled with unique names (e.g., "Bar Patron 1", "City Commuter 2") with the same physical/clothing schema; add field isExtra: true. Make them generic to the setting and lock wardrobe for continuity.
CRITICAL: Use concrete specifics to ensure visual consistency. Return ONLY JSON.`;

    userPromptContent = `Movie: ${movieTitle}
Plot: ${plot}
Genre: ${genreIdea}
Era: ${eraSetting}
Photo Style: ${photoStyle}
${existingCharactersPrompt}

Create character profiles for this movie concept with hyper-detailed, consistent physical descriptions.`;
  }

  const completion = await wsChat({
    messages: [
      { role: "system", content: systemPromptContent },
      { role: "user", content: userPromptContent }
    ],
    json: true
  });

  const characterData = JSON.parse(completion.content);

  if (!characterData.characters || !Array.isArray(characterData.characters) || characterData.characters.length === 0) {
    throw new Error('No characters array generated or it is empty');
  }

  return characterData;
}

export async function generateCharacterAvatar({
  index,
  character,
  movieTitle,
  genreIdea,
  eraSetting,
  photoStyle
}) {
  const promptPayload = {
    movieTitle,
    genreIdea,
    eraSetting,
    photoStyle,
    shot: {
      camera: "CLOSE-UP portrait",
      environment: "neutral gray studio backdrop",
      action: "head-and-shoulders, neutral expression, facing camera, high-detail, photorealistic"
    },
    characterSheet: [buildCharacterSpec(character)]
  };

  if (character.faceRefUrl) {
    promptPayload.shot.action += ` Must perfectly match the provided reference image for face, hair, and build.`;
  }

  const prompt = await nanoBananaVisualPrompt(promptPayload);

  const imageGenPayload = { prompt, aspect_ratio: "1:1" };
  if (character.faceRefUrl) {
    try {
      const dataUrl = await urlToDataUrl(character.faceRefUrl);
      if (dataUrl) imageGenPayload.image_inputs = [{ url: dataUrl }];
    } catch (e) {
      console.warn("Avatar ref image blocked/failed:", e);
    }
  }

  const res = await wsImageGen(imageGenPayload);
  return res.url;
}

export async function generateExtrasAvatar({
  extra,
  movieTitle,
  genreIdea,
  eraSetting,
  photoStyle
}) {
  const prompt = await nanoBananaVisualPrompt({
    movieTitle,
    genreIdea,
    eraSetting,
    photoStyle,
    shot: { camera: "CLOSE-UP", environment: "neutral gray studio", action: "head-and-shoulders portrait" },
    characterSheet: [buildCharacterSpec(extra)]
  });
  const res = await wsImageGen({ prompt, aspect_ratio: "1:1" });
  return res.url;
}