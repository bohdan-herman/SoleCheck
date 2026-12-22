import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import wranglerText from '../../../wrangler.jsonc?raw';
import { ConfigError } from '../../config.ts';
import { readAiConfig } from './config.ts';

const Vars = z.record(z.string(), z.string());
const Wrangler = z.object({ vars: Vars, env: z.object({ preview: z.object({ vars: Vars }) }) });

/** wrangler.jsonc has only whole-line comments and trailing commas on top of JSON. */
function wrangler() {
  const json = wranglerText.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1');
  return Wrangler.parse(JSON.parse(json));
}

const LOCAL = {
  APP_ENV: 'development',
  AI_MODE: 'mock',
  AI_MODEL_ID: '@cf/mistralai/mistral-small-3.1-24b-instruct',
  AI_PROMPT_VERSION: 'p1',
  AI_REVIEW_THRESHOLD_PCT: '90',
  AI_DAILY_CAP: '500',
};

describe('readAiConfig', () => {
  it('marks results of the mock as such, never as the real model', () => {
    expect(readAiConfig(LOCAL)).toEqual({
      mode: 'mock',
      modelId: 'mock',
      modelVersion: 'mock-p1',
      promptVersion: 'p1',
      thresholdPct: 90,
      dailyCap: 500,
    });
    expect(readAiConfig({ ...LOCAL, AI_MODE: 'workers-ai' })).toMatchObject({
      modelId: LOCAL.AI_MODEL_ID,
      modelVersion: 'ms31-p1',
    });
  });

  it.each(['preview', 'production'])('refuses the mock in %s', (APP_ENV) => {
    expect(() => readAiConfig({ ...LOCAL, APP_ENV })).toThrow(ConfigError);
    expect(() => readAiConfig({ ...LOCAL, APP_ENV })).toThrow('AI_MODE');
    expect(readAiConfig({ ...LOCAL, APP_ENV, AI_MODE: 'workers-ai' }).mode).toBe('workers-ai');
  });

  it.each([
    ['an unknown model', { AI_MODE: 'workers-ai', AI_MODEL_ID: '@cf/meta/llama-4-scout-17b-16e-instruct' }],
    ['an unknown mode', { AI_MODE: 'off' }],
    ['no mode', { AI_MODE: undefined }],
    ['a threshold over 100', { AI_REVIEW_THRESHOLD_PCT: '900' }],
    ['an odd prompt version', { AI_PROMPT_VERSION: 'latest' }],
  ])('refuses %s', (_name, change) => {
    expect(() => readAiConfig({ ...LOCAL, ...change })).toThrow(ConfigError);
  });

  it('accepts what wrangler.jsonc deploys: the real model in preview and in production', () => {
    const { vars, env } = wrangler();
    for (const [deployed, name] of [
      [vars, 'production'],
      [env.preview.vars, 'preview'],
    ] as const) {
      expect(deployed.APP_ENV).toBe(name);
      expect(readAiConfig(deployed)).toMatchObject({ mode: 'workers-ai', modelVersion: 'ms31-p1' });
    }
  });
});
