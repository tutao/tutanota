FROM node:24.22-trixie@sha256:62903f474e3de710596dcbe7e06d6a1bc4a742f91c78af36d87d1121dbd7cc68
WORKDIR /
# this is only valid in dockerfiles, OCI compliant files don't support it.
# ie you have to run podman build --format docker
SHELL ["/bin/bash", "-c"]

# Install pkcs11-tool from OpenSC to sign desktop clients and deb packages
# Note: `osslsigncode` is used on Windows as well
RUN <<EOF
apt-get update
apt-get install -y opensc usbutils pcsc-tools osslsigncode libengine-pkcs11-openssl gpgv swiftlang-dev
EOF

# Install graphiz to make the bundles graph
RUN apt-get install -y graphviz

# install WASM tools
COPY "./tuta-wasm-tools.deb" "tuta-wasm-tools.deb"
RUN dpkg -i tuta-wasm-tools.deb

# Install Rust to build the Tuta SDK
COPY download-rust.sh download-rust.sh
RUN ./download-rust.sh
