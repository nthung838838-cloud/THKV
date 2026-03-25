# Tai lieu API Backend va WebSocket

## 1. Muc tieu

Tai lieu nay mo ta hop dong giao tiep giua Unity client va backend cho game Co Tuong online.

Muc tieu:

- Dong bo hoa request/response giua client, backend, AI bot va he thong economy
- Giam sai lech khi trien khai PvP, dang nhap, cua hang va ruong
- Ho tro reconnect, retry, log va mo rong he thong sau nay

## 2. Cong nghe de xuat

- Backend runtime: Node.js
- HTTP API: Express
- Real-time gateway: Socket.io
- Database: PostgreSQL
- Cache va session tam: Redis
- Auth token: JWT access token

## 3. Nguyen tac thiet ke

- Server authoritative: moi nuoc di, ket qua tran, reward va giao dich deu do server xac nhan
- HTTP dung cho auth, profile, inventory, economy
- WebSocket dung cho matchmaking, phong choi, nuoc di, dong bo trang thai
- Moi response deu co ma loi ro rang
- Moi event real-time deu co `requestId` de retry va trace log

## 4. Dinh dang response chuan

### 4.1 HTTP success

```json
{
  "success": true,
  "data": {},
  "meta": {
    "serverTime": 1710000000
  }
}
```

### 4.2 HTTP error

```json
{
  "success": false,
  "error": {
    "code": "INVALID_CREDENTIALS",
    "message": "Username hoac password khong dung"
  }
}
```

### 4.3 WebSocket envelope

```json
{
  "type": "MOVE",
  "requestId": "2db0b0b9-89c2-4fe7-a78c-c3a66c57a001",
  "roomId": "room_123",
  "payload": {},
  "timestamp": 1710000000
}
```

## 5. Xac thuc

### 5.1 Dang ky

`POST /api/register`

Request:

```json
{
  "username": "player01",
  "password": "secret123"
}
```

Response:

```json
{
  "success": true,
  "data": {
    "userId": "u_1001",
    "username": "player01",
    "token": "jwt_access_token",
    "refreshToken": "jwt_refresh_token"
  }
}
```

Rang buoc:

- `username` dai 3-20 ky tu
- Khong trung username
- Password phai duoc hash bang bcrypt hoac argon2

### 5.2 Dang nhap

`POST /api/login`

Request:

```json
{
  "username": "player01",
  "password": "secret123"
}
```

Response:

```json
{
  "success": true,
  "data": {
    "userId": "u_1001",
    "token": "jwt_access_token",
    "refreshToken": "jwt_refresh_token"
  }
}
```

### 5.3 Lam moi token

`POST /api/refresh-token`

### 5.4 Dang xuat

`POST /api/logout`

Header:

`Authorization: Bearer <token>`

## 6. Player Profile

### 6.1 Lay thong tin nguoi choi

`GET /api/profile`

Response:

```json
{
  "success": true,
  "data": {
    "userId": "u_1001",
    "username": "player01",
    "elo": 1125,
    "rank": "Silver",
    "coins": 2500,
    "selectedSkinId": "skin_dragon",
    "ownedSkins": [
      "skin_classic",
      "skin_dragon"
    ],
    "stats": {
      "wins": 20,
      "losses": 15,
      "draws": 2
    }
  }
}
```

### 6.2 Cap nhat skin dang dung

`POST /api/profile/select-skin`

Request:

```json
{
  "skinId": "skin_dragon"
}
```

## 7. Matchmaking

### 7.1 Tim tran

Client gui event:

```json
{
  "type": "FIND_MATCH",
  "requestId": "req_001",
  "payload": {
    "mode": "ranked",
    "preferredRegion": "sea"
  }
}
```

Server phan hoi:

```json
{
  "type": "MATCH_FOUND",
  "requestId": "req_001",
  "roomId": "room_123",
  "payload": {
    "matchId": "match_555",
    "playerSide": "red",
    "opponent": {
      "userId": "u_1002",
      "username": "enemy01",
      "elo": 1150,
      "isBot": false
    }
  }
}
```

### 7.2 Huy tim tran

Event `CANCEL_MATCH`

### 7.3 Matchmaking timeout

Neu sau 10 giay khong tim thay doi thu, server co the:

- Day nguoi choi vao bot match
- Hoac thong bao tiep tuc cho

Event:

`MATCHMAKING_TIMEOUT`

## 8. Luong phong choi

### 8.1 Tham gia phong

Event `JOIN_ROOM`

### 8.2 Xac nhan san sang

Event `PLAYER_READY`

Tran dau chi bat dau khi ca hai ben deu san sang hoac bot da khoi tao xong.

### 8.3 Dong bo trang thai ban co

Server gui `GAME_STATE` sau cac thoi diem:

- Vua vao phong
- Sau moi nuoc di hop le
- Sau reconnect
- Khi het gio, dau hang, hoa

Payload de xuat:

```json
{
  "type": "GAME_STATE",
  "roomId": "room_123",
  "payload": {
    "fenLike": "custom-xiangqi-state",
    "turn": "black",
    "moveNumber": 12,
    "lastMove": {
      "from": "b2",
      "to": "b7"
    },
    "timers": {
      "redMs": 280000,
      "blackMs": 295000
    },
    "status": "playing",
    "inCheck": false
  }
}
```

## 9. Nuoc di

### 9.1 Gui nuoc di

Client gui:

```json
{
  "type": "MOVE",
  "requestId": "req_move_001",
  "roomId": "room_123",
  "payload": {
    "from": "a3",
    "to": "a4",
    "promotion": null
  }
}
```

### 9.2 Xu ly nuoc di tren server

Server phai kiem tra:

- Dung luot choi
- Nuoc di hop le theo engine Co Tuong
- Khong tao ra trang thai tuong bi chieu sai luat
- Tran dau van dang o trang thai `playing`
- Nguoi gui thuoc phong choi do

### 9.3 Phan hoi

Neu hop le:

- Broadcast `MOVE_ACCEPTED`
- Gui `GAME_STATE` moi

Neu khong hop le:

```json
{
  "type": "INVALID_MOVE",
  "requestId": "req_move_001",
  "roomId": "room_123",
  "payload": {
    "code": "ILLEGAL_MOVE",
    "message": "Nuoc di khong hop le"
  }
}
```

## 10. Ket thuc tran dau

### 10.1 Event ket thuc

```json
{
  "type": "GAME_END",
  "roomId": "room_123",
  "payload": {
    "winnerUserId": "u_1001",
    "loserUserId": "u_1002",
    "result": "checkmate",
    "eloDelta": {
      "u_1001": 24,
      "u_1002": -24
    },
    "rewards": {
      "coins": 120,
      "chestGranted": "chest_silver"
    }
  }
}
```

### 10.2 Cac ly do ket thuc

- `checkmate`
- `stalemate`
- `timeout`
- `resign`
- `draw_repetition`
- `draw_agreement`
- `disconnect_forfeit`

## 11. Reconnect va heartbeat

### 11.1 Heartbeat

- Client gui `PING`
- Server tra `PONG`
- Neu mat ket noi qua nguong cho phep, phong chuyen sang trang thai reconnect wait

### 11.2 Reconnect

Client gui `RECONNECT_ROOM` kem `roomId`

Server tra:

- `RECONNECT_OK` kem `GAME_STATE` moi nhat
- Hoac `RECONNECT_FAILED` neu tran da ket thuc

## 12. He thong ruong

### 12.1 Lay danh sach ruong

`GET /api/chests`

Response:

```json
{
  "success": true,
  "data": [
    {
      "chestId": "chest_001",
      "type": "silver",
      "status": "unlocking",
      "unlockAt": 1710003600
    }
  ]
}
```

### 12.2 Bat dau mo ruong

`POST /api/chests/start-unlock`

### 12.3 Mo ruong

`POST /api/open_chest`

Request:

```json
{
  "chestId": "chest_001"
}
```

Luu y:

- Server kiem tra thoi gian mo
- Khong cho mo lai ruong da nhan
- Rewards duoc ghi transaction log

### 12.4 Mo ruong bang quang cao

`POST /api/chests/open-by-ad`

Backend can xac minh ad reward callback truoc khi cap vat pham.

## 13. Cua hang

### 13.1 Lay danh sach skin

`GET /api/shop`

### 13.2 Mua skin

`POST /api/buy_skin`

Request:

```json
{
  "skinId": "skin_gold"
}
```

Server phai:

- Kiem tra skin ton tai
- Kiem tra nguoi choi chua so huu
- Kiem tra du coin
- Trừ coin va cap skin trong cung mot transaction

## 14. Bang ma loi de xuat

- `INVALID_CREDENTIALS`
- `USERNAME_ALREADY_EXISTS`
- `UNAUTHORIZED`
- `ROOM_NOT_FOUND`
- `MATCH_ALREADY_STARTED`
- `ILLEGAL_MOVE`
- `NOT_YOUR_TURN`
- `INSUFFICIENT_COINS`
- `SKIN_ALREADY_OWNED`
- `CHEST_NOT_READY`
- `CHEST_ALREADY_OPENED`
- `RATE_LIMITED`

## 15. Logging va theo doi

Moi request va event nen ghi lai:

- `requestId`
- `userId`
- `roomId`
- Loai event
- Thoi gian xu ly
- Ket qua thanh cong that bai

## 16. Toi uu he thong

- Redis dung cho matchmaking queue, room session, reconnect state, rate limit
- PostgreSQL dung cho user, inventory, match history, rank, chest, purchase
- Ket qua tran dau va reward nen duoc xu ly theo job queue neu luong nguoi choi lon
- API nen version hoa som, vi du `/api/v1/...`
