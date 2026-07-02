import { expect, test } from 'bun:test';

import { createAI, type AIConfig } from '../src/registry';
import { openai } from '@ai-sdk/openai';
import { ModelDefaultNotConfiguredError } from '../src/errors';

test('createAI: alias cycle', () => {
  const config: AIConfig = {
    providers: {
      openai: openai, // cast to any to avoid needing the actual OpenAIModel class
    },
    models: {
      default: "alias1",
      alias1: "alias2",
      alias2: "alias1", // cycle
    },
  };

  expect(() => createAI(config)).toThrowError(ModelDefaultNotConfiguredError);
});

test('createAI: unknown provider', () => {
  const config: AIConfig = {
    providers: {
      provider: openai,
    },
    models: {
      default: "unknownProvider:model",
    },
  };

  expect(() => createAI(config)).toThrowError(/unknown provider/);
});

test('createAI: bad model ref', () => {
  const config: AIConfig = {
    providers: {
      openai: openai,
    },
    models: {
      default: "badModelRef",
    },
  };

  expect(() => createAI(config)).toThrowError(/bad model ref/);
});

test('createAI: missing default model', () => {
  const config: AIConfig = {
    providers: {
      openai: openai,
    },
    models: {
    } as any, // cast to any to bypass TypeScript checks for this test
  };

  expect(() => createAI(config)).toThrowError(ModelDefaultNotConfiguredError);
});

test('createAI: valid config', () => {
  const config: AIConfig = {
    providers: {
      openai: openai,
    },
    models: {
      default: "openai:gpt-4",
    },
  };

  const ai = createAI(config);
  expect(ai).toBeDefined();
  expect(ai.config).toEqual(config);
});
