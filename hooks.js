import { useState, useEffect, useCallback } from 'react';
import { uuidv4, urlToDataUrl } from './utils.js';
import { room, saveProjectState, loadProjectState } from './data.js';
import { 
  generateCharacterProfiles as genCharProfiles,
  generateCharacterAvatar as genCharAvatar,
  generateExtrasAvatar
} from './features/characters.js';
import { generateScript as genScript } from './features/script.js';
import { 
  generateMinuteBreakdown, 
  generateImageForShot as genImageForShot,
  generateVideoForShot as genVideoForShot
} from './features/storyboard.js';
import { exportPitchDeck as exportDeck, storeImageLocally } from './features/export.js';

export function useAppLogic() {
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
  const [step, setStep] = useState(1);
  const [imageBlobs, setImageBlobs] = useState(new Map());
  const [regeneratingShot, setRegeneratingShot] = useState(null);
  const [regeneratingCharacter, setRegeneratingCharacter] = useState(null);
  const [generatingAvatar, setGeneratingAvatar] = useState(null);
  const [avatarQueue, setAvatarQueue] = useState([]);
  const [sceneRefs, setSceneRefs] = useState({});
  const [progress, setProgress] = useState({ visible: false, percent: 0, message: '' });
  const [videoMinute, setVideoMinute] = useState(null);
  const [showingVideo, setShowingVideo] = useState(false);
  const [playingShot, setPlayingShot] = useState(null);
  const [editingPrompt, setEditingPrompt] = useState(null);
  const [logs, setLogs] = useState([]);

  const addLog = (message) => {
    const time = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' });
    setLogs(prev => [...prev, { time, message }]);
  };

  const showProgress = (message, percent = 0) => {
    setProgress({ visible: true, percent, message });
  };
  const hideProgress = (delay = 1200) => setTimeout(() => setProgress(p => ({ ...p, visible: false })), delay);

  // Persistence
  useEffect(() => {
    const currentState = {
      movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract,
      characterProfiles, extrasProfiles, finalScript, minutes
    };
    if (currentState.movieTitle) {
      saveProjectState(currentState);
    }
  }, [characterProfiles, extrasProfiles, finalScript, minutes, movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract]);

  // Load project
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!movieTitle) {
        setPlot(''); setGenreIdea(''); setEraSetting(''); setPhotoStyle('cinematic');
        setMinutesToExtract(5); setCharacterProfiles([]); setFinalScript('');
        setMinutes([]); setStep(1); return;
      }
      const p = await loadProjectState(movieTitle);
      if (p) {
        setPlot(p.plot || ''); setGenreIdea(p.genreIdea || '');
        setEraSetting(p.eraSetting || ''); setPhotoStyle(p.photoStyle || 'cinematic');
        setMinutesToExtract(p.minutesToExtract || 5);
        const loadedProfiles = p.characterProfiles || [];
        setCharacterProfiles(loadedProfiles);
        setExtrasProfiles(p.extrasProfiles || []);
        setFinalScript(p.finalScript || '');
        setMinutes(p.minutes || []);
        if (p.minutes && p.minutes.filter(Boolean).length > 0) setStep(4);
        else if (p.finalScript) setStep(4);
        else if (loadedProfiles.length > 0) setStep(3);
        else if (p.plot) setStep(2);
        else setStep(1);
        showProgress(`Project "${p.movieTitle}" loaded.`, 100); hideProgress();
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [movieTitle]);

  // Avatar Queue Processing
  useEffect(() => {
    if (avatarQueue.length > 0) {
      const { index, profiles } = avatarQueue[0];
      generateCharacterAvatar(index, profiles).finally(() => {
        setAvatarQueue(q => q.slice(1));
      });
    }
  }, [avatarQueue]);

  // --- Actions ---

  const generateCharacterAvatar = async (index, profiles) => {
    const currentProfiles = profiles || characterProfiles;
    const char = currentProfiles[index];
    if (!char) return;
    setGeneratingAvatar(index);
    addLog(`Generating avatar for ${char.name}...`);
    try {
      const avatarUrl = await genCharAvatar({
        index, character: char, movieTitle, genreIdea, eraSetting, photoStyle
      });
      setCharacterProfiles(prev => {
        const newProfiles = JSON.parse(JSON.stringify(prev));
        if (newProfiles[index]) newProfiles[index].avatarUrl = avatarUrl;
        return newProfiles;
      });
      addLog(`Avatar generated for ${char.name}`);
    } catch (e) {
      console.error("Error generating character avatar:", e);
      addLog(`Failed to generate avatar for ${char?.name}: ${e.message}`);
      showProgress(`Failed to generate avatar for ${char?.name}`, 100); hideProgress();
    } finally {
      setGeneratingAvatar(null);
    }
  };

  const generateAvatarsForAll = async (profiles) => {
    const updated = profiles.map(p => ({ ...p, avatarUrl: null }));
    setCharacterProfiles(updated);
    for (let i = 0; i < profiles.length; i++) await generateCharacterAvatar(i, profiles);
  };

  const generateExtrasAvatarsForAll = async (profiles) => {
    const extras = profiles.map(p => ({ ...p, avatarUrl: p.avatarUrl || null, isExtra: true }));
    setExtrasProfiles(extras);
    for (let i = 0; i < extras.length; i++) {
      const idx = i;
      setAvatarQueue(q => [...q, { index: -1, profiles: [] }]);
      const avatarUrl = await generateExtrasAvatar({
        extra: extras[i], movieTitle, genreIdea, eraSetting, photoStyle
      });
      setExtrasProfiles(prev => {
        const np = [...prev];
        np[idx] = { ...np[idx], avatarUrl };
        return np;
      });
    }
  };

  const generateCharacterProfiles = async (characterIndexToRegenerate = null) => {
    if (!movieTitle || !plot || !genreIdea || !eraSetting || !photoStyle) {
      showProgress('Please complete the movie idea first', 100); hideProgress(); return;
    }
    if (characterIndexToRegenerate !== null) setRegeneratingCharacter(characterIndexToRegenerate);
    else setCharacterLoading(true);

    const msg = characterIndexToRegenerate !== null ? 'Refining character...' : 'Generating character profiles...';
    showProgress(msg, 10);
    addLog(msg);

    try {
      const characterData = await genCharProfiles({
        movieTitle, plot, genreIdea, eraSetting, photoStyle,
        characterProfiles, extrasProfiles, finalScript,
        characterIndexToRegenerate
      });

      if (characterIndexToRegenerate !== null) {
        const newProfileData = characterData.characters[0];
        const oldProfile = characterProfiles[characterIndexToRegenerate] || {};
        if (newProfileData.name && oldProfile.name && newProfileData.name.toLowerCase() !== oldProfile.name.toLowerCase()) {
          newProfileData.name = oldProfile.name;
        }
        const newProfiles = [...characterProfiles];
        newProfiles[characterIndexToRegenerate] = {
          ...newProfileData,
          avatarUrl: oldProfile.avatarUrl,
          faceRefUrl: oldProfile.faceRefUrl,
        };
        setCharacterProfiles(newProfiles);
        setAvatarQueue(q => [...q, { index: characterIndexToRegenerate, profiles: newProfiles }]);
        showProgress(`Character updated`, 100); hideProgress();
      } else {
        const newProfiles = characterData.characters;
        let updated = [...characterProfiles];
        let added = false;
        newProfiles.forEach(nc => {
          const exIdx = updated.findIndex(p => p.name.toLowerCase() === nc.name.toLowerCase());
          if (exIdx > -1) {
            updated[exIdx] = { ...nc, characterId: updated[exIdx].characterId, avatarUrl: updated[exIdx].avatarUrl, faceRefUrl: updated[exIdx].faceRefUrl };
          } else {
            updated.push({ ...nc, characterId: uuidv4(), avatarUrl: null, faceRefUrl: null });
            added = true;
          }
        });
        setCharacterProfiles(updated);
        if (added || characterProfiles.length === 0) await generateAvatarsForAll(updated);

        if (characterData.extras && Array.isArray(characterData.extras)) {
           const mergedExtras = [...extrasProfiles];
           characterData.extras.forEach(ne => {
             const idx = mergedExtras.findIndex(e => e.name?.toLowerCase() === ne.name?.toLowerCase());
             if(idx > -1) mergedExtras[idx] = { ...ne, avatarUrl: mergedExtras[idx].avatarUrl, characterId: mergedExtras[idx].characterId, isExtra: true };
             else mergedExtras.push({ ...ne, avatarUrl: null, characterId: uuidv4(), isExtra: true });
           });
           setExtrasProfiles(mergedExtras);
           await generateExtrasAvatarsForAll(mergedExtras);
        }
        setStep(2);
        showProgress('Character profiles ready', 100); hideProgress();
      }
    } catch (e) {
      console.error(e);
      showProgress('Failed to generate character profiles', 100); hideProgress();
    } finally {
      if (characterIndexToRegenerate !== null) setRegeneratingCharacter(null);
      else setCharacterLoading(false);
    }
  };

  const generateScript = async () => {
    if (characterProfiles.length === 0) { showProgress('Add characters first', 100); hideProgress(); return; }
    setScriptLoading(true); showProgress('Writing screenplay...', 15);
    addLog('Writing screenplay...');
    try {
      const script = await genScript({
        movieTitle, plot, genreIdea, eraSetting, minutesToExtract, characterProfiles
      });
      setFinalScript(script);
      setStep(3);
      addLog('Screenplay generated.');
      showProgress('Screenplay generated', 100); hideProgress();
    } catch (e) {
      console.error(e);
      addLog(`Script generation failed: ${e.message}`);
      showProgress('Failed to generate script', 100); hideProgress();
    } finally { setScriptLoading(false); }
  };

  const generateImageForShot = async (shot, minute, shotNumber, isRegenerate = false, previousShotImageUrl = null, customPrompt = null) => {
    try {
      const result = await genImageForShot({
        shot, movieTitle, genreIdea, eraSetting, photoStyle,
        characterProfiles, extrasProfiles, sceneRefs,
        previousShotImageUrl, customPrompt
      });
      const imageKey = `${movieTitle}_${minute}_${shotNumber}`;
      await storeImageLocally(shot.imageUrl, imageKey, setImageBlobs);
      if (result.sceneKey && !sceneRefs[result.sceneKey]) {
        setSceneRefs(prev => ({ ...prev, [result.sceneKey]: result.imageUrl }));
      }
      return true;
    } catch (e) {
      console.error(e);
      showProgress(`Shot ${shotNumber} failed: ${e.message}`, 100);
      shot.imageUrl = null;
      return false;
    }
  };

  const regenerateShot = async (minuteIndex, shotIndex, customPrompt = null) => {
    const shotKey = `${minuteIndex}_${shotIndex}`;
    setRegeneratingShot(shotKey); setEditingPrompt(null);
    showProgress(`Regenerating shot ${shotIndex + 1}...`, 10);
    try {
      const shot = minutes[minuteIndex].shots[shotIndex];
      let previousShotImageUrl = null;
      if (shotIndex > 0) previousShotImageUrl = minutes[minuteIndex].shots[shotIndex - 1].imageUrl;
      else if (minuteIndex > 0) {
        const prevMin = minutes[minuteIndex - 1];
        if (prevMin?.shots?.length) previousShotImageUrl = prevMin.shots[prevMin.shots.length - 1].imageUrl;
      }
      const success = await generateImageForShot(shot, minuteIndex + 1, shotIndex + 1, true, previousShotImageUrl, customPrompt);
      if (success) {
        setMinutes([...minutes]);
        showProgress(`Shot ${shotIndex + 1} updated`, 100); hideProgress();
      }
    } catch (e) {
      console.error(e);
      showProgress('Failed to regenerate shot', 100); hideProgress();
    } finally { setRegeneratingShot(null); }
  };

  const generateMinute = async (minuteNumber, manualPrev = null) => {
    if (!finalScript) { showProgress('Generate screenplay first', 100); hideProgress(); return; }
    setMinuteLoading(true); setCurrentMinute(minuteNumber);
    addLog(`Starting Minute ${minuteNumber} generation...`);
    try {
      showProgress(`Breaking down minute ${minuteNumber}...`, 10);
      const breakdown = await generateMinuteBreakdown({ minuteNumber, minutesToExtract, finalScript });
      addLog(`Minute ${minuteNumber} broken down into ${breakdown.shots.length} shots.`);
      
      let previousShotImageUrl = null;
      // Use manualPrev if provided (batch mode), otherwise look in state
      if (manualPrev) {
         if (manualPrev.shots?.length) previousShotImageUrl = manualPrev.shots[manualPrev.shots.length - 1].imageUrl;
      } else if (minuteNumber > 1 && minutes[minuteNumber - 2]) {
         const prev = minutes[minuteNumber - 2];
         if (prev.shots?.length) previousShotImageUrl = prev.shots[prev.shots.length - 1].imageUrl;
      }
      
      let completed = 0;
      for (const shot of breakdown.shots) {
        addLog(`Generating image for Minute ${minuteNumber}, Shot ${shot.shotNumber}...`);
        const success = await generateImageForShot(shot, minuteNumber, shot.shotNumber, false, previousShotImageUrl);
        if (success) {
            previousShotImageUrl = shot.imageUrl;
            // addLog(`Image generated for Shot ${shot.shotNumber}`);
        } else {
            addLog(`Failed to generate image for Shot ${shot.shotNumber}`);
        }
        completed++;
        showProgress(`Minute ${minuteNumber}: rendering shot ${completed}/12`, Math.round((completed / 12) * 100));
      }
      
      setMinutes(prev => {
        const newMinutes = [...prev];
        newMinutes[minuteNumber - 1] = breakdown;
        return newMinutes;
      });
      
      addLog(`Minute ${minuteNumber} complete.`);
      showProgress(`Minute ${minuteNumber} complete`, 100); hideProgress();
      return breakdown;
    } catch (e) {
      console.error(e);
      addLog(`Error generating Minute ${minuteNumber}: ${e.message}`);
      showProgress(`Failed to generate minute ${minuteNumber}: ${e.message}`, 100); hideProgress();
      return null;
    } finally { setMinuteLoading(false); setCurrentMinute(0); }
  };

  const generateRemainingMinutes = async () => {
    if (!finalScript) return;
    addLog("Starting batch generation...");
    let lastGenerated = null;
    
    // First, sync lastGenerated with the latest existing minute if we are resuming
    const loadedMinutesCount = minutes.length;
    if (loadedMinutesCount > 0) {
        lastGenerated = minutes[loadedMinutesCount - 1];
    }

    for (let i = 1; i <= minutesToExtract; i++) {
      // Since 'minutes' is stale in the loop closure, we check index vs loaded count
      if (i <= loadedMinutesCount) {
         addLog(`Minute ${i} exists. Skipping.`);
         lastGenerated = minutes[i-1];
         continue;
      }

      // If we are here, we need to generate Minute i.
      addLog(`Queueing Minute ${i}...`);
      const result = await generateMinute(i, lastGenerated);
      
      if (result) {
        lastGenerated = result;
      } else {
        addLog(`Stopping batch generation due to failure at Minute ${i}.`);
        break; 
      }
      
      // Pause to be nice to rate limits
      await new Promise(r => setTimeout(r, 1500));
    }
    addLog("Batch generation finished.");
  };

  const generateVideo = async (minuteIndex, shotIndex, isBatch = false) => {
    const shot = minutes[minuteIndex]?.shots?.[shotIndex];
    if (!shot || !shot.imageUrl) return;
    
    if (!isBatch) {
      addLog(`Generating video for Minute ${minuteIndex+1} Shot ${shotIndex+1}...`);
      showProgress('Generating video...', 50);
    }
    
    try {
        const videoUrl = await genVideoForShot({ shot });
        
        setMinutes(prev => {
            const newMins = [...prev];
            const newMin = { ...newMins[minuteIndex] };
            newMin.shots = [...newMin.shots];
            newMin.shots[shotIndex] = { ...newMin.shots[shotIndex], videoUrl };
            newMins[minuteIndex] = newMin;
            return newMins;
        });
        
        if (!isBatch) {
          addLog(`Video generated for Shot ${shotIndex+1}!`);
          showProgress('Video ready', 100); hideProgress();
        }
        return videoUrl;
    } catch (e) {
        if (!isBatch) {
          console.error(e);
          addLog(`Video generation failed: ${e.message}`);
          showProgress('Video generation failed', 100); hideProgress();
        }
        throw e;
    }
  };

  const generateAllVideosForMinute = async (minuteIndex) => {
    const minute = minutes[minuteIndex];
    if (!minute) return;
    
    addLog(`Starting batch video generation for Minute ${minuteIndex + 1}...`);
    showProgress('Initializing video batch...', 0);
    
    const shotsToProcess = minute.shots.map((s, i) => ({...s, originalIndex: i})).filter(s => s.imageUrl && !s.videoUrl);
    
    if (shotsToProcess.length === 0) {
        showProgress('All shots already have videos.', 100); hideProgress();
        return;
    }

    let completed = 0;
    for (const shot of shotsToProcess) {
        try {
            showProgress(`Generating Video ${completed + 1}/${shotsToProcess.length} (Shot ${shot.shotNumber})...`, Math.round((completed / shotsToProcess.length) * 100));
            addLog(`Generating video for Shot ${shot.shotNumber}...`);
            await generateVideo(minuteIndex, shot.originalIndex, true);
            completed++;
        } catch (e) {
            addLog(`Failed to generate video for Shot ${shot.shotNumber}: ${e.message}`);
        }
    }
    
    showProgress('Minute video generation complete.', 100); hideProgress();
    addLog(`Minute ${minuteIndex + 1} video generation complete.`);
  };

  const handleUploadFaceRef = async (index) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const char = characterProfiles[index];
      if (!char) return;
      setGeneratingAvatar(index);
      try {
        showProgress('Uploading face reference...', 10);
        const url = await window.websim.upload(file);
        setCharacterProfiles(curr => {
          const np = JSON.parse(JSON.stringify(curr));
          if (np[index]) np[index].faceRefUrl = url;
          setAvatarQueue(q => [...q, { index, profiles: np }]);
          return np;
        });
        showProgress('Face reference saved. Updating avatar...', 60);
      } catch (e) {
        console.error(e);
        showProgress('Failed to upload face reference', 100); hideProgress();
      }
    };
    input.click();
  };

  const exportPitchDeck = async () => {
    setLoading(true); showProgress('Packaging pitch deck...', 10);
    try {
      await exportDeck({
        movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract,
        characterProfiles, extrasProfiles, finalScript, minutes, imageBlobs
      });
      showProgress('Download ready', 100); hideProgress();
    } catch (e) {
      console.error(e);
      showProgress('Error creating zip file', 100); hideProgress();
    } finally { setLoading(false); }
  };

  const openPromptEditor = (minuteIndex, shotIndex) => {
    const shot = minutes[minuteIndex].shots[shotIndex];
    setEditingPrompt({
      minuteIndex, shotIndex,
      prompt: shot.prompt || '',
      lockedCharacters: shot.lockedCharacters || [],
      lockedLocation: shot.lockedLocation || shot.environment || '',
      lockedObjects: shot.lockedObjects || []
    });
  };

  const canProceedToCharacters = movieTitle && plot && genreIdea && eraSetting && photoStyle;
  const canProceedToScript = characterProfiles.length > 0;
  const canProceedToMinutes = finalScript && characterProfiles.length > 0;

  return {
    state: {
      movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract,
      characterProfiles, extrasProfiles, finalScript, minutes,
      loading, characterLoading, scriptLoading, minuteLoading, currentMinute, step,
      regeneratingShot, regeneratingCharacter, generatingAvatar,
      progress, videoMinute, showingVideo, playingShot, editingPrompt, logs,
      canProceedToCharacters, canProceedToScript, canProceedToMinutes
    },
    setters: {
      setMovieTitle, setPlot, setGenreIdea, setEraSetting, setPhotoStyle, setMinutesToExtract,
      setStep, setShowingVideo, setPlayingShot, setEditingPrompt, setVideoMinute
    },
    actions: {
      generateCharacterProfiles, generateScript, generateMinute, generateRemainingMinutes, regenerateShot,
      exportPitchDeck, handleUploadFaceRef, openPromptEditor, generateVideo, generateAllVideosForMinute
    }
  };
}

