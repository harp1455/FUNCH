# FUNCH APK signing

Android installs a new APK over the old one, keeping the app's data (saves, downloaded packs), only
when both are signed with the same key. The APK workflow used to make a new debug key on every
run, so each build had to be uninstalled first, and the saves went with it (review A-02).

- `funch-cert.crt` is the public certificate (EC P-256, valid to 2056). SHA-256:
  `1C:CE:7F:B0:84:22:32:23:FE:AE:99:E6:27:41:72:03:56:67:E5:B7:8C:5C:40:88:AE:E7:D5:2D:69:4C:B9:67`
  (the APK workflow's "Show the signing certificate" step prints it as
  `certificate SHA-256 digest: 1cce7fb084223223feae99e6274172035667e5b78c5c4088aee7d52d694cb967`).
- The private key is **not** in this repository (it is public). It is the repository secret
  `FUNCH_SIGNING_KEY` (Settings → Secrets and variables → Actions), base64 of the PKCS#8 DER key.
  A copy is kept outside GitHub by the owner: GitHub never shows a secret again.
- `make-keystore.sh` turns the secret and the certificate into a keystore for the build, checks
  that they belong together, and prints the fingerprint. Without the secret it makes a throwaway
  key for that one build (as the runner's debug key was) and warns, so the signing step runs the
  same way on every build.

Moving from a debug-key build to the first FUNCH-key build needs one uninstall (the keys differ);
from then on, builds install over each other. The same key can sign member builds later; a store
release would use its own upload key.
