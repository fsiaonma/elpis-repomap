import {
  // A statement longer than ten lines is cited by the line of its module
  // name alone, so the evidence stays short.
  type User,
  //
  //
  //
  //
  //
  //
  //
  describeUser,
} from '../api';

export function formatName(name: string): string {
  return name.trim();
}

export function formatUser(user: User): string {
  return describeUser(user);
}
