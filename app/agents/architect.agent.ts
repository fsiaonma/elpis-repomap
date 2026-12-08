import type { AgentDefinition } from '@fsiaonma/elpis';
import prompt from '../prompts/architect.prompt';

/**
 * Reads a repository and submits its architecture: components and the
 * relations between them, each with the code that shows it.
 *
 * It can only read (the snapshot of the repository under analysis) and
 * submit claims. It has no tool that writes, runs or reaches the network.
 */
const architect: AgentDefinition = {
  name: 'architect',
  skills: ['static-facts', 'list-dir', 'read-file', 'search-code', 'submit-claims'],
  tools: [],
  prompt,
};

export default architect;
