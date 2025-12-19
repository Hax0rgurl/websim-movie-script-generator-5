import React, { createElement } from 'react';
import { Img, OffthreadVideo, AbsoluteFill, useCurrentFrame, interpolate, Sequence } from 'remotion';

export const SingleShotComposition = ({ src }) => {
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

export const StoryboardComposition = ({ shots }) => {
  const fps = 30;
  const durationPerShot = fps * 4; // 4 seconds per shot

  return createElement(AbsoluteFill, { style: { backgroundColor: '#000' } },
    shots.map((shot, idx) =>
      createElement(Sequence, {
        key: idx,
        from: idx * durationPerShot,
        durationInFrames: durationPerShot
      },
        createElement(AbsoluteFill, { style: { justifyContent: 'center', alignItems: 'center' } },
          shot.videoUrl 
            ? createElement(OffthreadVideo, {
                src: shot.videoUrl,
                style: { width: '100%', height: '100%', objectFit: 'contain' }
              })
            : createElement(Img, {
                src: shot.imageUrl,
                style: { width: '100%', height: '100%', objectFit: 'contain' }
              })
        )
      )
    )
  );
};

