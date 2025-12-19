// Pitch deck export
import { saveProjectState } from '../data.js';
import { wsChat } from '../utils.js';

export async function exportPitchDeck({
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
  imageBlobs,
  setImageBlobs
}) {
  const JSZip = window.JSZip;
  const zip = new JSZip();
  const imgFolder = zip.folder("images");

  let imageCounter = 1;

  // Compute display title and AI summary
  const displayTitle = movieTitle && movieTitle === movieTitle.toLowerCase() ? movieTitle.toUpperCase() : movieTitle;
  
  const completionSummary = await wsChat({
    messages: [
      { role: "system", content: "Write a concise, compelling back-of-box movie summary (2–3 sentences). Focus on hook, stakes, and tone. No spoilers." },
      { role: "user", content: `Title: ${movieTitle}\nGenre: ${genreIdea}\nEra/Setting: ${eraSetting}\nPlot: ${plot}` }
    ]
  });
  const aiSummary = (completionSummary.content || '').trim();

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
            overflow: hidden;
        }

        .shot-image-container {
            width: 100%;
            overflow: hidden;
            border: 1px solid var(--accent-color);
            margin-bottom: 10px;
            aspect-ratio: 16/9;
            position: relative;
        }

        .shot img { 
            width: 100%; 
            height: 100%;
            object-fit: cover;
            transition: transform 3s ease;
        }

        .shot:hover img {
            transform: scale(1.1);
        }
        
        /* Video play icon overlay for effect */
        .shot-image-container::after {
            content: '▶';
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            color: rgba(255,255,255,0.7);
            font-size: 30px;
            opacity: 0;
            transition: opacity 0.3s;
            pointer-events: none;
            text-shadow: 0 0 10px black;
        }

        .shot:hover .shot-image-container::after {
            opacity: 1;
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
</div>
`;
    });

    deckHTML += `</div>
`;
  }

  // Add shot details
  for (let minute = 1; minute <= minutesToExtract; minute++) {
    const minuteData = minutes.find((m, index) => index + 1 === minute);

    if (minuteData) {
      deckHTML += `
<div class="minute">
    <h2>Minute ${minute}</h2>
`;

      if (minuteData.script) {
        deckHTML += `<h3>Scene Overview</h3>
<div class="script">${minuteData.script.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
`;
      }

      if (minuteData.shots && minuteData.shots.length > 0) {
        deckHTML += `
<h3>Storyboard (12 Shots)</h3>
<div class="shots-grid">
`;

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
    <div class="shot-image-container">
        <img src="images/${imageName}" alt="Shot ${shot.shotNumber}">
    </div>
    <div class="shot-details">
        <p><strong>Shot ${shot.shotNumber}/12</strong></p>
        <p><strong>Camera:</strong> ${shot.camera}</p>
        <p><strong>Environment:</strong> ${shot.environment}</p>
        <p><strong>Action:</strong> ${shot.action.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
        <p><strong>Characters:</strong> ${shot.cast?.characters?.join(', ') || 'None'}</p>
        <p><strong>Prompt:</strong> ${String(shot.prompt || '').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
    </div>
</div>
`;
          }
        }

        deckHTML += `</div>
`;
      }

      deckHTML += `</div>
`;
    }
  }

  deckHTML += `
<h2>Final Script</h2>
<div class="script">${String(finalScript || '').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
</body>
</html>
`;

  zip.file("pitch_deck.html", deckHTML);

  const scriptContent = `TITLE: ${displayTitle}
PLOT: ${plot}
ERA: ${eraSetting}
GENRE: ${genreIdea}
DURATION: ${minutesToExtract} minutes
PHOTO STYLE: ${photoStyle}

CHARACTERS:
${characterProfiles.map(char => `${char.name} - ${char.role}`).join('\\n')}

EXTRAS:
${extrasProfiles.map(ex => `${ex.name} - ${ex.role}`).join('\\n')}

SCREENPLAY:
${finalScript}
`;

  zip.file("screenplay.txt", scriptContent);

  const zipContent = await zip.generateAsync({ type: 'blob' });
  const zipFile = new File([zipContent], `${movieTitle.replace(/\\s+/g, '_')}_pitch_deck.zip`, { type: 'application/zip' });
  const zipFileUrl = await window.websim.upload(zipFile);

  await saveProjectState({
    movieTitle, plot, genreIdea, eraSetting, photoStyle, minutesToExtract,
    zipFileUrl: zipFileUrl,
    characterProfiles: characterProfiles,
    extrasProfiles: extrasProfiles,
    finalScript: finalScript
  });

  const element = document.createElement("a");
  element.href = URL.createObjectURL(zipContent);
  element.download = `${movieTitle.replace(/\\s+/g, '_')}_pitch_deck.zip`;
  document.body.appendChild(element);
  element.click();
  document.body.removeChild(element);

  return zipFileUrl;
}

export async function storeImageLocally(imageUrl, imageKey, setImageBlobs) {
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
}