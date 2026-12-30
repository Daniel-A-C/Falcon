# Falcon

An open-source (MIT), 100% agentically built third-person movement tech demo combining **Spider-Man-style web/grapple swinging** with **high-speed skating and sliding** — built from scratch with TypeScript, Three.js, and a custom lightweight physics & collision kernel (no Unity/Unreal).

## Stack & License Policy

Every runtime and build dependency is MIT or Apache-2.0 licensed:

- **Renderer:** [Three.js](https://threejs.org/) (MIT)
- **Build & Dev Server:** [Vite](https://vite.dev/) (MIT) + TypeScript (Apache-2.0)
- **Physics & Movement:** Custom lightweight 3D collision & kinematics kernel
- **Input:** Dual-input support for **Nintendo Switch Pro Controller** (Web Gamepad API) and **Keyboard & Mouse** (Pointer Lock)
- **Public Demo Hosting:** Google Cloud Run (static Nginx container)

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in Chrome/Safari/Edge.

### Useful Commands

```bash
npm run typecheck   # Strict TypeScript check
npm run build       # Typecheck + production bundle to dist/
npm run preview     # Preview production bundle on http://localhost:8080
```

## Deploying the Public Demo (Google Cloud Run)

Cloud Run deployment is pre-scaffolded via [Dockerfile](./Dockerfile), [deploy/nginx.conf](./deploy/nginx.conf), and [deploy/deploy-cloud-run.sh](./deploy/deploy-cloud-run.sh):

```bash
./deploy/deploy-cloud-run.sh
```

The script explicitly targets `--account=danalexanderc@gmail.com`, `--project=bis-studio-515917`, and `--region=us-central1` without altering your active `gcloud` configuration.

## License

[MIT](./LICENSE)
