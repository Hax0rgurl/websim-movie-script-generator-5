import { uuidv4, urlToDataUrl } from './utils.js';
import { room, saveProjectState, loadProjectState } from './data.js';
import { 
  extractCharactersFromScript, 
  generateCharacterProfiles as genCharProfiles,
  generateCharacterAvatar as genCharAvatar,
  generateExtrasAvatar
} from './features/characters.js';
import { generateScript as genScript } from './features/script.js';
import { 
  generateMinuteBreakdown, 
  generateImageForShot as genImageForShot 
} from './features/storyboard.js';
import { exportPitchDeck as exportDeck, storeImageLocally } from './features/export.js';

import React, { useState, useEffect, useCallback, createElement } from 'react';
import { createRoot } from 'react-dom/client';

window.React = React;
window.ReactDOM = { createRoot };

// Lazy load Remotion components
let Remotion = {};
const loadRemotion = async () => {
  if (!Remotion.Player) {
    const playerModule = await import('@websim/remotion/player');
    const remotion = await import('remotion');
    Remotion = {
      Player: playerModule.Player,
      Img: remotion.Img,
      AbsoluteFill: remotion.AbsoluteFill,
      useCurrentFrame: remotion.useCurrentFrame,
      interpolate: remotion.interpolate,
      Sequence: remotion.Sequence
    };
  }
  return Remotion;
};

// Remotion Compositions (defined outside render loop for stability)
const SingleShotComposition = ({ src }) => {
  const { Img, AbsoluteFill, useCurrentFrame, interpolate } = Remotion;
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, 150], [1, 1.15]); // Slow zoom over 5s
  
  return createElement(AbsoluteFill, { style: { backgroundColor: '#000', overflow: 'hidden' } },
    createElement(AbsoluteFill, { style: { transform: `scale(${scale})`, display: 'flex', justifyContent: 'center', alignItems: 'center' } },
      createElement(Img, {
        src: src,
        style: { width: '100%', height: '100%', objectFit: 'contain' }
      })
    )
  );
};

const StoryboardComposition = ({ shots }) => {
  const { Img, AbsoluteFill, useCurrentFrame, Sequence } = Remotion;
  const fps = 30;
  const durationPerShot = fps * 3;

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
  const [playingShot, setPlayingShot] = useState(null); // { url, title }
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
      const p = await loadProjectState(movieTitle);
      if (p) {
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

    try {
      const avatarUrl = await genCharAvatar({
        index,
        character: char,
        movieTitle,
        genreIdea,
        eraSetting,
        photoStyle
      });
      
      setCharacterProfiles(prevProfiles => {
        const newProfiles = JSON.parse(JSON.stringify(prevProfiles));
        if (newProfiles[index]) {
          newProfiles[index].avatarUrl = avatarUrl;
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
      const avatarUrl = await generateExtrasAvatar({
        extra: extrasWithPlaceholders[i],
        movieTitle,
        genreIdea,
        eraSetting,
        photoStyle
      });
      setExtrasProfiles(prev => {
        const np = [...prev];
        np[idx] = { ...np[idx], avatarUrl };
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

    if (characterIndexToRegenerate !== null) {
      setRegeneratingCharacter(characterIndexToRegenerate);
    } else {
      setCharacterLoading(true);
    }

    showProgress(characterIndexToRegenerate !== null ? 'Refining character...' : 'Generating character profiles...', 10);

    try {
      const characterData = await genCharProfiles({
        movieTitle,
        plot,
        genreIdea,
        eraSetting,
        photoStyle,
        characterProfiles,
        extrasProfiles,
        finalScript,
        characterIndexToRegenerate
      });

      if (characterIndexToRegenerate !== null) {
        const newProfileData = characterData.characters[0];
        const oldProfile = characterProfiles[characterIndexToRegenerate] || {};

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
        setAvatarQueue(q => [...q, { index: characterIndexToRegenerate, profiles: newProfiles }]);
      } else {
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
        showProgress(`Character updated`, 100); hideProgress();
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
      const script = await genScript({
        movieTitle,
        plot,
        genreIdea,
        eraSetting,
        minutesToExtract,
        characterProfiles
      });

      setFinalScript(script);
      setStep(3);
      showProgress('Screenplay generated', 100); hideProgress();
    } catch (error) {
      console.error('Error generating script:', error);
      showProgress('Failed to generate script', 100); hideProgress();
    } finally { setScriptLoading(false); }
  };

  // Store image locally when generated
  const storeImageLocally = async (imageUrl, imageKey, setImageBlobs) => {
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
      const result = await genImageForShot({
        shot,
        movieTitle,
        genreIdea,
        eraSetting,
        photoStyle,
        characterProfiles,
        extrasProfiles,
        sceneRefs,
        previousShotImageUrl,
        customPrompt
      });

      const imageKey = `${movieTitle}_${minute}_${shotNumber}`;
      await storeImageLocally(shot.imageUrl, imageKey, setImageBlobs);

      if (result.sceneKey && !sceneRefs[result.sceneKey]) {
        setSceneRefs(prev => ({ ...prev, [result.sceneKey]: result.imageUrl }));
      }

      return true;
    } catch (error) {
      console.error(`Error generating image for shot ${shotNumber}:`, error);
      showProgress(`Shot ${shotNumber} failed: ${error.message}`, 100);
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
      
      const minuteBreakdown = await generateMinuteBreakdown({
        minuteNumber,
        minutesToExtract,
        finalScript
      });

      let previousShotImageUrl = null;
      if (minuteNumber > 1) {
        const prevMinute = minutes[minuteNumber - 2];
        if (prevMinute && prevMinute.shots && prevMinute.shots.length > 0) {
          previousShotImageUrl = prevMinute.shots[prevMinute.shots.length - 1].imageUrl;
        }
      }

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

    showProgress('Preparing storyboard video...', 50);
    await loadRemotion();
    setVideoMinute(minuteIndex);
    setShowingVideo(true);
    showProgress('Video ready', 100);
    hideProgress();
  };

  const handleShotVideo = async (shot, minuteIndex, shotIndex) => {
    if (!shot.imageUrl) return;
    showProgress('Generating shot video...', 50);
    await loadRemotion();
    setPlayingShot({
      url: shot.imageUrl,
      title: `Shot ${shot.shotNumber} - Minute ${minuteIndex + 1}`
    });
    showProgress('Video ready', 100);
    hideProgress();
  };

  const exportPitchDeck = async () => {
    setLoading(true); showProgress('Packaging pitch deck...', 10);
    try {
      await exportDeck({
        movieTitle,
        plot,
        genreIdea,
        eraSetting,
        photoStyle,
        minutesToExtract,
        characterProfiles,
        extrasProfiles,
        finalScript,
        minutes,
        imageBlobs
      });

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

      const uniqueFileName = `character_ref_${character.characterId || uuidv4()}.${file.name.split('.').pop()}`;
      const renamedFile = new File([file], uniqueFileName, { type: file.type });

      setGeneratingAvatar(index);
      try {
        showProgress('Uploading face reference...', 10);
        const url = await window.websim.upload(renamedFile);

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
                    }, regeneratingShot === `${mIndex}_${sIndex}` ? 'Regenerating...' : 'Regenerate'),
                    window.React.createElement('button', {
                      onClick: () => handleShotVideo(shot, mIndex, sIndex),
                      className: 'small-button',
                      style: {
                        padding: '5px 10px',
                        fontSize: '0.8rem',
                        backgroundColor: 'var(--primary-color)',
                        color: 'white',
                        border: '1px solid var(--neon-pink)'
                      }
                    }, 'Generate Video')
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
        }, `Minute ${videoMinute + 1} Storyboard (Click anywhere to close)`),
        window.React.createElement('div', { 
          style: { maxWidth: '90%', maxHeight: '80%', aspectRatio: '16/9', width: '100%' },
          onClick: (e) => e.stopPropagation()
        },
          window.React.createElement(Remotion.Player, {
            component: StoryboardComposition,
            inputProps: { shots },
            durationInFrames: shots.length * 90,
            fps: 30,
            compositionWidth: 1920,
            compositionHeight: 1080,
            controls: true,
            style: { width: '100%', height: '100%' }
          })
        )
      );
    })(),

    playingShot && (() => {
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
        onClick: () => setPlayingShot(null)
      },
        window.React.createElement('div', {
          style: { marginBottom: '20px', color: 'white', fontSize: '1.5rem' }
        }, `${playingShot.title} (Click anywhere to close)`),
        window.React.createElement('div', { 
          style: { maxWidth: '90%', maxHeight: '80%', aspectRatio: '16/9', width: '100%' },
          onClick: (e) => e.stopPropagation()
        },
          window.React.createElement(Remotion.Player, {
            component: SingleShotComposition,
            inputProps: { src: playingShot.url },
            durationInFrames: 150,
            fps: 30,
            compositionWidth: 1920,
            compositionHeight: 1080,
            controls: true,
            autoPlay: true,
            loop: true,
            style: { width: '100%', height: '100%' }
          })
        )
      );
    })()
  );
}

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

