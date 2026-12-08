import axios from 'axios';
import config from '../config.json';
import type { User } from './types';

const http = axios.create({ baseURL: config.apiBase });

export async function fetchUsers(): Promise<User[]> {
  const { data } = await http.get<User[]>('/users');
  return data;
}
