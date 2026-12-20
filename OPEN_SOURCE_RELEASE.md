# Lapis Frontend 1.0.0

This repository publishes the browser frontend of Lapis and Classic as a standalone source tree. It does not contain or grant access to the separate private backend or private project repositories.

## Included

- Lapis and Classic browser interfaces
- Static page and icon assets used by the frontend
- Frontend guides and third-party asset notices

## Verification

- `npm ci` completed from the committed lockfile.
- `npm run build` passed. The bundler still reports existing large-chunk and ineffective dynamic-import warnings.
- `npm run lint` passed with existing lint warnings.
- Browser and device-specific behavior is not certified by a build. In particular, iOS Home Screen behavior still needs physical-device verification.
