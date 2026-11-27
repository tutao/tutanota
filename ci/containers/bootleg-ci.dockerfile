FROM linux-build:latest
WORKDIR /
# this is only valid in dockerfiles, OCI compliant files don't support it.
# ie you have to run podman build --format docker
SHELL ["/bin/bash", "-c"]

ADD \
    --checksum=sha256:caeed6f4a679c35539ffaf124f6c4ab4a8416917f7d8796279dc52b74026059d \
    "https://github.com/realm/SwiftLint/releases/download/0.65.1/swiftlint_linux_amd64.zip" \
    swiftlint.zip
RUN <<EOF
set -euxo pipefail
unzip swiftlint.zip -d swiftlint
mv swiftlint/swiftlint-static /usr/local/bin/swiftlint
rm -r swiftlint swiftlint.zip
EOF

COPY "prepush.bundle" "prepush.bundle"
RUN git clone prepush.bundle tutanota

WORKDIR tutanota

COPY prepare-repo.sh prepare-repo.sh
RUN prepare-repo.sh