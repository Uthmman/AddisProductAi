import { genkit, type GenerateRequest } from 'genkit';
import { googleAI } from '@genkit-ai/google-genai';

// Configure Genkit with the Google AI plugin.
// Supports both GOOGLE_API_KEY and GEMINI_API_KEY environment variables.
export const ai = genkit({
  plugins: [
    googleAI({
      apiKey: process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY,
    }),
  ],
});

// Primary: gemini-3.5-flash, with automatic failover to fast, stable alternatives
const MODELS = [
  'googleai/gemini-3.5-flash',
  'googleai/gemini-3.6-flash',
  'googleai/gemini-2.5-flash',
  'googleai/gemini-3.1-flash-lite',
];

/**
 * A wrapper for the Genkit generate function with automatic retry on 503/429
 * and automatic fallback to stable alternative models when a model suffers high demand.
 */
export async function generate(request: Omit<GenerateRequest, 'model'>) {
  let lastError: any;

  for (const candidateModel of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.generate({ ...request, model: candidateModel });
        return response;
      } catch (error: any) {
        lastError = error;
        const msg = String(error?.message || '');
        const isTransientOrUnavailable =
          msg.includes('503') ||
          msg.includes('high demand') ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('404') ||
          msg.includes('500') ||
          msg.includes('fetch failed') ||
          msg.includes('timeout');

        if (!isTransientOrUnavailable) {
          // Non-transient errors (like schema mismatch) should throw immediately
          throw error;
        }

        console.warn(`[AI Generate] Model ${candidateModel} unavailable/rate-limited (attempt ${attempt + 1}). Retrying...`);
        // Jittered backoff (1s - 2s)
        await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
    console.warn(`[AI Generate] Failing over from ${candidateModel} to next available model...`);
  }

  throw lastError;
}
