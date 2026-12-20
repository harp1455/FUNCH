#!/usr/bin/env bash
# Builds the FUNCH signing keystore for the APK workflow (review A-02: every CI run used to make a
# new debug key, so a new APK could not be installed over the last one and keep its saves).
#
# The certificate is public and lives next to this script (funch-cert.crt). The private key is
# NOT in the repository: it comes from the FUNCH_SIGNING_KEY secret (base64 of the PKCS#8 DER EC
# key). With the secret set, this writes a PKCS#12 keystore to $1 and prints the certificate's
# SHA-256 fingerprint (the same on every build). Without it (forks, or before the secret is set) it
# writes a keystore with a throwaway key made for this build, as the runner's debug key was, so the
# signing step is the same on every build; that APK cannot be installed over another one. A key
# that does not match the certificate fails the build.
#
#   FUNCH_SIGNING_KEY=... android/signing/make-keystore.sh "$RUNNER_TEMP/funch.p12"
set -euo pipefail

out="${1:?usage: make-keystore.sh <keystore.p12>}"
here="$(cd "$(dirname "$0")" && pwd)"
cert="$here/funch-cert.crt"
# Not secret: the keystore is assembled in the runner's temp folder and lives only for the build;
# the key inside is what the secret protects.
pass="funch-ci"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
umask 077

if [ -z "${FUNCH_SIGNING_KEY:-}" ]; then
  openssl ecparam -name prime256v1 -genkey -noout -out "$work/key.pem" 2>/dev/null
  openssl req -new -x509 -key "$work/key.pem" -days 30 -sha256 -subj "/CN=FUNCH throwaway" -out "$work/cert.pem"
  openssl pkcs12 -export -inkey "$work/key.pem" -in "$work/cert.pem" -name funch -passout "pass:$pass" -out "$out"
  echo "::warning::FUNCH_SIGNING_KEY is not set: this APK is signed with a throwaway key and cannot be installed over another build."
  exit 0
fi

printf '%s' "$FUNCH_SIGNING_KEY" | tr -d ' \r\n' | base64 -d > "$work/key.der"
openssl pkcs8 -inform DER -nocrypt -in "$work/key.der" -out "$work/key.pem"

if [ "$(openssl pkey -in "$work/key.pem" -pubout)" != "$(openssl x509 -in "$cert" -noout -pubkey)" ]; then
  echo "::error::FUNCH_SIGNING_KEY does not match android/signing/funch-cert.crt"
  exit 1
fi

openssl pkcs12 -export -inkey "$work/key.pem" -in "$cert" -name funch -passout "pass:$pass" -out "$out"
echo "Signing with the FUNCH key. Certificate $(openssl x509 -in "$cert" -noout -fingerprint -sha256)"
