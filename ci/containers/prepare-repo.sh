#!/usr/bin/env bash
set -euxo pipefail

cd /tutanota

npm ci

# quick checks
if grep "FIXME\\|[fF]ixme" -r src buildSrc test/tests app-android/app/src app-ios/tutanota/Sources tuta-sdk --exclude-dir=dist --exclude-dir=node_modules; then
    echo 'FIXMEs in src';
    exit 1;
else
    echo 'No FIXMEs in src';
fi

npm run lint:check
npm run style:check
cargo fmt --check

cd app-ios
./lint.sh lint:check
./lint.sh style:check
cd -

# this triggers some of the time-consuming builds
cd src/app-kit/mimimi
node make --release
cd -

cd src/platform-kit/crypto
node make ../../build
cd -