/**
 * How elpis hands the result of a reading skill to the model.
 *
 * By default elpis shortens every string to 40 characters and drops a result
 * over 2400 characters, which is right for chat-sized answers and useless for
 * code. These skills return code and file lists, so the result goes to the
 * model as it is, up to a generous overall limit.
 */
export const RAW_RESULT = { compact: false, maxPayloadLength: 120_000 } as const;
