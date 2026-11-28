[README.md](https://github.com/user-attachments/files/35536546/README.md)
# HabitHub (MERN) - Netlify Functions version
- client/  : React (Vite) frontend
- server/  : Express + Mongoose API (runs as a Netlify Function in production)
- deploy/  : ready-to-upload build (drag this to Netlify)

Local: cd server && npm i && npm start | cd client && npm i && npm run dev
Rebuild deploy: cd client && npm run build && cp -r dist/* ../deploy/ ; cd ../server && npm run bundle
Needs env var MONGO_URI (MongoDB Atlas). Admin = register with admin@habithub.com
