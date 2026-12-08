export * from './client';
export type { User } from './types';

import type { User } from './types';

export function describeUser(user: User): string {
  return `${user.id}: ${user.name}`;
}
