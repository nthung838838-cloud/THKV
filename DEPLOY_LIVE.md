# Chay That Tren Internet

Tai lieu nay dung cho mo hinh:

- Frontend: Vercel
- Backend realtime: Render hoac Railway

## 1. Chuan bi

Truoc khi deploy, dam bao repo da duoc push len GitHub.

Tai khoan demo mac dinh:

- username: `guest_player`
- password: `demo`

## 2. Deploy backend len Render

### 2.1 Tao service

1. Dang nhap Render
2. Chon `New +`
3. Chon `Web Service`
4. Ket noi repo GitHub nay

### 2.2 Cau hinh

- Runtime: `Node`
- Build Command: `npm install`
- Start Command: `npm start`

### 2.3 Environment Variables

Dung mau trong [.env.render.example](e:\Game_CODE\Co Tuong\.env.render.example:1)

Bat buoc:

- `CLIENT_ORIGIN=https://TEN-DOMAIN.vercel.app`
- `JWT_SECRET=mot-chuoi-bi-mat-rat-dai`

Tuy chon:

- `DATABASE_URL=...`
- `REDIS_URL=...`

### 2.4 Kiem tra

Sau khi deploy xong, mo:

- `https://TEN-BACKEND.onrender.com/health`

Neu thay `success: true` la backend da len.

## 3. Deploy backend len Railway

### 3.1 Tao project

1. Dang nhap Railway
2. Chon `New Project`
3. Chon `Deploy from GitHub repo`
4. Chon repo nay

### 3.2 Cau hinh

- Build Command: `npm install`
- Start Command: `npm start`

### 3.3 Environment Variables

Dung mau trong [.env.railway.example](e:\Game_CODE\Co Tuong\.env.railway.example:1)

Bat buoc:

- `CLIENT_ORIGIN=https://TEN-DOMAIN.vercel.app`
- `JWT_SECRET=mot-chuoi-bi-mat-rat-dai`

Tuy chon:

- `DATABASE_URL=...`
- `REDIS_URL=...`

### 3.4 Kiem tra

Mo:

- `https://TEN-BACKEND.up.railway.app/health`

## 4. Deploy frontend len Vercel

### 4.1 Chuan bi config

Mo [config.js](e:\Game_CODE\Co Tuong\config.js:1) va sua:

```js
window.CO_TUONG_CONFIG = {
  apiBaseUrl: "https://TEN-BACKEND.onrender.com"
};
```

Neu dung Railway thi doi sang domain Railway.

Co file mau o [config.vercel.example.js](e:\Game_CODE\Co Tuong\config.vercel.example.js:1).

### 4.2 Deploy

1. Dang nhap Vercel
2. Chon `Add New...`
3. Chon `Project`
4. Import repo nay
5. Framework Preset: `Other`
6. Root Directory: repo root
7. Deploy

## 5. Test sau deploy

1. Mo frontend Vercel
2. Dang nhap bang `guest_player / demo`
3. Bam `Danh voi bot`
4. Danh 1 nuoc hop le
5. Test `Xin hoa`, `Dau hang`, `Ket noi lai`
6. Mo them 1 tab nua va bam `Tim tran` de test PvP

## 6. Neu co loi

- Dang nhap loi:
  Kiem tra `apiBaseUrl` trong `config.js`

- Socket khong noi:
  Kiem tra `CLIENT_ORIGIN` tren backend co dung domain Vercel khong

- Restart mat du lieu:
  Do backend dang chay RAM mode, can them `DATABASE_URL` va `REDIS_URL`
