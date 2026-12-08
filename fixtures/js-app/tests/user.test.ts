import { describe, expect, it } from 'vitest';
import { describeUser } from '../src/api';

describe('describeUser', () => {
  it('joins id and name', () => {
    expect(describeUser({ id: 1, name: 'Ada' })).toBe('1: Ada');
  });
});
