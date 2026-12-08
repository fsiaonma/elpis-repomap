import { add } from '@acme/shared';
import { Button } from '@acme/ui/button';
import * as shared from '#shared';
import { formatCount } from 'apps/web/lib/format';
import Link from 'next/link';
import React from 'react';
import { missing } from './missing-file';

export default function Home() {
  return (
    <Link href="/">
      <Button count={add(1, 2)} />
      {formatCount(shared.add(1, 1))}
      {missing}
    </Link>
  );
}
