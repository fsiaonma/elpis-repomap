/** The `evidence` field of a submitted claim. The same for every skill that takes claims. */
export const EVIDENCE_SCHEMA = {
  type: 'array',
  description: 'Where in the code this can be seen. One to five entries.',
  items: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'File, relative to the repository root, exactly as read-file accepts it.' },
      startLine: { type: 'integer', description: 'First cited line, as numbered by read-file.' },
      endLine: { type: 'integer', description: 'Last cited line, inclusive. Cite few lines, at most 40.' },
      quote: {
        type: 'string',
        description:
          'Text copied character for character from within the cited lines, without the line-number prefix. One line or part of a line is enough; at least 8 characters.',
      },
    },
    required: ['file', 'startLine', 'endLine', 'quote'],
  },
};
