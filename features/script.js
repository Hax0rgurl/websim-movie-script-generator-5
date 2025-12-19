// Screenplay generation
import { wsChat } from '../prompts.js';

export async function generateScript({
  movieTitle,
  plot,
  genreIdea,
  eraSetting,
  minutesToExtract,
  characterProfiles
}) {
  const characterList = characterProfiles.map(char =>
    `${char.name} - ${char.role}`
  ).join(', ');

  const completion = await wsChat({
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

  return completion.content;
}