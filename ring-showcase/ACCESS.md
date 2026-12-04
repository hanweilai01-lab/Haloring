# HALORING password-protected preview

Run the site through `access_server.py` so every HTML page and static asset is checked by the server before it is returned. Do not publish `dist/` as an unauthenticated static directory; doing so bypasses the gateway.

## Local setup

Create `ring-showcase/.access.env` (it is ignored by Git) with:

```dotenv
HALORING_ACCESS_PASSWORD=replace-with-a-private-password-at-least-4-characters
HALORING_SESSION_SECRET=replace-with-a-long-random-secret
```

Then run:

```powershell
python ring-showcase/access_server.py --host 127.0.0.1 --port 8081
```

Open `http://127.0.0.1:8081/ring-showcase/dist/home.html`. Set the same two values as server environment secrets when deploying behind HTTPS, and start the gateway with `--secure-cookie`. Route all requests through this gateway and keep the `dist/` directory private from direct static hosting.

Sessions are remembered in the browser for one year, so a visitor only needs to enter the password once per browser unless cookies are cleared or expire. The login endpoint throttles repeated failed attempts. After a correct password, the gate preloads the home hero's first 11 sequence frames and both home videos before navigating. Authenticated static responses use a private browser cache for the session lifetime so the preloaded files can be reused; all network requests still pass the session check. The gateway supports HTTP byte ranges for video playback.
