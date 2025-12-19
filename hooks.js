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
  generateImageForShot as genImageForShot 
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

  const showProgress = (message, percent = 0) => setProgress({ visible: true, percent, message });
  const hideProgress = (delay = 1200) => setTimeout(() => setProgress(p => ({ ...p, visible: false })), delay);

  // Persistence
  useEffect(() => {
    const currentState = {
      movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract,
      characterProfiles, extrasProfiles, finalScript,
      minutes // Persist minutes
    };
    if (currentState.movieTitle) {
      saveProjectState(currentState);
    }
  }, [characterProfiles, extrasProfiles, finalScript, movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract, minutes]);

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
        setMinutes(p.minutes || []); // Restore minutes
        if (p.finalScript) setStep(4);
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
    try {
      const avatarUrl = await genCharAvatar({
        index, character: char, movieTitle, genreIdea, eraSetting, photoStyle
      });
      setCharacterProfiles(prev => {
        const newProfiles = JSON.parse(JSON.stringify(prev));
        if (newProfiles[index]) newProfiles[index].avatarUrl = avatarUrl;
        return newProfiles;
      });
    } catch (e) {
      console.error("Error generating character avatar:", e);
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

    showProgress(characterIndexToRegenerate !== null ? 'Refining character...' : 'Generating character profiles...', 10);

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
    try {
      const script = await genScript({
        movieTitle, plot, genreIdea, eraSetting, minutesToExtract, characterProfiles
      });
      setFinalScript(script);
      setStep(3);
      showProgress('Screenplay generated', 100); hideProgress();
    } catch (e) {
      console.error(e);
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

  const generateMinute = async (minuteNumber) => {
    if (!finalScript) { showProgress('Generate screenplay first', 100); hideProgress(); return; }
    setMinuteLoading(true); setCurrentMinute(minuteNumber);
    try {
      showProgress(`Breaking down minute ${minuteNumber}...`, 10);
      const breakdown = await generateMinuteBreakdown({ minuteNumber, minutesToExtract, finalScript });
      
      // Initialize the minute in state immediately
      setMinutes(prev => {
        const next = [...prev];
        next[minuteNumber - 1] = breakdown;
        return next;
      });

      let previousShotImageUrl = null;
      if (minuteNumber > 1) {
        // Use state updater to get latest minutes if needed, but for previous image current render state is likely fine
        // as we rely on previous minute being done.
        const prev = minutes[minuteNumber - 2];
        if (prev?.shots?.length) previousShotImageUrl = prev.shots[prev.shots.length - 1].imageUrl;
      }

      let completed = 0;
      for (let i = 0; i < breakdown.shots.length; i++) {
        const shot = breakdown.shots[i];
        await generateImageForShot(shot, minuteNumber, shot.shotNumber, false, previousShotImageUrl);
        previousShotImageUrl = shot.imageUrl;
        completed++;
        
        // Update state incrementally so user sees images appear
        setMinutes(prev => {
           const next = [...prev];
           if (next[minuteNumber - 1]) {
             const updatedMinute = { ...next[minuteNumber - 1] };
             updatedMinute.shots = [...updatedMinute.shots];
             updatedMinute.shots[i] = shot; 
             next[minuteNumber - 1] = updatedMinute;
           }
           return next;
        });

        showProgress(`Minute ${minuteNumber}: rendering shot ${completed}/12`, Math.round((completed / 12) * 100));
      }
      
      showProgress(`Minute ${minuteNumber} complete`, 100); hideProgress();
      if (minuteNumber === minutesToExtract) setStep(4);
    } catch (e) {
      console.error(e);
      showProgress(`Failed to generate minute ${minuteNumber}`, 100); hideProgress();
    } finally { setMinuteLoading(false); setCurrentMinute(0); }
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
      progress, videoMinute, showingVideo, playingShot, editingPrompt,
      canProceedToCharacters, canProceedToScript, canProceedToMinutes
    },
    setters: {
      setMovieTitle, setPlot, setGenreIdea, setEraSetting, setPhotoStyle, setMinutesToExtract,
      setStep, setShowingVideo, setPlayingShot, setEditingPrompt, setVideoMinute
    },
    actions: {
      generateCharacterProfiles, generateScript, generateMinute, regenerateShot,
      exportPitchDeck, handleUploadFaceRef, openPromptEditor
    }
  };
}

