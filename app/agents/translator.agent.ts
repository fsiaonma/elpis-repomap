import type { AgentDefinition } from '@fsiaonma/elpis';
import prompt from '../prompts/translator.prompt';

/**
 * Renders what the other agents wrote into the second language of the
 * report. It is given those texts and nothing else: it cannot read the
 * repository, and the only thing it can do is submit translations.
 */
const translator: AgentDefinition = {
  name: 'translator',
  skills: ['submit-translations'],
  tools: [],
  prompt,
};

export default translator;
