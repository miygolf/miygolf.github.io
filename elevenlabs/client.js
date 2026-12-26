// Server-side only: never import this from a web page, or the API key becomes public.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

// Loads the repo's .env (ignored by git) when it exists. Variables already set take priority.
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Reads ELEVENLABS_API_KEY from the environment.
export const elevenlabs = new ElevenLabsClient();
