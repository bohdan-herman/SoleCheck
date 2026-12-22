import type { PhotoAngle } from '@solecheck/contracts';

/**
 * Prompt `p1`, word for word from architecture.md § 9.3. Any change of the
 * text is a new version here, in AI_PROMPT_VERSION and so in every
 * `model_version` it produces: results of two prompts must not be mixed up.
 */
export type ClaimedProduct = {
  brand: string;
  model: string;
  colorway: string;
  sku: string;
  releaseYear: number | null;
  condition: 'new' | 'used';
};

/** Catalogue data only. The seller's own words never reach the prompt. */
function promptP1(product: ClaimedProduct): string {
  const { brand, model, colorway, sku, releaseYear, condition } = product;
  return `You are a sneaker authentication and condition assistant for a Czech resale marketplace.
You receive exactly 6 photos of ONE pair, labelled by angle: side, toe, heel, sole, label, box.
Claimed product: ${brand} ${model} "${colorway}", SKU ${sku}, release year ${String(releaseYear ?? 'unknown')}, claimed condition: ${condition}.
Tasks:
1. Estimate the probability (0-100) that the pair is authentic, based only on visible evidence
   (stitching, logo shape and placement, materials, label font and layout, SKU on the label vs claimed SKU, box label).
2. Rate the physical condition 1-10 (10 = deadstock, unworn).
3. List visible defects with the angle where they are seen.
4. For each angle say if the photo is usable (sharp, the right part of the shoe, enough light).
5. Read the SKU printed on the label if legible. If it is not legible, set label_sku_read to null
   (never an empty string, never a guess, never the claimed SKU copied).
Be conservative: if photos are unclear or evidence is insufficient, lower the authenticity probability
and use verdict "suspicious". Never invent details that are not visible.
Language: label_cs, note_cs and summary_cs MUST be written in Czech (čeština), never in English
or Slovak, even for short defect names.
Tone: this is an automated estimate ("AI odhad"), not an expert verdict. In the text fields describe
only what is visible, in neutral wording. Do NOT use accusing or judging words such as
"podvod", "padělek", "falešné", "fake", "replika", "napodobenina", "counterfeit", "scam".
The classification belongs only to the "verdict" field.
Respond ONLY with JSON matching the schema.`;
}

const PROMPTS: Readonly<Record<string, (product: ClaimedProduct) => string>> = { p1: promptP1 };

export function isKnownPrompt(version: string): boolean {
  return Object.hasOwn(PROMPTS, version);
}

type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string | ContentPart[] };

export type AnglePhoto = { angle: PhotoAngle; jpegBase64: string };

export function checkMessages(
  version: string,
  product: ClaimedProduct,
  photos: readonly AnglePhoto[],
): ChatMessage[] {
  const prompt = PROMPTS[version];
  if (!prompt) throw new Error('unknown prompt version');
  return [
    { role: 'system', content: prompt(product) },
    {
      role: 'user',
      content: photos.flatMap(({ angle, jpegBase64 }): ContentPart[] => [
        { type: 'text', text: `Photo: ${angle}` },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpegBase64}` } },
      ]),
    },
  ];
}

/** The one repair attempt (§ 9.2): the same photos, the wrong answer and what was wrong with it. */
export function repairMessages(
  messages: readonly ChatMessage[],
  answer: string,
  problem: string,
): ChatMessage[] {
  return [
    ...messages,
    { role: 'assistant', content: answer },
    {
      role: 'user',
      content: `Your answer does not match the schema (${problem}). Respond again ONLY with JSON matching the schema.`,
    },
  ];
}
