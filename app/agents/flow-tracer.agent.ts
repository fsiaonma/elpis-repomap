import type { AgentDefinition } from '@fsiaonma/elpis';
import prompt from '../prompts/flow-tracer.prompt';

/**
 * Reads a repository and submits its core flows: for each, where it starts
 * and the steps the code goes through, each with the line that shows it.
 *
 * Like the architect it can only read the snapshot of the repository under
 * analysis and submit claims. It has no tool that writes, runs or reaches
 * the network: a flow here is read from the code, never observed running.
 */
const flowTracer: AgentDefinition = {
  name: 'flow-tracer',
  skills: ['static-facts', 'list-dir', 'read-file', 'search-code', 'submit-flow'],
  tools: [],
  prompt,
};

export default flowTracer;
