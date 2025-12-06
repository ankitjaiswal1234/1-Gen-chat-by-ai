1 Gen Chat - random video chat (demo)

This package includes:
- Node.js app with signaling + basic auth + reporting + in-memory moderation
- Simple frontend with login/signup, start/next/stop, and report
- coturn example config and instructions
- Dockerfile and nginx reverse proxy example

Caveats:
- This demo uses in-memory stores (users, reports, blacklist). For production use a real DB and Redis session store.
- Add TURN server credentials and secure the session secret.
- Add proper admin authentication for moderation endpoints.

To run locally:
1. npm install
2. npm start
3. Open http://localhost:3000

To run with Docker:
1. docker-compose up --build

