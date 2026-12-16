# Doctor Tracker – Backend (Express + MongoDB)

Standalone REST API for the Doctor Tracker admin portal. Pair it with `doctor-tracker-frontend`.

## Setup
1. Requires Node 18+ and a running MongoDB (local or Atlas).
2. `npm install`
3. `cp .env.example .env` and edit values (set a strong `JWT_SECRET`).
4. `npm run seed` – creates the admin user plus demo doctors and patients.
5. `npm run dev` – API on http://localhost:5000

Default login after seeding: `admin@doctortracker.com` / `Admin@12345`.

## API (all routes except `/api/auth/login` need the auth cookie)
| Method | Route | Purpose |
|---|---|---|
| POST | /api/auth/login, /logout | Sign in / out (JWT in httpOnly cookie) |
| POST | /api/auth/firebase | Exchange a Firebase ID token (body `{ idToken }`) for a session cookie |
| GET | /api/auth/me | Current user |
| GET/POST | /api/doctors | List (search, specialization, hospital, from, to, sort, page, limit) / create |
| GET | /api/doctors/meta | Filter options |
| GET/PUT/DELETE | /api/doctors/:id | Read / update / delete (also removes their patients) |
| GET/POST | /api/doctors/:id/patients | A doctor's patients / add one |
| DELETE | /api/doctors/:id/patients/:patientId | Remove a patient from that doctor |
| GET | /api/patients | List (search, condition, doctor, gender, from, to, sort, page, limit) |
| PUT/DELETE | /api/patients/:id | Edit / delete |
| GET | /api/dashboard?days=30 | Totals and chart data |

## Firebase Auth
Protected routes accept either the JWT cookie/Bearer token or a Firebase ID token (Bearer). Set
`FIREBASE_SERVICE_ACCOUNT` (inline JSON or a path to the service account file) or the
`FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` trio. Users are matched by
`firebaseUid` (falling back to email) and created in MongoDB on first sign-in.

## Performance notes
- Compound indexes pair each filter with its sort field (see `src/models`).
- Lists use `.lean()`, `skip/limit`, and run `find` + `countDocuments` in parallel.
- Patient counts for a page of doctors come from one grouped query, not one query per doctor.
- Dashboard runs all aggregations in parallel; totals use `estimatedDocumentCount`.

## Deploying with a separate frontend domain
Set `COOKIE_SAMESITE=none`, `NODE_ENV=production` (HTTPS required) and `CLIENT_URL` to the frontend origin.

## Deploying to Vercel
The Express app is exposed as a serverless function through `api/index.js`; `vercel.json` routes every
request to it. Vercel does not run `npm start`, so do not point the project at `src/server.js`.

1. Add the environment variables from `.env.example` in the Vercel project settings
   (`MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL`, `COOKIE_SAMESITE`, `NODE_ENV`, and the Firebase values
   you use). Missing `MONGODB_URI` or `JWT_SECRET` makes the function return `503`.
2. For MongoDB Atlas, allow Vercel's dynamic IPs in the cluster network access list
   (e.g. `0.0.0.0/0`) or use a connection string that does not require IP allowlisting.
3. Keep `FIREBASE_SERVICE_ACCOUNT` as inline JSON on Vercel; a file path only works if the file is
   deployed with the project.
4. Run `vercel dev` to test the serverless entry locally.

