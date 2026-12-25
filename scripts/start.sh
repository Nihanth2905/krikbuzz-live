#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm run migrate
npm run seed
exec node --import tsx server/main.ts
