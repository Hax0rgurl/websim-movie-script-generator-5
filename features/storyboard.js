// Minute breakdown and shot generation
import { buildCharacterSpec, getSceneKey, urlToDataUrl, wsChat, wsImageGen, wsVideoGen } from '../utils.js';
import { nanoBananaVisualPrompt } from '../prompts.js';

export async function generateMinuteBreakdown({
  minuteNumber,
  minutesToExtract,
  finalScript
}) {
  const completion = await wsChat({
    messages: [
      {
        role: "system",
        content: `Analyze minute ${minuteNumber} of this ${minutesToExtract}-minute script and create exactly 12 shots. Return JSON with this structure:
{
    "script": "The script content for this minute",
    "shots": [
        {
            "shotNumber": 1,
            "camera": "camera angle/movement (e.g., CLOSE-UP, MEDIUM SHOT, WIDE SHOT, etc.)",
            "environment": "single, specific location (LOCKED)",
            "action": "what happens in this shot (visual-only)",
            "objects": ["list of props or items characters hold/wear/use"],
            "cast": {
                "characters": ["character names in this shot"]
            }
        }
    ]
}
Make sure to return exactly 12 shots numbered 1-12.`
      },
      {
        role: "user",
        content: `Script: ${finalScript}\n\nBreak down minute ${minuteNumber} of ${minutesToExtract} total minutes into exactly 12 shots.`
      }
    ],
    json: true
  });

  const minuteBreakdown = JSON.parse(completion.content);

  // Ensure exactly 12 shots
  if (minuteBreakdown.shots.length !== 12) {
    while (minuteBreakdown.shots.length < 12) {
      const lastShot = minuteBreakdown.shots[minuteBreakdown.shots.length - 1];
      minuteBreakdown.shots.push({
        shotNumber: minuteBreakdown.shots.length + 1,
        camera: lastShot?.camera || "MEDIUM SHOT",
        environment: lastShot?.environment || "Same location",
        action: "Continue scene",
        cast: lastShot?.cast || { characters: [] }
      });
    }
    minuteBreakdown.shots = minuteBreakdown.shots.slice(0, 12);
    minuteBreakdown.shots.forEach((shot, index) => {
      shot.shotNumber = index + 1;
    });
  }

  return minuteBreakdown;
}

export async function generateImageForShot({
  shot,
  movieTitle,
  genreIdea,
  eraSetting,
  photoStyle,
  characterProfiles,
  extrasProfiles,
  sceneRefs,
  previousShotImageUrl = null,
  customPrompt = null
}) {
  const characterSheet = [];
  const character_ref_urls = [];
  const allPeople = [...characterProfiles, ...extrasProfiles];

  if (shot.cast?.characters && allPeople.length > 0) {
    for (const charName of shot.cast?.characters || []) {
      const charDetail = allPeople.find(c => {
        const cNameLower = c.name.toLowerCase();
        const charNameLower = charName.toLowerCase().trim();
        return cNameLower === charNameLower || cNameLower.split(' ')[0] === charNameLower;
      });

      if (charDetail) {
        characterSheet.push(buildCharacterSpec(charDetail));
        const refUrl = (!charDetail.isExtra && (charDetail.faceRefUrl || charDetail.avatarUrl)) ? (charDetail.faceRefUrl || charDetail.avatarUrl) : null;
        if (refUrl) {
          character_ref_urls.push(refUrl);
        }
      }
    }
  }

  const genericCrowdTerms = /(extra|extras|crowd|bystander|patron|commuter|passer|students|audience|spectator)/i;
  const missingRefs = (shot.cast?.characters || []).filter(n => {
    if (genericCrowdTerms.test(n)) return false;
    const c = allPeople.find(x => x.name.toLowerCase() === n.toLowerCase().trim() || x.name.split(' ')[0].toLowerCase() === n.toLowerCase().trim());
    if (!c) return false;
    return !c.isExtra && !(c.faceRefUrl || c.avatarUrl);
  });
  if (missingRefs.length) {
    console.warn(`Missing face refs: ${missingRefs.join(', ')}. Proceeding without them.`);
  }

  if ((shot.cast?.characters?.some(n => genericCrowdTerms.test(n)) || /crowd|busy|market|bar|street|audience|school|station/i.test(shot.environment + ' ' + shot.action)) && extrasProfiles.length) {
    const toAdd = Math.min(4, extrasProfiles.length);
    for (let i = 0; i < toAdd; i++) {
      characterSheet.push(buildCharacterSpec(extrasProfiles[i]));
      if (extrasProfiles[i].avatarUrl) character_ref_urls.push(extrasProfiles[i].avatarUrl);
    }
  }

  const sKey = getSceneKey(shot.environment);
  const continuityImageUrl = sceneRefs[sKey] || previousShotImageUrl;

  let image_inputs = [];
  if (character_ref_urls.length > 0) {
    try {
      const dataUrls = await Promise.all(character_ref_urls.map(url => urlToDataUrl(url)));
      image_inputs = dataUrls.filter(Boolean).map(dataUrl => ({ url: dataUrl }));
    } catch (e) {
      console.warn(`Ref images blocked/failed:`, e);
    }
  }

  const visualPrompt = customPrompt || await nanoBananaVisualPrompt({
    movieTitle, genreIdea, eraSetting, photoStyle,
    shot: {
      camera: shot.camera,
      environment: shot.environment,
      action: shot.action.replace(/['\"\"\"''].*?['\"\"\"'']|says|tells|speaks|shouts|whispers|dialogue/gi, '')
    },
    characterSheet,
    continuityImageUrl,
    shotObjects: shot.objects || []
  });
  
  shot.prompt = visualPrompt;
  const imageGenPayload = { prompt: visualPrompt, aspect_ratio: "16:9" };
  if (image_inputs.length > 0) {
    imageGenPayload.image_inputs = image_inputs;
  }
  const imageResult = await wsImageGen(imageGenPayload);

  shot.imageUrl = imageResult.url;

  return { imageUrl: imageResult.url, sceneKey: sKey };
}

export async function generateVideoForShot({ shot }) {
  if (!shot.imageUrl) throw new Error("No image available for video generation");
  
  const videoPrompt = `${shot.camera}, ${shot.action}, ${shot.environment}. Cinematic motion, high quality.`;
  
  const result = await wsVideoGen({
    prompt: videoPrompt,
    image_url: shot.imageUrl
  });
  
  return result.url;
}