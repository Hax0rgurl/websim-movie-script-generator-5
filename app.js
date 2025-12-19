import React, { useState, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Player } from '@websim/remotion/player';
import { SingleShotComposition, StoryboardComposition } from './features/video.js';
import { useAppLogic } from './hooks.js';

window.React = React;
window.ReactDOM = { createRoot };

function MainApp() {
  const { state, setters, actions } = useAppLogic();
  
  // Destructure state for easier access in UI
  const {
    movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract,
    characterProfiles, extrasProfiles, finalScript, minutes,
    loading, characterLoading, scriptLoading, minuteLoading, currentMinute, step,
    regeneratingShot, regeneratingCharacter, generatingAvatar,
    progress, videoMinute, showingVideo, playingShot, editingPrompt, logs,
    canProceedToCharacters, canProceedToScript, canProceedToMinutes
  } = state;

  return createElement('div', { className: 'container' },
    createElement(window.Components.ProgressHUD, { progress }),
    createElement(window.Components.LogConsole, { logs }),
    createElement('header', null,
      createElement('h1', { className: 'title' }, 'Movie Script Generator'),
      createElement('p', { className: 'subtitle' }, 'Generate professional movie scripts with storyboard visuals')
    ),

    // Step 1: Movie Idea
    createElement('div', { className: `panel ${step >= 1 ? 'active' : ''}` },
      createElement('h2', { className: 'step-title' }, 'Step 1: Movie Idea'),
      createElement('div', { className: 'control-panel' },
        createElement('div', { className: 'input-group grid-col-span-2' },
          createElement('label', { className: 'label' }, 'Movie Title'),
          createElement('input', {
            type: 'text',
            value: movieTitle,
            onChange: (e) => setters.setMovieTitle(e.target.value),
            placeholder: 'Enter movie title'
          })
        ),
        createElement('div', { className: 'input-group' },
          createElement('label', { className: 'label' }, 'Genre'),
          createElement('select', {
            value: genreIdea,
            onChange: (e) => setters.setGenreIdea(e.target.value)
          },
            createElement('option', { value: '' }, 'Select Genre'),
            ['Action','Comedy','Drama','Horror','Romance','Sci-Fi','Thriller','Fantasy'].map(g => 
              createElement('option', { key: g, value: g }, g)
            )
          )
        ),
        createElement('div', { className: 'input-group grid-col-span-3' },
          createElement('label', { className: 'label' }, 'Plot/Story'),
          createElement('textarea', {
            value: plot,
            onChange: (e) => setters.setPlot(e.target.value),
            placeholder: 'Enter the main plot or story concept...',
            style: { height: '80px', resize: 'vertical' }
          })
        ),
        createElement('div', { className: 'input-group' },
          createElement('label', { className: 'label' }, 'Era/Setting'),
          createElement('input', {
            type: 'text',
            value: eraSetting,
            onChange: (e) => setters.setEraSetting(e.target.value),
            placeholder: 'e.g., Present Day, 1920s, Medieval'
          })
        ),
        createElement('div', { className: 'input-group' },
          createElement('label', { className: 'label' }, 'Photo Style'),
          createElement('select', {
            value: photoStyle,
            onChange: (e) => setters.setPhotoStyle(e.target.value)
          },
            ['cinematic','vhs-aesthetic','retro','animation','manga','retro-futuristic','steampunk','bioluminescent','noir','cyberpunk'].map(s => 
               createElement('option', { key: s, value: s }, s.charAt(0).toUpperCase() + s.slice(1))
            )
          )
        ),
        createElement('div', { className: 'input-group' },
          createElement('label', { className: 'label' }, 'Duration (minutes)'),
          createElement('input', {
            type: 'number',
            value: minutesToExtract,
            onChange: (e) => setters.setMinutesToExtract(parseInt(e.target.value, 10)),
            min: '1',
            max: '30'
          })
        )
      ),
      canProceedToCharacters && step === 1 && createElement('button', {
        onClick: () => setters.setStep(2),
        className: 'step-button'
      }, 'Proceed to Characters')
    ),

    // Step 2: Characters
    createElement('div', { className: `panel ${step >= 2 ? 'active' : 'disabled'}` },
      createElement('h2', { className: 'step-title' }, 'Step 2: Character Profiles'),
      createElement('button', {
        onClick: () => actions.generateCharacterProfiles(),
        disabled: !canProceedToCharacters || characterLoading,
        className: 'step-button'
      }, characterLoading ? 'Creating Characters...' : 'Generate Character Profiles'),

      characterProfiles.length > 0 && createElement('div', { className: 'character-grid' },
        characterProfiles.map((char, index) =>
          createElement('div', { key: index, className: 'character-card' },
            (char.avatarUrl
              ? createElement('img', { className: 'character-face', src: char.avatarUrl, alt: `${char.name} face` })
              : createElement('div', { className: 'character-face-placeholder' },
                generatingAvatar === index ? createElement('div', { className: 'spinner' }) : null
              )
            ),
            createElement('div', { className: 'character-name' }, char.name),
            createElement('div', { className: 'character-detail' },
              createElement('strong', null, 'Physical: '),
              char.physical ? [
                char.physical.age && char.physical.age !== 'N/A' ? `${char.physical.age}yr` : null,
                char.physical.sex && char.physical.sex !== 'N/A' ? char.physical.sex : null,
                char.physical.hair && char.physical.hair !== 'N/A' ? char.physical.hair : null,
                char.physical.eyes && char.physical.eyes !== 'N/A' ? char.physical.eyes : null,
                char.physical.bodyType && char.physical.bodyType !== 'N/A' ? char.physical.bodyType : null
              ].filter(Boolean).join(', ') : 'Details pending...'
            ),
            createElement('div', { className: 'character-detail' },
              createElement('strong', null, 'Wardrobe: '),
              [
                 (char.clothing?.shirtColor && char.clothing?.shirtColor !== 'N/A') ? `${char.clothing.shirtColor} ${char.clothing.shirtType || ''}` : null,
                 (char.clothing?.pants && char.clothing?.pants !== 'N/A') ? `${char.clothing.pants} ${char.clothing.pantsColorTypeLength || ''}` : null,
                 (char.clothing?.skirt && char.clothing?.skirt !== 'N/A') ? `${char.clothing.skirt} ${char.clothing.skirtColor || ''}` : null,
                 (char.clothing?.shorts && char.clothing?.shorts !== 'N/A') ? `${char.clothing.shorts} ${char.clothing.shortsType || ''}` : null
              ].filter(Boolean).join(', ') || 'N/A'
            ),
            createElement('div', { className: 'character-actions' },
              createElement('button', {
                onClick: () => actions.generateCharacterProfiles(index),
                disabled: regeneratingCharacter === index,
                className: 'small-button'
              }, regeneratingCharacter === index ? '...' : 'Regenerate'),
              createElement('button', {
                onClick: () => actions.handleUploadFaceRef(index),
                disabled: generatingAvatar === index,
                className: 'small-button'
              }, generatingAvatar === index ? 'Uploading...' : (char.faceRefUrl ? 'Update Face' : 'Upload Face Ref'))
            )
          )
        )
      ),
      
      characterProfiles.length > 0 && createElement('button', {
        onClick: () => setters.setStep(3),
        className: 'step-button',
        style: { marginTop: '20px', width: '100%' }
      }, 'Proceed to Screenplay')
    ),

    // Step 3: Screenplay
    createElement('div', { className: `panel ${step >= 3 ? 'active' : 'disabled'}` },
      createElement('h2', { className: 'step-title' }, 'Step 3: Generate Screenplay'),
      createElement('button', {
        onClick: actions.generateScript,
        disabled: !canProceedToScript || scriptLoading,
        className: 'step-button'
      }, scriptLoading ? 'Writing Script...' : 'Generate Screenplay'),

      finalScript && createElement('div', { className: 'script-preview' },
        createElement('h4', null, 'Screenplay Preview'),
        createElement('div', { className: 'final-script' },
          finalScript.substring(0, 500) + (finalScript.length > 500 ? '...' : '')
        ),
        createElement('button', {
          onClick: () => setters.setStep(4),
          className: 'step-button'
        }, 'Proceed to Storyboard')
      )
    ),

    // Step 4: Minutes
    createElement('div', { className: `panel ${step >= 4 ? 'active' : 'disabled'}` },
      createElement('h2', { className: 'step-title' }, 'Step 4: Generate Storyboard'),
      createElement('div', { className: 'minutes-buttons' },
        Array.from({ length: minutesToExtract }, (_, i) => i + 1).map(minute =>
          createElement('button', {
            key: minute,
            onClick: () => actions.generateMinute(minute),
            disabled: !canProceedToMinutes || (minuteLoading && currentMinute !== minute),
            className: `minute-button ${minutes[minute - 1] ? 'completed' : ''}`
          }, minuteLoading && currentMinute === minute ? `Generating...` : (minutes[minute - 1] ? `Minute ${minute}` : `Minute ${minute}`))
        )
      ),
      createElement('div', { className: 'export-buttons' },
        createElement('button', {
          onClick: actions.generateRemainingMinutes,
          disabled: !canProceedToMinutes || minuteLoading,
          className: 'step-button',
          style: { background: 'var(--primary-color)' }
        }, minuteLoading ? 'Generating Sequence...' : 'Auto-Generate Remaining'),
        
        minutes.filter(Boolean).length > 0 && createElement('button', {
          onClick: actions.exportPitchDeck,
          disabled: loading,
          className: 'export-button'
        }, loading ? 'Exporting...' : 'Download Pitch Deck')
      )
    ),

    // Results
    minutes.filter(Boolean).length > 0 && createElement('div', { className: 'minutes-container' },
      createElement('h2', null, 'Storyboard Results'),
      minutes.map((minute, mIndex) =>
        minute && createElement('div', { key: mIndex, className: 'minute' },
          createElement('div', { className: 'minute-header', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
            createElement('h3', null, `Minute ${mIndex + 1} - 12 Shots`),
            createElement('div', { style: { display: 'flex', gap: '10px' } },
              createElement('button', {
                onClick: () => actions.generateAllVideosForMinute(mIndex),
                className: 'small-button',
                style: { background: 'var(--secondary-color)', color: '#000' }
              }, '⚡ Render All Videos'),
              createElement('button', {
                onClick: () => { setters.setVideoMinute(mIndex); setters.setShowingVideo(true); },
                className: 'small-button'
              }, '▶ Play Full Minute')
            )
          ),
          minute.shots && minute.shots.length > 0 && createElement('div', { className: 'shots-container' },
            minute.shots.map((shot, sIndex) =>
              createElement('div', { key: sIndex, className: 'shot' },
                createElement('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
                  createElement('h3', null, `Shot ${shot.shotNumber}`),
                  createElement('div', { style: { display: 'flex', gap: '5px' } },
                     createElement('button', { onClick: () => actions.openPromptEditor(mIndex, sIndex), className: 'small-button' }, 'Edit'),
                     createElement('button', { onClick: () => actions.regenerateShot(mIndex, sIndex), disabled: regeneratingShot === `${mIndex}_${sIndex}`, className: 'small-button' }, 'Regen'),
                     shot.videoUrl 
                       ? createElement('button', { onClick: () => setters.setPlayingShot({ url: shot.videoUrl, title: `Shot ${shot.shotNumber}` }), className: 'small-button', style: { border: '1px solid var(--success-color)', color: 'var(--success-color)' } }, '▶ Play Video')
                       : createElement('button', { onClick: () => actions.generateVideo(mIndex, sIndex), className: 'small-button' }, 'AI Video')
                  )
                ),
                shot.imageUrl ? createElement('div', { className: 'shot-image' }, createElement('img', { src: shot.imageUrl })) : createElement('div', { className: 'loading' }, '...')
              )
            )
          )
        )
      )
    ),
    
    // Modals
    editingPrompt && createElement('div', {
        style: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.9)', zIndex: 9999, display: 'flex', justifyContent: 'center', alignItems: 'center' },
        onClick: () => setters.setEditingPrompt(null)
      },
      createElement('div', { style: { background: '#1a0033', padding: '20px', border: '2px solid cyan', width: '80%', maxWidth: '600px' }, onClick: e => e.stopPropagation() },
        createElement('h3', null, 'Edit Prompt'),
        createElement('textarea', { 
           value: editingPrompt.prompt, 
           onChange: e => setters.setEditingPrompt({...editingPrompt, prompt: e.target.value}),
           style: { width: '100%', height: '200px', margin: '10px 0' } 
        }),
        createElement('button', { onClick: () => actions.regenerateShot(editingPrompt.minuteIndex, editingPrompt.shotIndex, editingPrompt.prompt) }, 'Regenerate')
      )
    ),

    showingVideo && videoMinute !== null && (() => {
      const minute = minutes[videoMinute];
      const shots = minute?.shots?.filter(s => s.imageUrl) || [];
      return createElement('div', {
        style: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.95)', zIndex: 9999, display: 'flex', justifyContent: 'center', alignItems: 'center' },
        onClick: () => setters.setShowingVideo(false)
      },
        createElement('div', { style: { width: '80%', height: '80%', aspectRatio: '16/9' }, onClick: e => e.stopPropagation() },
           createElement(Player, {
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

    playingShot && createElement('div', {
        style: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.95)', zIndex: 9999, display: 'flex', justifyContent: 'center', alignItems: 'center' },
        onClick: () => setters.setPlayingShot(null)
      },
        createElement('div', { style: { width: '80%', height: '80%', aspectRatio: '16/9', display: 'flex', justifyContent: 'center', alignItems: 'center', background: '#000' }, onClick: e => e.stopPropagation() },
           playingShot.url.endsWith('.mp4') || playingShot.url.includes('blob:') || playingShot.url.startsWith('https://api.websim')
             ? createElement('video', { src: playingShot.url, controls: true, autoPlay: true, style: { maxWidth: '100%', maxHeight: '100%' } })
             : createElement(Player, {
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
      )
  );
}

const App = () => {
  const [view, setView] = useState('splash');
  if (view === 'splash') return createElement(window.Components.SplashPage, { onStart: () => setView('tutorial') });
  if (view === 'tutorial') return createElement(window.Components.TutorialPage, { onEnter: () => setView('app') });
  return createElement(MainApp);
};

const root = createRoot(document.getElementById('app'));
root.render(createElement(App));

