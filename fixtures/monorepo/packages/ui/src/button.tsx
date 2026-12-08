import { add } from '@acme/shared';
import React from 'react';

export function Button(props: { count: number }) {
  return <button>{add(props.count, 1)}</button>;
}
