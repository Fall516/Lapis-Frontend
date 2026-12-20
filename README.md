# Lapis Frontend

**Lapis** is a local-first AI companion PWA with two user-selectable interfaces, Lapis and Classic. This repository, `Lapis-Frontend`, contains the browser application only.

## What is included

- React, TypeScript and Vite frontend source
- The Lapis and Classic interfaces and their static page assets
- Browser-local storage and user-configurable service integrations
- Setup, user and deployment guides in [`docs/`](./docs/)
- Font and asset attributions in [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)

## What is not included

This repository is not the complete Lapis project. It does not provide an AI service, private backend, private deployment configuration, service credentials, database contents, or personal chat data. Any APIs or synchronization providers must be configured by the person deploying the frontend.

**Never put a secret API key in `VITE_*` variables or a static website.** Values prefixed with `VITE_` are included in browser-delivered code. Use a trusted backend or provider-supported public client credentials where appropriate.

## Download and run

Clone this frontend repository:

```sh
git clone https://github.com/Fall516/Lapis-Frontend.git
cd Lapis-Frontend
```

Requirements and deployment steps are in [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md). The short version is:

```sh
npm ci
npm run dev
```

To create a production build and run the static checks:

```sh
npm run build
npm run lint
```

The frontend can start without configuring a remote database. Data stored by the browser stays in that browser unless you configure an external service.

## Project guide

- [User manual](./docs/USER_MANUAL.md)
- [Deployment guide](./docs/DEPLOYMENT_GUIDE.md)
- [Reusable page templates](./docs/UNIVERSAL_TEMPLATES_GUIDE.md)
- [Third-party licenses and credits](./THIRD_PARTY_NOTICES.md)
- [Asset-source notes](./docs/OPEN_SOURCE_ASSET_AUDIT.md)

## License

Original project code is available under the MIT License in [`LICENSE`](./LICENSE). Bundled fonts, dependencies and media remain subject to their respective terms. See the third-party notices before redistributing them.
