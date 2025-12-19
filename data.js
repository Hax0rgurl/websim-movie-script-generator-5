// Database and persistence
import { WebsimSocket } from '@websim/websim-socket';

export const room = new WebsimSocket({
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
      minutes: "jsonb",
      finalScript: "text",
      created_at: "timestamptz"
    }
  }
});

export async function saveProjectState(currentState) {
  const id = currentState.movieTitle.replace(/\s+/g, '_').toLowerCase();
  if (!id) return;

  await room.collection('project').upsert({
    id: id,
    ...currentState
  });
}

export async function loadProjectState(movieTitle) {
  if (!movieTitle) return null;
  const id = movieTitle.replace(/\s+/g, '_').toLowerCase();
  const projects = await room.collection('project').filter({ id }).getList();
  if (projects.length > 0) {
    return projects[0];
  }
  return null;
}

