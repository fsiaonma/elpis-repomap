import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSensitivePath } from './sensitive';

test('flags files that hold secrets', () => {
  const sensitive = [
    '.env',
    '.env.local',
    '.env.production',
    'apps/web/.env',
    'config/prod.env',
    'id_rsa',
    'deploy/id_ed25519',
    'certs/server.pem',
    'certs/server.key',
    'android/release.keystore',
    'ios/dist.p12',
    '.npmrc',
    '.pypirc',
    '.netrc',
    '.git-credentials',
    '.htpasswd',
    'credentials.json',
    'config/secrets.yml',
    'client_secret_1234.apps.googleusercontent.com.json',
    'service-account-prod.json',
    'serviceAccountKey.json',
    'infra/terraform.tfstate',
    'infra/terraform.tfstate.backup',
    'infra/prod.tfvars',
    'home/.ssh/config',
    'home/.aws/credentials',
    'home/.kube/config',
    'home/.docker/config.json',
    'home/.gnupg/pubring.kbx',
    // Matching ignores case.
    '.ENV',
    'Certs/Server.PEM',
  ];

  for (const file of sensitive) {
    assert.equal(isSensitivePath(file), true, file);
  }
});

test('keeps templates and ordinary files that only look similar', () => {
  const ordinary = [
    '.env.example',
    '.env.sample',
    '.env.template',
    'example.env',
    'id_rsa.pub',
    'src/env.ts',
    'src/environment.ts',
    'docs/secrets.md',
    'src/credentials.ts',
    'src/keys.ts',
    'config.json',
    'docker/config.json',
    'infra/main.tf',
    'infra/prod.tfvars.example',
    'package.json',
    'README.md',
    'src/key/index.ts',
  ];

  for (const file of ordinary) {
    assert.equal(isSensitivePath(file), false, file);
  }
});
