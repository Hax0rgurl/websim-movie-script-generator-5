import React from 'react';
window.React = React;
const { createElement } = React;

function SplashPage({ onStart }) {
  return createElement('div', { className: 'splash-container' },
    createElement('h1', { className: 'title' }, 'Movie Script Generator'),
    createElement('p', { className: 'subtitle' }, 'Bring your cinematic vision to life. From idea to pitch deck, instantly.'),
    createElement('button', { onClick: onStart, className: 'splash-button' }, 'Start Generating')
  );
}

function TutorialPage({ onEnter }) {
  return createElement('div', { className: 'tutorial-container' },
    createElement('h1', { className: 'title' }, 'How It Works'),
    createElement('div', { className: 'tutorial-steps' },
      createElement('div', { className: 'tutorial-step' },
        createElement('h3', null, '1. Craft Your Idea'),
        createElement('p', null, 'Start by defining your movie\'s title, plot, genre, setting, and visual style. The more detail, the better!')
      ),
      createElement('div', { className: 'tutorial-step' },
        createElement('h3', null, '2. Generate Characters'),
        createElement('p', null, 'Our AI will create detailed character profiles with specific physical descriptions to ensure visual consistency.')
      ),
      createElement('div', { className: 'tutorial-step' },
        createElement('h3', null, '3. Write the Script'),
        createElement('p', null, 'Generate a complete, professionally formatted screenplay based on your idea and characters.')
      ),
      createElement('div', { className: 'tutorial-step' },
        createElement('h3', null, '4. Build the Storyboard'),
        createElement('p', null, 'The AI will break down your script minute-by-minute, creating 12 visual shots for each minute to build a complete storyboard.')
      ),
      createElement('div', { className: 'tutorial-step' },
        createElement('h3', null, '5. Export Your Pitch Deck'),
        createElement('p', null, 'Download a complete pitch deck as a ZIP file, including a styled HTML presentation, all storyboard images, and the full screenplay.')
      )
    ),
    createElement('button', { onClick: onEnter, className: 'tutorial-button' }, 'Enter the Generator')
  );
}

function ProgressHUD({ progress }) {
  if (!progress?.visible) return null;
  return createElement('div', { className: 'progress-hud' },
    createElement('div', { className: 'progress-inner' },
      createElement('div', { className: 'progress-bar' },
        createElement('div', { className: 'progress-fill', style: { width: `${progress.percent || 0}%` } })
      ),
      createElement('div', { className: 'progress-text' }, progress.message || 'Working...')
    )
  );
}

function LogConsole({ logs }) {
  const scrollRef = React.useRef(null);
  React.useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [logs]);

  if (!logs || logs.length === 0) return null;

  return createElement('div', { className: 'log-console' },
    createElement('div', { className: 'log-header' }, 'Production Logs'),
    createElement('div', { className: 'log-body', ref: scrollRef },
      logs.map((log, i) => createElement('div', { key: i, className: 'log-entry' }, 
        createElement('span', { className: 'log-time' }, log.time),
        createElement('span', { className: 'log-msg' }, log.message)
      ))
    )
  );
}

window.Components = { SplashPage, TutorialPage, ProgressHUD, LogConsole };