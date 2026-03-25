# Co Tuong Platform Prototype

Repo hien tai gom:

- Web client noi chuyen voi backend that qua HTTP va Socket.io
- Backend realtime Node.js + Express + Socket.io
- Bot server-side cho che do danh voi may va fallback khi matchmaking timeout
- Storage co the chay bang RAM hoac dung PostgreSQL + Redis khi co bien moi truong
- Ket qua tran, stats va ELO duoc luu xuong PostgreSQL khi co `DATABASE_URL`

## 1. Kien truc deploy de xuat

- Frontend web: deploy tren Vercel
- Backend realtime: deploy tren Render hoac Railway
- PostgreSQL: Neon, Supabase hoac Render Postgres
- Redis: Upstash, Redis Cloud hoac Render Key Value

## 2. Backend da co gi

Backend moi nam trong `server/src/`.

Da san sang:

- `POST /api/register`
- `POST /api/login`
- `GET /api/profile`
- `GET /health`
- Socket.io auth bang token
- `FIND_MATCH`
- `PLAY_WITH_BOT`
- `CANCEL_MATCH`
- `MOVE`
- `GET_GAME_STATE`
- Room game va validate nuoc di Co Tuong tren server
- Bot server-side danh quan Den
- Matchmaking timeout 10 giay se roi sang bot
- Reconnect vao phong dang choi va dong bo lai `GAME_STATE`
- Luu ket qua tran, cap nhat stats va ELO

Storage:

- Mac dinh: RAM
- Neu co `DATABASE_URL`: user va match result duoc luu bang PostgreSQL
- Neu co `REDIS_URL`: token, queue va room state duoc luu bang Redis

## 3. Web client da co gi

- Dang nhap qua `POST /api/login`
- Luu token session vao `localStorage`
- Tai Socket.io client tu backend
- Tim tran nguoi choi that
- Tao tran voi bot tren server
- Nhan `GAME_STATE` va gui `MOVE`
- Render ban co Xiangqi 9x10 tren web
- Hien thi ro `MATCH_FOUND`, `INVALID_MOVE`, `GAME_END` va log su kien realtime
- Ho tro ket noi lai va dong bo lai phong dang choi

## 4. Chay local

### 4.1 Cai dependencies

```powershell
npm install
```

### 4.2 Tao `.env`

Dung file `.env.example` lam mau:

```env
PORT=3000
CLIENT_ORIGIN=http://localhost:8080
JWT_SECRET=dev-only-secret
DATABASE_URL=
REDIS_URL=
```

### 4.3 Chay backend

```powershell
npm start
```

Backend mac dinh chay o:

`http://localhost:3000`

### 4.4 Chay frontend static

```powershell
python -m http.server 8080
```

Frontend mac dinh o:

`http://localhost:8080`

## 5. Deploy backend len Render

Repo da co `render.yaml`.

Can set them:

- `CLIENT_ORIGIN`: domain Vercel frontend, vi du `https://co-tuong.vercel.app`
- `JWT_SECRET`: chuoi bi mat rieng
- `DATABASE_URL`: URL PostgreSQL neu bat storage that
- `REDIS_URL`: URL Redis neu bat room/token storage that

Build/start:

- Build command: `npm install`
- Start command: `npm start`

Checklist:

1. Tao service moi tu repo
2. Chon runtime Node
3. Set `CLIENT_ORIGIN`, `JWT_SECRET`
4. Neu dung du lieu that, them `DATABASE_URL`, `REDIS_URL`
5. Sau deploy, test `GET /health`
6. Test `POST /api/login`
7. Test socket `FIND_MATCH`, `PLAY_WITH_BOT`, `MOVE`

## 6. Deploy frontend len Vercel

Repo da co `vercel.json`.

Can chinh `config.js` truoc khi deploy:

- `apiBaseUrl`: domain backend Render/Railway, vi du `https://co-tuong-backend.onrender.com`
- Co san file mau `config.vercel.example.js`

Checklist:

1. Import repo len Vercel
2. Framework preset: `Other`
3. Root directory: repo root
4. Deploy frontend static
5. Doi `config.js` theo mau trong `config.vercel.example.js`
6. Dam bao `CLIENT_ORIGIN` tren backend trung voi domain Vercel

## 7. Deploy backend len Railway

Railway co the dung truc tiep:

- Build command: `npm install`
- Start command: `npm start`

Env can them:

- `PORT`
- `CLIENT_ORIGIN`
- `JWT_SECRET`
- `DATABASE_URL`
- `REDIS_URL`

Checklist:

1. Tao project moi tu repo
2. Set build command `npm install`
3. Set start command `npm start`
4. Khai bao `CLIENT_ORIGIN`, `JWT_SECRET`
5. Neu dung database that, them `DATABASE_URL`, `REDIS_URL`
6. Test `/health`, `POST /api/login`, sau do test WebSocket `FIND_MATCH`

## 8. File chinh

- `config.js`: cau hinh backend URL cho web client
- `config.vercel.example.js`: mau config cho frontend tren Vercel
- `index.html`: shell web client
- `styles.css`: giao dien web client
- `app.js`: login backend, Socket.io va board UI
- `server/src/index.js`: entry backend
- `server/src/http.js`: REST API
- `server/src/realtime.js`: matchmaking, reconnect, bot va room realtime
- `server/src/xiangqiEngine.js`: luat Co Tuong cho server
- `server/src/storage.js`: storage layer RAM/PostgreSQL/Redis
- `server/src/auth.js`: auth va user service
- `vercel.json`: cau hinh deploy frontend
- `render.yaml`: cau hinh deploy backend tren Render
- `.env.render.example`: mau env cho Render
- `.env.railway.example`: mau env cho Railway

## 9. Buoc tiep theo hop ly

- Tach room state sang worker/service rieng neu tai tang
- Dong bo them chest, shop va inventory
- Them timeout forfeit, resign va draw agreement

## 10. Deploy nhanh

Neu muon dua len internet ngay, xem [DEPLOY_LIVE.md](e:\Game_CODE\Co Tuong\DEPLOY_LIVE.md:1).
