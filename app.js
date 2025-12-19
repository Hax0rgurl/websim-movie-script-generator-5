// Core React app and orchestration moved from inline script in index.html

const { useState, useEffect, useCallback, createElement } = window.React;
const { createRoot } = window.ReactDOM;

// Lazy load Remotion components
let Player, Img, AbsoluteFill, useCurrentFrame, interpolate, Sequence;
const loadRemotion = async () => {
  if (!Player) {
    const playerModule = await import('@websim/remotion/player');
    Player = playerModule.Player;
    const remotion = await import('remotion');
    Img = remotion.Img;
    AbsoluteFill = remotion.AbsoluteFill;
    useCurrentFrame = remotion.useCurrentFrame;
    interpolate = remotion.interpolate;
    Sequence = remotion.Sequence;
  }
  return { Player, Img, AbsoluteFill, useCurrentFrame, interpolate, Sequence };
};

// rate-limit queue + retry to avoid "Rate limit exceeded"
const __rlq = [];
let __active = 0;
const __limit = 2;

function __sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function __run() {
  if (__active >= __limit || !__rlq.length) return;
  __active++;
  const { job, res, rej } = __rlq.shift();
  try {
    res(await job());
  } catch (e) {
    rej(e);
  } finally {
    __active--;
    setTimeout(__run, 650);
  }
}

function __enqueue(job) {
  return new Promise((res, rej) => {
    __rlq.push({ job, res, rej });
    __run();
  });
}

async function __withRetry(fn, tries = 5, base = 800) {
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = e?.message || e?.toString() || '';
      if (!/rate limit/i.test(msg) && i > 1) throw e;
      await __sleep(base * Math.pow(1.6, i));
    }
  }
  throw new Error('Failed after retries');
}

// Initialize WebsimSocket with proper schema
const room = new window.WebsimSocket({
  schema: {
    project: {
      id: "text",
      movieTitle: "text",
      plot: "text",
      genreIdea: "text",
      eraSetting: "text",
      photoStyle: "text",
      minutesToExtract: "integer",
      zipFileUrl: "text",
      characterProfiles: "jsonb",
      extrasProfiles: "jsonb",
      finalScript: "text",
      created_at: "timestamptz"
    }
  }
});

(function __wrapWebsim() {
  if (!window.websim) return setTimeout(__wrapWebsim, 100);
  window.wsChat = (args) => __enqueue(() => __withRetry(() => window.websim.chat.completions.create(args)));
  window.wsImageGen = (args) => __enqueue(() => __withRetry(() => window.websim.imageGen(args)));
})();

window.addEventListener('unhandledrejection', (e) => {
  const msg = e?.reason?.message || e?.reason?.toString() || '';
  if (/rate limit/i.test(msg)) {
    console.warn('Rate limit hit; queued with backoff.');
    e.preventDefault();
  }
});

function MainApp() {
  const [movieTitle, setMovieTitle] = useState('');
  const [plot, setPlot] = useState('');
  const [genreIdea, setGenreIdea] = useState('');
  const [eraSetting, setEraSetting] = useState('');
  const [photoStyle, setPhotoStyle] = useState('cinematic');
  const [minutesToExtract, setMinutesToExtract] = useState(5);
  const [minutes, setMinutes] = useState([]);
  const [finalScript, setFinalScript] = useState('');
  const [loading, setLoading] = useState(false);
  const [characterLoading, setCharacterLoading] = useState(false);
  const [scriptLoading, setScriptLoading] = useState(false);
  const [minuteLoading, setMinuteLoading] = useState(false);
  const [currentMinute, setCurrentMinute] = useState(0);
  const [characterProfiles, setCharacterProfiles] = useState([]);
  const [extrasProfiles, setExtrasProfiles] = useState([]);
  const [step, setStep] = useState(1); // 1: idea, 2: characters, 3: script, 4: minutes
  const [imageBlobs, setImageBlobs] = useState(new Map()); // Store image blobs locally
  const [regeneratingShot, setRegeneratingShot] = useState(null);
  const [regeneratingCharacter, setRegeneratingCharacter] = useState(null);
  const [generatingAvatar, setGeneratingAvatar] = useState(null); // new state for avatar generation indicator
  const [avatarQueue, setAvatarQueue] = useState([]);
  const [sceneRefs, setSceneRefs] = useState({});
  const [progress, setProgress] = useState({ visible: false, percent: 0, message: '' });
  const [videoMinute, setVideoMinute] = useState(null);
  const [showingVideo, setShowingVideo] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState(null); // {minuteIndex, shotIndex, prompt}

  const showProgress = (message, percent = 0) => setProgress({ visible: true, percent, message });
  const hideProgress = (delay = 1200) => setTimeout(() => setProgress(p => ({ ...p, visible: false })), delay);

  const uuidv4 = () => {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  };

  const buildCharacterSpec = (c) => {
    const p = c.physical || {}, cl = c.clothing || {};
    return `Character: ${c.name}.
Physical: AGE ${p.age || 'N/A'}; SEX ${p.sex || 'N/A'}; HAIR ${p.hair || 'N/A'}; EYES ${p.eyes || 'N/A'}; NOSE ${p.nose || 'N/A'}; MOUTH ${p.mouth || 'N/A'}; BODY ${p.body || 'N/A'}; TYPE ${p.bodyType || 'N/A'}.
Clothing (WARDROBE LOCK – IMMUTABLE): SHIRT ${cl.shirtColor || 'N/A'} ${cl.shirtType || ''}; PANTS ${cl.pants || 'N/A'} ${cl.pantsColorTypeLength || ''}; SKIRT ${cl.skirt || 'N/A'} ${cl.skirtColor || ''} ${cl.skirtTypeLength || ''}; SHORTS ${cl.shorts || 'N/A'} ${cl.shortsType || ''} ${cl.shortsLength || ''}.`;
  };

  const saveProjectState = useCallback(async (currentState) => {
    const id = currentState.movieTitle.replace(/\s+/g, '_').toLowerCase();
    if (!id) return;

    await room.collection('project').upsert({
      id: id,
      ...currentState
    });
  }, []);

  useEffect(() => {
    // This effect will run whenever characterProfiles changes, and it will save the state.
    const currentState = {
      movieTitle,
      plot,
      genreIdea,
      eraSetting,
      photoStyle,
      minutesToExtract,
      characterProfiles,
      extrasProfiles,
      finalScript
    };
    if (currentState.movieTitle) {
      saveProjectState(currentState);
    }
  }, [characterProfiles, extrasProfiles, finalScript, movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract, saveProjectState]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!movieTitle) {
        setPlot('');
        setGenreIdea('');
        setEraSetting('');
        setPhotoStyle('cinematic');
        setMinutesToExtract(5);
        setCharacterProfiles([]);
        setFinalScript('');
        setMinutes([]);
        setStep(1);
        return;
      }
      const id = movieTitle.replace(/\s+/g, '_').toLowerCase();
      const projects = await room.collection('project').filter({ id }).getList();
      if (projects.length > 0) {
        const p = projects[0];
        setPlot(p.plot || '');
        setGenreIdea(p.genreIdea || '');
        setEraSetting(p.eraSetting || '');
        setPhotoStyle(p.photoStyle || 'cinematic');
        setMinutesToExtract(p.minutesToExtract || 5);
        const loadedProfiles = p.characterProfiles || [];
        setCharacterProfiles(loadedProfiles);
        setExtrasProfiles(p.extrasProfiles || []);
        setFinalScript(p.finalScript || '');
        if (p.finalScript) setStep(4);
        else if (loadedProfiles.length > 0) setStep(3);
        else if (p.plot) setStep(2);
        else setStep(1);
        showProgress(`Project "${p.movieTitle}" loaded.`, 100); hideProgress();
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [movieTitle]);

  useEffect(() => {
    if (avatarQueue.length > 0) {
      const { index, profiles } = avatarQueue[0];
      generateCharacterAvatar(index, profiles).finally(() => {
        setAvatarQueue(q => q.slice(1));
      });
    }
  }, [avatarQueue]);

  // generate 1:1 portrait avatar for a character
  const generateCharacterAvatar = async (index, profiles) => {
    const currentProfiles = profiles || characterProfiles;
    const char = currentProfiles[index];
    if (!char) return;

    setGeneratingAvatar(index);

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
      characterSheet: [buildCharacterSpec(char)]
    };

    if (char.faceRefUrl) {
      promptPayload.shot.action += ` Must perfectly match the provided reference image for face, hair, and build.`;
    }

    const prompt = await nanoBananaVisualPrompt(promptPayload);

    const imageGenPayload = { prompt, aspect_ratio: "1:1" };
    if (char.faceRefUrl) {
      try {
        const dataUrl = await urlToDataUrl(char.faceRefUrl);
        if (dataUrl) imageGenPayload.image_inputs = [{ url: dataUrl }];
      } catch (e) {
        console.warn("Avatar ref image blocked/failed:", e);
      }
    }

    try {
      const res = await window.wsImageGen(imageGenPayload);
      setCharacterProfiles(prevProfiles => {
        const newProfiles = JSON.parse(JSON.stringify(prevProfiles));
        if (newProfiles[index]) {
          newProfiles[index].avatarUrl = res.url;
        }
        return newProfiles;
      });
    } catch (e) {
      console.error("Error generating character avatar:", e);
      showProgress(`Failed to generate avatar for ${char?.name || 'character'}`, 100); hideProgress();
    } finally {
      setGeneratingAvatar(null);
    }
  };

  const urlToDataUrl = async (url) => {
    try {
      const u = new URL(url);
      const blocked = ['page-images.websim.com'].some(h => u.hostname.endsWith(h));
      if (blocked) return null;
      const response = await fetch(url, { mode: 'cors' });
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise((res, rej) => {
        const r = new FileReader();
        r.onloadend = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  };

  const generateAvatarsForAll = async (profiles) => {
    const updatedProfilesWithPlaceholders = profiles.map(p => ({ ...p, avatarUrl: null }));
    setCharacterProfiles(updatedProfilesWithPlaceholders);
    for (let i = 0; i < profiles.length; i++) {
      await generateCharacterAvatar(i, profiles);
    }
  };

  const generateExtrasAvatarsForAll = async (profiles) => {
    const extrasWithPlaceholders = profiles.map(p => ({ ...p, avatarUrl: p.avatarUrl || null, isExtra: true }));
    setExtrasProfiles(extrasWithPlaceholders);
    for (let i = 0; i < extrasWithPlaceholders.length; i++) {
      const idx = i; // separate queue: generate avatars without faceRef
      setAvatarQueue(q => [...q, { index: -1, profiles: [] }]); // placeholder to trigger queue
      const prompt = await nanoBananaVisualPrompt({
        movieTitle,
        genreIdea,
        eraSetting,
        photoStyle,
        shot: { camera: "CLOSE-UP", environment: "neutral gray studio", action: "head-and-shoulders portrait" },
        characterSheet: [buildCharacterSpec(extrasWithPlaceholders[i])]
      });
      const res = await window.wsImageGen({ prompt, aspect_ratio: "1:1" });
      setExtrasProfiles(prev => {
        const np = [...prev];
        np[idx] = { ...np[idx], avatarUrl: res.url };
        return np;
      });
    }
  };

  const extractCharactersFromScript = () => {
    if (!finalScript) return [];
    const characterPattern = /^([A-Z][A-Z\s.-]+)(?=\s*$|\s*\(.*\)\s*$)/gm;
    const matches = finalScript.match(characterPattern);
    if (!matches) return [];

    const uniqueCharacters = [...new Set(matches.map(name => name.trim()))];

    return uniqueCharacters.filter(char =>
      char.length > 1 &&
      !['FADE IN', 'FADE OUT', 'CUT TO', 'INTERIOR', 'EXTERIOR', 'INT.', 'EXT.', 'INT', 'EXT', 'CONTINUED', 'V.O.', 'O.S.'].some(keyword => char.startsWith(keyword)) &&
      !/^\s*$/.test(char)
    );
  };

  const generateCharacterProfiles = async (characterIndexToRegenerate = null) => {
    if (!movieTitle || !plot || !genreIdea || !eraSetting || !photoStyle) {
      showProgress('Please complete the movie idea first', 100); hideProgress();
      return;
    }

    let systemPromptContent, userPromptContent;

    if (characterIndexToRegenerate !== null) {
      setRegeneratingCharacter(characterIndexToRegenerate);
      const characterToRegenerate = characterProfiles[characterIndexToRegenerate];
      if (!characterToRegenerate) {
        alert("Character not found for regeneration.");
        setRegeneratingCharacter(null);
        return;
      }

      showProgress(characterIndexToRegenerate !== null ? 'Refining character...' : 'Generating character profiles...', 10);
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
      setCharacterLoading(true);
      const characterNamesFromScript = extractCharactersFromScript();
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

    try {
      const completion = await window.wsChat({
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

      if (characterIndexToRegenerate !== null) {
        // When regenerating, create a new profile but preserve the existing avatar and face ref
        const newProfileData = characterData.characters[0];
        const oldProfile = characterProfiles[characterIndexToRegenerate] || {};

        // CRITICAL: Verify the name has not changed.
        if (newProfileData.name && oldProfile.name && newProfileData.name.toLowerCase() !== oldProfile.name.toLowerCase()) {
          console.warn("AI changed character name during regeneration. Forcing original name.");
          newProfileData.name = oldProfile.name;
        }

        const newProfiles = [...characterProfiles];
        newProfiles[characterIndexToRegenerate] = {
          ...newProfileData, // new data from LLM
          avatarUrl: oldProfile.avatarUrl, // keep old avatar for now
          faceRefUrl: oldProfile.faceRefUrl, // keep old face ref
        };

        setCharacterProfiles(newProfiles);
        // Now regenerate the avatar based on the *new* profile data
        setAvatarQueue(q => [...q, { index: characterIndexToRegenerate, profiles: newProfiles }]);
      } else {
        // MERGE LOGIC: Instead of replacing, merge new profiles with existing ones.
        const newProfilesFromAI = characterData.characters;
        let updatedProfiles = [...characterProfiles]; // Start with a copy of existing profiles
        let profilesWereAdded = false;

        newProfilesFromAI.forEach(newChar => {
          const existingIndex = updatedProfiles.findIndex(p => p.name.toLowerCase() === newChar.name.toLowerCase());
          if (existingIndex > -1) {
            // Character exists, update it but keep avatar/ref and id
            const oldProfile = updatedProfiles[existingIndex];
            updatedProfiles[existingIndex] = {
              ...newChar,
              characterId: oldProfile.characterId,
              avatarUrl: oldProfile.avatarUrl,
              faceRefUrl: oldProfile.faceRefUrl
            };
          } else {
            // New character, add it with a new ID
            updatedProfiles.push({ ...newChar, characterId: uuidv4(), avatarUrl: null, faceRefUrl: null });
            profilesWereAdded = true;
          }
        });

        setCharacterProfiles(updatedProfiles);

        // If we added new characters, generate avatars for them all.
        // This avoids re-generating for existing characters unnecessarily.
        if (profilesWereAdded || characterProfiles.length === 0) {
          await generateAvatarsForAll(updatedProfiles);
        }

        // Handle extras
        if (characterData.extras && Array.isArray(characterData.extras)) {
          const newExtrasFromAI = characterData.extras.map(e => ({ ...e, isExtra: true }));
          const mergedExtras = [...extrasProfiles];
          newExtrasFromAI.forEach(ne => {
            const idx = mergedExtras.findIndex(e => e.name?.toLowerCase() === ne.name?.toLowerCase());
            if (idx > -1) mergedExtras[idx] = {
              ...ne,
              avatarUrl: mergedExtras[idx].avatarUrl || null,
              characterId: mergedExtras[idx].characterId || uuidv4()
            };
            else mergedExtras.push({ ...ne, avatarUrl: null, characterId: uuidv4(), isExtra: true });
          });
          setExtrasProfiles(mergedExtras);
          await generateExtrasAvatarsForAll(mergedExtras);
        }
      }

      if (characterIndexToRegenerate === null) {
        setStep(2);
        showProgress('Character profiles ready', 100); hideProgress();
      } else {
        showProgress(`Character updated: ${characterData.characters[0].name}`, 100); hideProgress();
      }

    } catch (error) {
      console.error('Error generating character profiles:', error);
      showProgress('Failed to generate character profiles', 100); hideProgress();
    } finally {
      if (characterIndexToRegenerate !== null) {
        setRegeneratingCharacter(null);
      } else {
        setCharacterLoading(false);
      }
    }
  };

  const generateScript = async () => {
    if (characterProfiles.length === 0) {
      showProgress('Add characters before writing the script', 100); hideProgress();
      return;
    }
    setScriptLoading(true); showProgress('Writing screenplay...', 15);
    try {
      const characterList = characterProfiles.map(char =>
        `${char.name} - ${char.role}`
      ).join(', ');

      const completion = await window.wsChat({
        messages: [
          {
            role: "system",
            content: `You are a professional screenplay writer. Create a ${minutesToExtract}-minute movie script in proper screenplay format.
Include character names in ALL CAPS when they speak, scene headings, action lines, and dialogue.
Use these specific characters (schema enforced for consistency): ${JSON.stringify(characterProfiles)}`
          },
          {
            role: "user",
            content: `Write a ${minutesToExtract}-minute ${genreIdea} movie script titled "${movieTitle}" set in ${eraSetting}. 
                                Plot: ${plot}
                                Use these characters: ${characterList}`
          }
        ]
      });

      setFinalScript(completion.content);
      setStep(3);
      showProgress('Screenplay generated', 100); hideProgress();
    } catch (error) {
      console.error('Error generating script:', error);
      showProgress('Failed to generate script', 100); hideProgress();
    } finally { setScriptLoading(false); }
  };

  // Store image locally when generated
  const storeImageLocally = async (imageUrl, imageKey) => {
    try {
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error(`Failed to fetch image: ${response.status}`);
      const blob = await response.blob();
      setImageBlobs(prev => new Map(prev.set(imageKey, blob)));
      return true;
    } catch (error) {
      console.error(`Error storing image ${imageKey}:`, error);
      return false;
    }
  };

  const getSceneKey = (env) => (env || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  const generateImageForShot = async (shot, minute, shotNumber, isRegenerate = false, previousShotImageUrl = null, customPrompt = null) => {
    try {
      // Create a detailed character sheet for the prompt
      const characterSheet = [];
      const character_ref_urls = [];
      const allPeople = [...characterProfiles, ...extrasProfiles];
      const lockedCharacters = [];
      const lockedObjects = [];

      if (shot.cast?.characters && allPeople.length > 0) {
        for (const charName of shot.cast?.characters || []) {
          const charDetail = allPeople.find(c => {
            const cNameLower = c.name.toLowerCase();
            const charNameLower = charName.toLowerCase().trim();
            return cNameLower === charNameLower || cNameLower.split(' ')[0] === charNameLower;
          });

          if (charDetail) {
            characterSheet.push(buildCharacterSpec(charDetail));
            lockedCharacters.push(charDetail.name);
            const refUrl = (!charDetail.isExtra && (charDetail.faceRefUrl || charDetail.avatarUrl)) ? (charDetail.faceRefUrl || charDetail.avatarUrl) : null;
            if (refUrl) {
              character_ref_urls.push(refUrl);
            }
          }
        }
      }

      // REQUIRE face reference for every character in this shot
      const genericCrowdTerms = /(extra|extras|crowd|bystander|patron|commuter|passer|students|audience|spectator)/i;
      const missingRefs = (shot.cast?.characters || []).filter(n => {
        if (genericCrowdTerms.test(n)) return false;
        const c = allPeople.find(x => x.name.toLowerCase() === n.toLowerCase().trim() || x.name.split(' ')[0].toLowerCase() === n.toLowerCase().trim());
        if (!c) return false; // unrecognized names won't block generation
        return !c.isExtra && !(c.faceRefUrl || c.avatarUrl);
      });
      if (missingRefs.length) {
        showProgress(`Shot ${shotNumber}: missing face refs: ${missingRefs.join(', ')}`, 100);
        shot.imageUrl = null;
        return false;
      }

      // If scene implies background people or listed "extras", pad the sheet with consistent extras
      if ((shot.cast?.characters?.some(n => genericCrowdTerms.test(n)) || /crowd|busy|market|bar|street|audience|school|station/i.test(shot.environment + ' ' + shot.action)) && extrasProfiles.length) {
        const toAdd = Math.min(4, extrasProfiles.length);
        for (let i = 0; i < toAdd; i++) {
          characterSheet.push(buildCharacterSpec(extrasProfiles[i]));
          if (extrasProfiles[i].avatarUrl) character_ref_urls.push(extrasProfiles[i].avatarUrl);
        }
      }

      if (shot.objects) {
        lockedObjects.push(...shot.objects);
      }

      const sKey = getSceneKey(shot.environment);
      const continuityImageUrl = sceneRefs[sKey] || previousShotImageUrl;

      let image_inputs = [];
      if (character_ref_urls.length > 0) {
        try {
          const dataUrls = await Promise.all(character_ref_urls.map(url => urlToDataUrl(url)));
          image_inputs = dataUrls.filter(Boolean).map(dataUrl => ({ url: dataUrl }));
        } catch (e) {
          console.warn(`Ref images blocked/failed for shot ${shotNumber}:`, e);
        }
      }

      // Create enhanced director-style visual prompt with clear sections
      const visualPrompt = customPrompt || await nanoBananaVisualPrompt({
        movieTitle, genreIdea, eraSetting, photoStyle,
        shot: {
          camera: shot.camera,
          environment: shot.environment,
          action: shot.action.replace(/['"""''].*?['"""'']|says|tells|speaks|shouts|whispers|dialogue/gi, '')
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
      const imageResult = await window.wsImageGen(imageGenPayload);

      shot.imageUrl = imageResult.url;

      // Store image locally
      const imageKey = `${movieTitle}_${minute}_${shotNumber}`;
      await storeImageLocally(imageResult.url, imageKey);

      if (sKey && !sceneRefs[sKey]) setSceneRefs(prev => ({ ...prev, [sKey]: imageResult.url }));

      return true;
    } catch (error) {
      console.error(`Error generating image for shot ${shotNumber}:`, error);
      showProgress(`Shot ${shotNumber} failed`, 100);
      shot.imageUrl = null;
      return false;
    }
  };

  const openPromptEditor = (minuteIndex, shotIndex) => {
    const shot = minutes[minuteIndex].shots[shotIndex];
    setEditingPrompt({
      minuteIndex,
      shotIndex,
      prompt: shot.prompt || '',
      lockedCharacters: shot.lockedCharacters || [],
      lockedLocation: shot.lockedLocation || shot.environment || '',
      lockedObjects: shot.lockedObjects || []
    });
  };

  const regenerateShot = async (minuteIndex, shotIndex, customPrompt = null) => {
    const shotKey = `${minuteIndex}_${shotIndex}`;
    setRegeneratingShot(shotKey); 
    setEditingPrompt(null);
    showProgress(`Regenerating shot ${shotIndex + 1}...`, 10);

    try {
      const shot = minutes[minuteIndex].shots[shotIndex];

      let previousShotImageUrl = null;
      if (shotIndex > 0) {
        previousShotImageUrl = minutes[minuteIndex].shots[shotIndex - 1].imageUrl;
      } else if (minuteIndex > 0) {
        const prevMinute = minutes[minuteIndex - 1];
        if (prevMinute && prevMinute.shots.length > 0) {
          previousShotImageUrl = prevMinute.shots[prevMinute.shots.length - 1].imageUrl;
        }
      }

      const success = await generateImageForShot(shot, minuteIndex + 1, shotIndex + 1, true, previousShotImageUrl, customPrompt);

      if (success) {
        // Force re-render by updating the minutes array
        const newMinutes = [...minutes];
        setMinutes(newMinutes);
        showProgress(`Shot ${shotIndex + 1} updated`, 100); hideProgress();
      }
    } catch (error) {
      console.error('Error regenerating shot:', error);
      showProgress('Failed to regenerate shot', 100); hideProgress();
    } finally {
      setRegeneratingShot(null);
    }
  };

  const generateMinute = async (minuteNumber) => {
    if (!finalScript) {
      showProgress('Generate the screenplay first', 100); hideProgress();
      return;
    }
    setMinuteLoading(true); setCurrentMinute(minuteNumber);
    try {
      showProgress(`Breaking down minute ${minuteNumber}...`, 10);
      // Generate minute breakdown with exactly 12 shots
      const completion = await window.wsChat({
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
        // Pad or trim to exactly 12 shots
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

      // Find the URL of the last shot of the previous minute for continuity
      let previousShotImageUrl = null;
      if (minuteNumber > 1) {
        const prevMinute = minutes[minuteNumber - 2];
        if (prevMinute && prevMinute.shots && prevMinute.shots.length > 0) {
          previousShotImageUrl = prevMinute.shots[prevMinute.shots.length - 1].imageUrl;
        }
      }

      // Generate images for each shot, passing the previous shot's URL
      let completed = 0;
      for (const shot of minuteBreakdown.shots) {
        await generateImageForShot(shot, minuteNumber, shot.shotNumber, false, previousShotImageUrl);
        previousShotImageUrl = shot.imageUrl;
        completed++;
        showProgress(`Minute ${minuteNumber}: rendering shot ${completed}/12`, Math.round((completed / 12) * 100));
      }

      // Update minutes array
      const newMinutes = [...minutes];
      newMinutes[minuteNumber - 1] = minuteBreakdown;
      setMinutes(newMinutes);

      showProgress(`Minute ${minuteNumber} complete`, 100); hideProgress();

      if (minuteNumber === minutesToExtract) {
        setStep(4);
      }

    } catch (error) {
      console.error(`Error processing minute ${minuteNumber}:`, error);
      showProgress(`Failed to generate minute ${minuteNumber}`, 100); hideProgress();
    } finally {
      setMinuteLoading(false);
      setCurrentMinute(0);
    }
  };

  const generateVideoFromMinute = async (minuteIndex) => {
    const minute = minutes[minuteIndex];
    if (!minute || !minute.shots || minute.shots.length === 0) {
      showProgress('No shots available for this minute', 100);
      hideProgress();
      return;
    }

    showProgress('Preparing video...', 50);
    await loadRemotion();
    setVideoMinute(minuteIndex);
    setShowingVideo(true);
    showProgress('Video ready', 100);
    hideProgress();
  };

  const exportPitchDeck = async () => {
    setLoading(true); showProgress('Packaging pitch deck...', 10);
    try {
      // Create JSZip instance
      const JSZip = window.JSZip;
      const zip = new JSZip();
      const imgFolder = zip.folder("images");

      let imageCounter = 1;

      // NEW: compute display title and AI summary
      const displayTitle = movieTitle && movieTitle === movieTitle.toLowerCase() ? movieTitle.toUpperCase() : movieTitle;
      const completionSummary = await window.wsChat({
        messages: [
          { role: "system", content: "Write a concise, compelling back-of-box movie summary (2–3 sentences). Focus on hook, stakes, and tone. No spoilers." },
          { role: "user", content: `Title: ${movieTitle}\nGenre: ${genreIdea}\nEra/Setting: ${eraSetting}\nPlot: ${plot}` }
        ]
      });
      const aiSummary = (completionSummary.content || '').trim();

      // Add character profiles to HTML with enhanced styling
      let deckHTML = `
                    <!DOCTYPE html>
                    <html>
                    <head>
                        <title>${displayTitle} - Pitch Deck</title>
                        <style>
                            :root {
                                --primary-color: #ff006e;
                                --secondary-color: #00f5ff;
                                --background-color: #0a0a0a;
                                --text-color: #e0e0e0;
                                --panel-color: #1a0033;
                                --accent-color: #8338ec;
                                --success-color: #39ff14;
                                --highlight-color: #ffffff;
                                --neon-pink: #ff10f0;
                                --neon-cyan: #00ffff;
                            }

                            * {
                                box-sizing: border-box;
                                margin: 0;
                                padding: 0;
                            }

                            body { 
                                font-family: 'Courier New', monospace; 
                                background: 
                                    linear-gradient(rgba(0, 255, 255, 0.03) 50%, transparent 50%),
                                    linear-gradient(90deg, rgba(255, 0, 110, 0.03) 50%, transparent 50%),
                                    radial-gradient(circle, rgba(26, 0, 51, 0.8) 0%, #0a0a0a 100%);
                                background-size: 4px 4px, 4px 4px, 100% 100%;
                                color: var(--text-color);
                                max-width: 1200px; 
                                margin: 0 auto; 
                                padding: 20px;
                                animation: flicker 0.15s infinite linear alternate;
                            }

                            @keyframes flicker {
                                0% { opacity: 1; }
                                100% { opacity: 0.98; }
                            }

                            body::before {
                                content: '';
                                position: fixed;
                                top: 0;
                                left: 0;
                                width: 100%;
                                height: 100%;
                                background: 
                                    repeating-linear-gradient(
                                        0deg,
                                        transparent,
                                        transparent 2px,
                                        rgba(0, 255, 255, 0.1) 2px,
                                        rgba(0, 255, 255, 0.1) 4px
                                    );
                                pointer-events: none;
                                z-index: 1000;
                            }

                            .title-page { 
                                text-align: center; 
                                margin-bottom: 50px; 
                                background: linear-gradient(135deg, rgba(26, 0, 51, 0.9) 0%, rgba(10, 10, 10, 0.9) 100%);
                                padding: 40px; 
                                border: 2px solid var(--accent-color);
                                box-shadow: 0 0 20px rgba(131, 56, 236, 0.3);
                                position: relative;
                            }

                            .title-page::before {
                                content: '';
                                position: absolute;
                                top: -2px;
                                left: -2px;
                                right: -2px;
                                bottom: -2px;
                                background: linear-gradient(45deg, var(--neon-pink), var(--neon-cyan), var(--accent-color));
                                z-index: -1;
                            }

                            h1 { 
                                font-size: 3rem;
                                background: linear-gradient(45deg, var(--neon-pink), var(--neon-cyan));
                                -webkit-background-clip: text;
                                -webkit-text-fill-color: transparent;
                                background-clip: text;
                                margin-bottom: 10px;
                                text-shadow: 0 0 20px rgba(255, 16, 240, 0.5);
                            }

                            h2 { 
                                color: var(--neon-cyan); 
                                border-bottom: 3px solid var(--primary-color); 
                                padding-bottom: 15px;
                                text-transform: uppercase;
                                letter-spacing: 3px;
                                text-shadow: 0 0 15px rgba(0, 255, 255, 0.6);
                                margin-bottom: 20px;
                            }

                            .minute { 
                                margin-bottom: 40px; 
                                background: linear-gradient(135deg, rgba(26, 0, 51, 0.9) 0%, rgba(10, 10, 10, 0.9) 100%);
                                padding: 25px; 
                                border: 2px solid var(--accent-color);
                                box-shadow: 0 0 20px rgba(131, 56, 236, 0.3);
                                position: relative;
                            }

                            .minute::before {
                                content: '';
                                position: absolute;
                                top: -2px;
                                left: -2px;
                                right: -2px;
                                bottom: -2px;
                                background: linear-gradient(45deg, var(--neon-pink), var(--neon-cyan), var(--accent-color));
                                z-index: -1;
                            }

                            .shots-grid { 
                                display: grid; 
                                grid-template-columns: repeat(3, 1fr); 
                                gap: 20px; 
                                margin-top: 20px; 
                            }

                            .shot { 
                                background: rgba(26, 0, 51, 0.95);
                                border: 2px solid var(--primary-color);
                                padding: 15px; 
                                border-radius: 0;
                                box-shadow: 0 0 15px rgba(255, 0, 110, 0.3);
                            }

                            .shot img { 
                                width: 100%; 
                                height: auto; 
                                border: 1px solid var(--accent-color);
                                margin-bottom: 10px;
                            }

                            .shot-details { 
                                margin-top: 10px; 
                                font-size: 14px; 
                            }

                            .shot-details p {
                                margin-bottom: 5px;
                            }

                            .shot-details strong {
                                color: var(--neon-cyan);
                            }

                            .script { 
                                background: rgba(0, 0, 0, 0.9);
                                padding: 20px; 
                                font-family: 'Courier New', monospace; 
                                white-space: pre-wrap; 
                                border: 2px solid var(--neon-cyan);
                                box-shadow: inset 0 0 20px rgba(0, 255, 255, 0.2);
                                margin-bottom: 20px;
                            }

                            .character-card { 
                                background: rgba(26, 0, 51, 0.9);
                                border: 2px solid var(--neon-pink);
                                padding: 15px; 
                                margin-bottom: 20px; 
                                box-shadow: 0 0 15px rgba(255, 16, 240, 0.3);
                            }

                            .character-card h3 {
                                color: var(--neon-pink);
                                text-transform: uppercase;
                                letter-spacing: 1px;
                                text-shadow: 0 0 10px rgba(255, 16, 240, 0.5);
                                margin-bottom: 10px;
                            }

                            .character-profiles { 
                                display: grid; 
                                grid-template-columns: repeat(2, 1fr); 
                                gap: 20px; 
                                margin-bottom: 40px; 
                            }

                            h3 {
                                color: var(--success-color);
                                margin-bottom: 10px;
                            }
                        </style>
                    </head>
                    <body>
                        <div class="title-page">
                            <h1>${displayTitle}</h1>
                            <h2>A ${genreIdea} film set in ${eraSetting}</h2>
                            <p><strong>Plot:</strong> ${plot}</p>
                            <p><strong>Duration:</strong> ${minutesToExtract} minutes</p>
                            <p><strong>Photo Style:</strong> ${photoStyle}</p>
                        </div>
                        <h2>Summary</h2>
                        <div class="script"><p>${aiSummary}</p></div>
                    `;

      // Add character profiles
      if (characterProfiles.length > 0) {
        deckHTML += `<h2>Character Profiles</h2>
                        <div class="character-profiles">`;

        characterProfiles.forEach(char => {
          deckHTML += `
                            <div class="character-card">
                                <h3>${char.name}</h3>
                                ${char.avatarUrl ? `<img src="${char.avatarUrl}" alt="${char.name} avatar" style="width:120px;height:120px;border-radius:50%;border:2px solid var(--neon-cyan);object-fit:cover;margin:10px 0;">` : ``}
                                <p><strong>Physical:</strong> ${char.physical?.age || 'N/A'} yrs, SEX ${char.physical?.sex || 'N/A'}, HAIR ${char.physical?.hair || 'N/A'}, EYES ${char.physical?.eyes || 'N/A'}, NOSE ${char.physical?.nose || 'N/A'}, MOUTH ${char.physical?.mouth || 'N/A'}, BODY ${char.physical?.body || 'N/A'}, TYPE ${char.physical?.bodyType || 'N/A'}</p>
                                <p><strong>Clothing:</strong> ${char.clothing?.shirtColor || 'N/A'} ${char.clothing?.shirtType || ''}; PANTS ${char.clothing?.pants || 'N/A'} ${char.clothing?.pantsColorTypeLength || ''}; SKIRT ${char.clothing?.skirt || 'N/A'} ${char.clothing?.skirtColor || ''} ${char.clothing?.skirtTypeLength || ''}; SHORTS ${char.clothing?.shorts || 'N/A'} ${char.clothing?.shortsType || ''} ${char.clothing?.shortsLength || ''}</p>
                                <p><strong>Personality:</strong> ${char.personality}</p>
                                <p><strong>Role:</strong> ${char.role}</p>
                            </div>`;
        });

        deckHTML += `</div>`;
      }

      // Add shot details organized by minute
      for (let minute = 1; minute <= minutesToExtract; minute++) {
        const minuteData = minutes.find((m, index) => index + 1 === minute);

        if (minuteData) {
          deckHTML += `
                            <div class="minute">
                                <h2>Minute ${minute}</h2>`;

          if (minuteData.script) {
            deckHTML += `<h3>Scene Overview</h3>
                                <div class="script">${minuteData.script.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>`;
          }

          if (minuteData.shots && minuteData.shots.length > 0) {
            deckHTML += `
                                <h3>Storyboard (12 Shots)</h3>
                                <div class="shots-grid">`;

            for (const shot of minuteData.shots) {
              if (shot.imageUrl) {
                const imageKey = `${movieTitle}_${minute}_${shot.shotNumber}`;
                const localBlob = imageBlobs.get(imageKey);
                let imageName, blobToZip = localBlob;
                if (!blobToZip) {
                  const resp = await fetch(shot.imageUrl);
                  const ct = resp.headers.get('content-type') || '';
                  const ext = ct.includes('png') ? 'png' : 'jpg';
                  blobToZip = await resp.blob();
                  imageName = `image_${imageCounter++}.${ext}`;
                } else {
                  imageName = `image_${imageCounter++}.jpg`;
                }
                imgFolder.file(imageName, blobToZip);
                deckHTML += `
                                        <div class="shot">
                                            <img src="images/${imageName}" alt="Shot ${shot.shotNumber}">
                                            <div class="shot-details">
                                                <p><strong>Shot ${shot.shotNumber}/12</strong></p>
                                                <p><strong>Camera:</strong> ${shot.camera}</p>
                                                <p><strong>Environment:</strong> ${shot.environment}</p>
                                                <p><strong>Action:</strong> ${shot.action.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
                                                <p><strong>Characters:</strong> ${shot.cast?.characters?.join(', ') || 'None'}</p>
                                                <p><strong>Prompt:</strong> ${String(shot.prompt || '').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
                                            </div>
                                        </div>`;
              }
            }

            deckHTML += `</div>`;
          }

          deckHTML += `</div>`;
        }
      }

      deckHTML += `
                        <h2>Final Script</h2>
                        <div class="script">${String(finalScript || '').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
                    </body>
                    </html>`;

      // Add HTML to zip
      zip.file("pitch_deck.html", deckHTML);
      showProgress('Adding screenplay...', 50);

      // Add screenplay to zip
      const scriptContent = `TITLE: ${displayTitle}
PLOT: ${plot}
ERA: ${eraSetting}
GENRE: ${genreIdea}
DURATION: ${minutesToExtract} minutes
PHOTO STYLE: ${photoStyle}

CHARACTERS:
${characterProfiles.map(char => `${char.name} - ${char.role}`).join('\n')}

EXTRAS:
${extrasProfiles.map(ex => `${ex.name} - ${ex.role}`).join('\n')}

SCREENPLAY:
${finalScript}`;

      zip.file("screenplay.txt", scriptContent);

      const zipContent = await zip.generateAsync({ type: 'blob' });
      showProgress('Uploading...', 75);
      const zipFile = new File([zipContent], `${movieTitle.replace(/\s+/g, '_')}_pitch_deck.zip`, { type: 'application/zip' });
      const zipFileUrl = await window.websim.upload(zipFile);

      // Store project in database with zip file URL
      await saveProjectState({
        movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract,
        zipFileUrl: zipFileUrl,
        characterProfiles: characterProfiles,
        extrasProfiles: extrasProfiles,
        finalScript: finalScript
      });

      // Also trigger download for user
      const element = document.createElement("a");
      element.href = URL.createObjectURL(zipContent);
      element.download = `${movieTitle.replace(/\s+/g, '_')}_pitch_deck.zip`;
      document.body.appendChild(element);
      element.click();
      document.body.removeChild(element);

      showProgress('Download ready', 100); hideProgress();

    } catch (error) {
      console.error("Error creating zip file:", error);
      showProgress('Error creating zip file', 100); hideProgress();
    } finally { setLoading(false); }
  };

  const canProceedToCharacters = movieTitle && plot && genreIdea && eraSetting && photoStyle;
  const canProceedToScript = characterProfiles.length > 0;
  const canProceedToMinutes = finalScript && characterProfiles.length > 0;

  const handleUploadFaceRef = async (index) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const character = characterProfiles[index];
      if (!character) return;

      // Create a new File object with a unique name based on characterId
      const uniqueFileName = `character_ref_${character.characterId || uuidv4()}.${file.name.split('.').pop()}`;
      const renamedFile = new File([file], uniqueFileName, { type: file.type });

      setGeneratingAvatar(index);
      try {
        showProgress('Uploading face reference...', 10);
        const url = await window.websim.upload(renamedFile);

        // Use a functional update to ensure we're working with the latest state
        setCharacterProfiles(currentProfiles => {
          const newProfiles = JSON.parse(JSON.stringify(currentProfiles));
          if (newProfiles[index]) {
            newProfiles[index].faceRefUrl = url;
          }
          // Queue the avatar generation to run after state update
          setAvatarQueue(q => [...q, { index, profiles: newProfiles }]);
          return newProfiles;
        });

        showProgress('Face reference saved. Updating avatar...', 60);
      } catch (error) {
        console.error("Error uploading file:", error);
        showProgress('Failed to upload face reference', 100); hideProgress();
      }
    };
    input.click();
  };

  return window.React.createElement('div', { className: 'container' },
    window.React.createElement(window.Components.ProgressHUD, { progress }),
    window.React.createElement('header', null,
      window.React.createElement('h1', { className: 'title' }, 'Movie Script Generator'),
      window.React.createElement('p', { className: 'subtitle' }, 'Generate professional movie scripts with storyboard visuals')
    ),

    // Step 1: Movie Idea
    window.React.createElement('div', { className: `panel ${step >= 1 ? 'active' : ''}` },
      window.React.createElement('h2', { className: 'step-title' }, 'Step 1: Movie Idea'),
      window.React.createElement('div', { className: 'control-panel' },
        window.React.createElement('div', { className: 'input-group grid-col-span-2' },
          window.React.createElement('label', { className: 'label' }, 'Movie Title'),
          window.React.createElement('input', {
            type: 'text',
            value: movieTitle,
            onChange: (e) => setMovieTitle(e.target.value),
            placeholder: 'Enter movie title'
          })
        ),

        window.React.createElement('div', { className: 'input-group' },
          window.React.createElement('label', { className: 'label' }, 'Genre'),
          window.React.createElement('select', {
            value: genreIdea,
            onChange: (e) => setGenreIdea(e.target.value)
          },
            window.React.createElement('option', { value: '' }, 'Select Genre'),
            window.React.createElement('option', { value: 'Action' }, 'Action'),
            window.React.createElement('option', { value: 'Comedy' }, 'Comedy'),
            window.React.createElement('option', { value: 'Drama' }, 'Drama'),
            window.React.createElement('option', { value: 'Horror' }, 'Horror'),
            window.React.createElement('option', { value: 'Romance' }, 'Romance'),
            window.React.createElement('option', { value: 'Sci-Fi' }, 'Sci-Fi'),
            window.React.createElement('option', { value: 'Thriller' }, 'Thriller'),
            window.React.createElement('option', { value: 'Fantasy' }, 'Fantasy')
          )
        ),

        window.React.createElement('div', { className: 'input-group grid-col-span-3' },
          window.React.createElement('label', { className: 'label' }, 'Plot/Story'),
          window.React.createElement('textarea', {
            value: plot,
            onChange: (e) => setPlot(e.target.value),
            placeholder: 'Enter the main plot or story concept...',
            style: { height: '80px', resize: 'vertical' }
          })
        ),

        window.React.createElement('div', { className: 'input-group' },
          window.React.createElement('label', { className: 'label' }, 'Era/Setting'),
          window.React.createElement('input', {
            type: 'text',
            value: eraSetting,
            onChange: (e) => setEraSetting(e.target.value),
            placeholder: 'e.g., Present Day, 1920s, Medieval'
          })
        ),

        window.React.createElement('div', { className: 'input-group' },
          window.React.createElement('label', { className: 'label' }, 'Photo Style'),
          window.React.createElement('select', {
            value: photoStyle,
            onChange: (e) => setPhotoStyle(e.target.value)
          },
            window.React.createElement('option', { value: 'cinematic' }, 'Cinematic'),
            window.React.createElement('option', { value: 'vhs-aesthetic' }, 'VHS Aesthetic'),
            window.React.createElement('option', { value: 'retro' }, 'Retro'),
            window.React.createElement('option', { value: 'animation' }, 'Animation'),
            window.React.createElement('option', { value: 'manga' }, 'Manga/Anime'),
            window.React.createElement('option', { value: 'retro-futuristic' }, 'Retro Futuristic'),
            window.React.createElement('option', { value: 'steampunk' }, 'Steampunk'),
            window.React.createElement('option', { value: 'bioluminescent' }, 'Bioluminescent'),
            window.React.createElement('option', { value: 'noir' }, 'Film Noir'),
            window.React.createElement('option', { value: 'cyberpunk' }, 'Cyberpunk')
          )
        ),

        window.React.createElement('div', { className: 'input-group' },
          window.React.createElement('label', { className: 'label' }, 'Duration (minutes)'),
          window.React.createElement('input', {
            type: 'number',
            value: minutesToExtract,
            onChange: (e) => setMinutesToExtract(parseInt(e.target.value, 10)),
            min: '1',
            max: '30'
          })
        )
      ),
      canProceedToCharacters && step === 1 && window.React.createElement('button', {
        onClick: () => setStep(2),
        className: 'step-button'
      }, 'Proceed to Characters')
    ),

    // Step 2: Characters
    window.React.createElement('div', { className: `panel ${step >= 2 ? 'active' : 'disabled'}` },
      window.React.createElement('h2', { className: 'step-title' }, 'Step 2: Character Profiles'),
      window.React.createElement('button', {
        onClick: () => generateCharacterProfiles(),
        disabled: !canProceedToCharacters || characterLoading,
        className: 'step-button'
      }, characterLoading ? 'Creating Characters...' : 'Generate Character Profiles'),

      characterProfiles.length > 0 && window.React.createElement('div', { className: 'character-grid' },
        characterProfiles.map((char, index) =>
          window.React.createElement('div', { key: index, className: 'character-card' },
            (char.avatarUrl
              ? window.React.createElement('img', { className: 'character-face', src: char.avatarUrl, alt: `${char.name} face` })
              : window.React.createElement('div', { className: 'character-face-placeholder' },
                generatingAvatar === index ? window.React.createElement('div', { className: 'spinner' }) : null
              )
            ),
            window.React.createElement('div', { className: 'character-name' }, char.name),
            window.React.createElement('div', { className: 'character-detail' },
              window.React.createElement('strong', null, 'Physical: '),
              `${char.physical?.age || 'N/A'} yrs, SEX ${char.physical?.sex || 'N/A'}, HAIR ${char.physical?.hair || 'N/A'}, EYES ${char.physical?.eyes || 'N/A'}, NOSE ${char.physical?.nose || 'N/A'}, MOUTH ${char.physical?.mouth || 'N/A'}, BODY ${char.physical?.body || 'N/A'}, TYPE ${char.physical?.bodyType || 'N/A'}`
            ),
            window.React.createElement('div', { className: 'character-detail' },
              window.React.createElement('strong', null, 'Outfit: '),
              `SHIRT ${char.clothing?.shirtColor || 'N/A'} ${char.clothing?.shirtType || ''}; PANTS ${char.clothing?.pants || 'N/A'} ${char.clothing?.pantsColorTypeLength || ''}; SKIRT ${char.clothing?.skirt || 'N/A'} ${char.clothing?.skirtColor || ''} ${char.clothing?.skirtTypeLength || ''}; SHORTS ${char.clothing?.shorts || 'N/A'} ${char.clothing?.shortsType || ''} ${char.clothing?.shortsLength || ''}`
            ),
            window.React.createElement('div', { className: 'character-actions' },
              window.React.createElement('button', {
                onClick: () => generateCharacterProfiles(index),
                disabled: regeneratingCharacter === index,
                className: 'small-button'
              }, regeneratingCharacter === index ? '...' : 'Regenerate'),
              window.React.createElement('button', {
                onClick: () => handleUploadFaceRef(index),
                disabled: generatingAvatar === index,
                className: 'small-button'
              }, generatingAvatar === index ? 'Uploading...' : (char.faceRefUrl ? 'Update Face' : 'Upload Face Ref'))
            )
          )
        ),
      ),
      extrasProfiles.length > 0 && window.React.createElement('div', { className: 'character-panel' },
        window.React.createElement('h3', null, 'Main Extras (auto for crowd continuity)'),
        window.React.createElement('div', { className: 'character-grid' },
          extrasProfiles.map((ex, i) =>
            window.React.createElement('div', { key: `ex-${i}`, className: 'character-card' },
              ex.avatarUrl
                ? window.React.createElement('img', { className: 'character-face', src: ex.avatarUrl, alt: `${ex.name} face` })
                : window.React.createElement('div', { className: 'character-face-placeholder' }),
              window.React.createElement('div', { className: 'character-name' }, ex.name),
              window.React.createElement('div', { className: 'character-detail' },
                window.React.createElement('strong', null, 'Physical: '),
                `${ex.physical?.age || 'N/A'} yrs, SEX ${ex.physical?.sex || 'N/A'}, HAIR ${ex.physical?.hair || 'N/A'}, EYES ${ex.physical?.eyes || 'N/A'}`
              ),
              window.React.createElement('div', { className: 'character-detail' },
                window.React.createElement('strong', null, 'Outfit: '),
                `SHIRT ${ex.clothing?.shirtColor || 'N/A'} ${ex.clothing?.shirtType || ''}; PANTS ${ex.clothing?.pants || 'N/A'} ${ex.clothing?.pantsColorTypeLength || ''}; SKIRT ${ex.clothing?.skirt || 'N/A'} ${ex.clothing?.skirtColor || ''} ${ex.clothing?.skirtTypeLength || ''}; SHORTS ${ex.clothing?.shorts || 'N/A'} ${ex.clothing?.shortsType || ''} ${ex.clothing?.shortsLength || ''}`
              )
            )
          )
        )
      ),

      characterProfiles.length > 0 && window.React.createElement('button', {
        onClick: () => setStep(3),
        className: 'step-button',
        style: { marginTop: '20px', width: '100%' }
      }, 'Proceed to Screenplay')
    ),

    // Step 3: Screenplay
    window.React.createElement('div', { className: `panel ${step >= 3 ? 'active' : 'disabled'}` },
      window.React.createElement('h2', { className: 'step-title' }, 'Step 3: Generate Screenplay'),
      window.React.createElement('button', {
        onClick: generateScript,
        disabled: !canProceedToScript || scriptLoading,
        className: 'step-button'
      }, scriptLoading ? 'Writing Script...' : 'Generate Screenplay'),

      finalScript && window.React.createElement('div', { className: 'script-preview' },
        window.React.createElement('h4', null, 'Screenplay Preview'),
        window.React.createElement('div', { className: 'final-script' },
          finalScript.substring(0, 500) + (finalScript.length > 500 ? '...' : '')
        ),
        window.React.createElement('button', {
          onClick: () => setStep(4),
          className: 'step-button'
        }, 'Proceed to Storyboard')
      )
    ),

    // Step 4: Minutes Generation
    window.React.createElement('div', { className: `panel ${step >= 4 ? 'active' : 'disabled'}` },
      window.React.createElement('h2', { className: 'step-title' }, 'Step 4: Generate Storyboard (12 shots per minute)'),
      window.React.createElement('div', { className: 'minutes-buttons' },
        Array.from({ length: minutesToExtract }, (_, i) => i + 1).map(minute =>
          window.React.createElement('button', {
            key: minute,
            onClick: () => generateMinute(minute),
            disabled: !canProceedToMinutes || (minuteLoading && currentMinute !== minute),
            className: `minute-button ${minutes[minute - 1] ? 'completed' : ''}`
          },
            minuteLoading && currentMinute === minute
              ? `Generating Minute ${minute}...`
              : minutes[minute - 1]
                ? `Minute ${minute}`
                : `Generate Minute ${minute}`
          )
        )
      ),

      minutes.length === minutesToExtract && window.React.createElement('button', {
        onClick: exportPitchDeck,
        disabled: loading,
        className: 'export-button'
      }, loading ? 'Exporting...' : 'Download Pitch Deck & Script')
    ),

    minutes.length > 0 && window.React.createElement('div', { className: 'minutes-container' },
      window.React.createElement('h2', null, 'Storyboard Results'),
      minutes.map((minute, mIndex) =>
        minute && window.React.createElement('div', { key: mIndex, className: 'minute' },
          window.React.createElement('div', { className: 'minute-header', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
            window.React.createElement('h3', null, `Minute ${mIndex + 1} - 12 Shots`),
            window.React.createElement('button', {
              onClick: () => generateVideoFromMinute(mIndex),
              className: 'small-button',
              style: { marginLeft: '10px' }
            }, 'Generate Video')
          ),

          minute.script && window.React.createElement('div', { className: 'panel' },
            window.React.createElement('h4', null, 'Scene'),
            window.React.createElement('div', { className: 'final-script' }, minute.script)
          ),

          minute.shots && minute.shots.length > 0 && window.React.createElement('div', { className: 'shots-container' },
            minute.shots.map((shot, sIndex) =>
              window.React.createElement('div', { key: sIndex, className: 'shot' },
                window.React.createElement('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' } },
                  window.React.createElement('h3', null, `Shot ${shot.shotNumber}/12`),
                  window.React.createElement('div', { style: { display: 'flex', gap: '5px' } },
                    window.React.createElement('button', {
                      onClick: () => openPromptEditor(mIndex, sIndex),
                      disabled: regeneratingShot === `${mIndex}_${sIndex}`,
                      className: 'small-button',
                      style: {
                        padding: '5px 10px',
                        fontSize: '0.8rem',
                        backgroundColor: 'var(--accent-color)'
                      }
                    }, 'Edit Prompt'),
                    window.React.createElement('button', {
                      onClick: () => regenerateShot(mIndex, sIndex),
                      disabled: regeneratingShot === `${mIndex}_${sIndex}`,
                      className: 'small-button',
                      style: {
                        padding: '5px 10px',
                        fontSize: '0.8rem',
                        backgroundColor: regeneratingShot === `${mIndex}_${sIndex}` ? '#6c757d' : 'var(--secondary-color)'
                      }
                    }, regeneratingShot === `${mIndex}_${sIndex}` ? 'Regenerating...' : 'Regenerate')
                  )
                ),
                shot.imageUrl
                  ? window.React.createElement('div', { className: 'shot-image' }, window.React.createElement('img', { src: shot.imageUrl, alt: `Shot ${shot.shotNumber}` }))
                  : window.React.createElement('div', { className: 'shot-image-placeholder' }, window.React.createElement('div', { className: 'spinner-container' }, window.React.createElement('div', { className: 'loading-spinner' }))),
                window.React.createElement('div', { className: 'shot-content' },
                  shot.lockedCharacters && shot.lockedCharacters.length > 0 && window.React.createElement('div', { className: 'shot-detail', style: { backgroundColor: 'rgba(255, 16, 240, 0.1)', padding: '5px', marginBottom: '5px', border: '1px solid var(--neon-pink)' } },
                    window.React.createElement('span', { className: 'shot-detail-label' }, '🔒 Characters: '),
                    shot.lockedCharacters.join(', ')
                  ),
                  shot.lockedLocation && window.React.createElement('div', { className: 'shot-detail', style: { backgroundColor: 'rgba(0, 255, 255, 0.1)', padding: '5px', marginBottom: '5px', border: '1px solid var(--neon-cyan)' } },
                    window.React.createElement('span', { className: 'shot-detail-label' }, '🔒 Location: '),
                    shot.lockedLocation
                  ),
                  shot.lockedObjects && shot.lockedObjects.length > 0 && window.React.createElement('div', { className: 'shot-detail', style: { backgroundColor: 'rgba(57, 255, 20, 0.1)', padding: '5px', marginBottom: '5px', border: '1px solid var(--success-color)' } },
                    window.React.createElement('span', { className: 'shot-detail-label' }, '🔒 Objects: '),
                    shot.lockedObjects.join(', ')
                  ),
                  window.React.createElement('div', { className: 'shot-detail' },
                    window.React.createElement('span', { className: 'shot-detail-label' }, 'Camera: '),
                    shot.camera
                  ),
                  window.React.createElement('div', { className: 'shot-detail' },
                    window.React.createElement('span', { className: 'shot-detail-label' }, 'Environment: '),
                    shot.environment
                  ),
                  window.React.createElement('div', { className: 'shot-detail' },
                    window.React.createElement('span', { className: 'shot-detail-label' }, 'Action: '),
                    shot.action
                  ),
                  window.React.createElement('div', { className: 'shot-detail' },
                    window.React.createElement('span', { className: 'shot-detail-label' }, 'Characters: '),
                    shot.cast?.characters?.join(', ') || 'None'
                  )
                )
              )
            )
          )
        )
      )
    ),

    finalScript && window.React.createElement('div', { className: 'panel' },
      window.React.createElement('div', { className: 'script-header' }, 'Full Screenplay'),
      window.React.createElement('div', { className: 'final-script' }, finalScript)
    ),

    minutes.length > 0 && minutes.length === minutesToExtract && window.React.createElement('div', { className: 'export-section' },
      window.React.createElement('button', {
        onClick: exportPitchDeck,
        disabled: loading,
        className: 'export-button'
      }, loading ? 'Exporting...' : 'Download Pitch Deck & Script')
    ),

    editingPrompt && window.React.createElement('div', {
      style: {
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.95)',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        padding: '20px'
      },
      onClick: () => setEditingPrompt(null)
    },
      window.React.createElement('div', {
        style: {
          backgroundColor: 'var(--panel-color)',
          border: '2px solid var(--neon-cyan)',
          padding: '30px',
          maxWidth: '800px',
          width: '100%',
          maxHeight: '80vh',
          overflowY: 'auto'
        },
        onClick: (e) => e.stopPropagation()
      },
        window.React.createElement('h2', { style: { color: 'var(--neon-cyan)', marginBottom: '20px' } }, `Edit Prompt - Shot ${editingPrompt.shotIndex + 1}`),
        
        editingPrompt.lockedCharacters.length > 0 && window.React.createElement('div', { style: { marginBottom: '15px', padding: '10px', backgroundColor: 'rgba(255, 16, 240, 0.1)', border: '1px solid var(--neon-pink)' } },
          window.React.createElement('strong', { style: { color: 'var(--neon-pink)' } }, '🔒 Locked Characters: '),
          editingPrompt.lockedCharacters.join(', ')
        ),
        
        editingPrompt.lockedLocation && window.React.createElement('div', { style: { marginBottom: '15px', padding: '10px', backgroundColor: 'rgba(0, 255, 255, 0.1)', border: '1px solid var(--neon-cyan)' } },
          window.React.createElement('strong', { style: { color: 'var(--neon-cyan)' } }, '🔒 Locked Location: '),
          editingPrompt.lockedLocation
        ),
        
        editingPrompt.lockedObjects.length > 0 && window.React.createElement('div', { style: { marginBottom: '15px', padding: '10px', backgroundColor: 'rgba(57, 255, 20, 0.1)', border: '1px solid var(--success-color)' } },
          window.React.createElement('strong', { style: { color: 'var(--success-color)' } }, '🔒 Locked Objects: '),
          editingPrompt.lockedObjects.join(', ')
        ),

        window.React.createElement('textarea', {
          value: editingPrompt.prompt,
          onChange: (e) => setEditingPrompt({ ...editingPrompt, prompt: e.target.value }),
          style: {
            width: '100%',
            minHeight: '300px',
            marginBottom: '20px',
            padding: '15px',
            fontSize: '14px',
            fontFamily: 'Courier New, monospace',
            backgroundColor: 'rgba(0,0,0,0.7)',
            color: 'var(--neon-cyan)',
            border: '2px solid var(--neon-cyan)',
            resize: 'vertical'
          },
          placeholder: 'Edit the image generation prompt...'
        }),
        
        window.React.createElement('div', { style: { display: 'flex', gap: '10px', justifyContent: 'flex-end' } },
          window.React.createElement('button', {
            onClick: () => setEditingPrompt(null),
            className: 'small-button',
            style: { padding: '10px 20px' }
          }, 'Cancel'),
          window.React.createElement('button', {
            onClick: () => regenerateShot(editingPrompt.minuteIndex, editingPrompt.shotIndex, editingPrompt.prompt),
            className: 'small-button',
            style: { padding: '10px 20px', backgroundColor: 'var(--secondary-color)' }
          }, 'Regenerate with Edited Prompt')
        )
      )
    ),

    showingVideo && videoMinute !== null && (() => {
      const minute = minutes[videoMinute];
      const shots = minute?.shots?.filter(s => s.imageUrl) || [];
      
      const StoryboardVideo = () => {
        const frame = useCurrentFrame();
        const fps = 30;
        const durationPerShot = fps * 3; // 3 seconds per shot
        
        return createElement(AbsoluteFill, { style: { backgroundColor: '#000' } },
          shots.map((shot, idx) =>
            createElement(Sequence, {
              key: idx,
              from: idx * durationPerShot,
              durationInFrames: durationPerShot
            },
              createElement(AbsoluteFill, { style: { justifyContent: 'center', alignItems: 'center' } },
                createElement(Img, {
                  src: shot.imageUrl,
                  style: { width: '100%', height: '100%', objectFit: 'contain' }
                })
              )
            )
          )
        );
      };

      return createElement('div', {
        style: {
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.95)',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '20px'
        },
        onClick: () => setShowingVideo(false)
      },
        window.React.createElement('div', {
          style: { marginBottom: '20px', color: 'white', fontSize: '1.5rem' }
        }, `Minute ${videoMinute + 1} Video (Click anywhere to close)`),
        window.React.createElement('div', { 
          style: { maxWidth: '90%', maxHeight: '80%' },
          onClick: (e) => e.stopPropagation()
        },
          window.React.createElement(Player, {
            component: StoryboardVideo,
            durationInFrames: shots.length * 90,
            fps: 30,
            compositionWidth: 1920,
            compositionHeight: 1080,
            controls: true,
            style: { maxWidth: '100%', maxHeight: '100%' }
          })
        )
      );
    })()
  );
}

const nanoBananaVisualPrompt = async ({ movieTitle, genreIdea, eraSetting, photoStyle, shot, characterSheet, continuityImageUrl, shotObjects }) => {
  const continuityInstruction = continuityImageUrl
    ? "5.  **Scene Continuity (CRITICAL):** A reference image from the immediately preceding shot is provided. Maintain the overall composition, lighting, environment, and character appearances from this reference as a direct visual baseline. The current action should be a logical continuation from this previous shot."
    : "5.  **Action:** Describe the action of the scene. Be concise and visual. Remove all non-visual elements like dialogue, sounds, or internal thoughts.";

  const completion = await window.wsChat({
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
};

const App = () => {
  const [view, setView] = useState('splash'); // 'splash', 'tutorial', 'app'

  if (view === 'splash') {
    return window.React.createElement(window.Components.SplashPage, { onStart: () => setView('tutorial') });
  }

  if (view === 'tutorial') {
    return window.React.createElement(window.Components.TutorialPage, { onEnter: () => setView('app') });
  }

  return window.React.createElement(MainApp);
};

const root = createRoot(document.getElementById('app'));
root.render(window.React.createElement(App));

