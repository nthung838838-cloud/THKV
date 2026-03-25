# Tai lieu Thiet ke He thong Co Tuong Online

## 1. Tong quan

Du an la game Co Tuong tren mobile, ho tro Android va iOS, tap trung vao tran dau online, danh voi may, he thong phan thuong va xep hang.

Muc tieu san pham:

- PvP online on dinh
- Bot thay the khi thieu nguoi choi
- Ranking cong bang
- Economy don gian nhung kho bi exploit
- Kien truc co the mo rong khi luong nguoi choi tang

## 2. Cong nghe

- Client: Unity
- Backend API: Node.js + Express
- Real-time: Socket.io
- Database: PostgreSQL
- Cache va queue nhe: Redis
- Quang cao: Google AdMob

## 3. Cac module chinh

- `Auth/Profile`
- `Matchmaking`
- `Game Session`
- `Xiangqi Engine`
- `AI Bot`
- `Economy`
- `Ads Reward`
- `Ranking`
- `Analytics/Logging`

## 4. Luong he thong tong the

### 4.1 Dang nhap

1. Nguoi choi dang ky hoac dang nhap qua HTTP
2. Backend tra JWT token
3. Unity dung token de goi API va ket noi WebSocket

### 4.2 Tim tran PvP

1. Nguoi choi bam `Find Match`
2. Client gui `FIND_MATCH`
3. Backend dua nguoi choi vao Redis queue
4. Matchmaking service ghep doi thu theo rank va region
5. Tao room session
6. Hai client join phong va nhan `GAME_STATE`
7. Trong tran, moi nuoc di deu do server validate

### 4.3 Match timeout sang bot

1. Neu qua nguong cho ma chua ghep doi thu
2. Backend tao bot session
3. AI server worker hoac game service sinh nuoc di
4. Tran bot van dung cung engine va cung event voi tran PvP

### 4.4 Ket thuc tran

1. Engine xac dinh ket qua
2. Ranking service cap nhat ELO
3. Economy service cap reward va ruong
4. Match history luu vao PostgreSQL

## 5. Phan tach trach nhiem

### 5.1 Unity client

- UI/UX
- Hien thi ban co, hieu ung, am thanh
- Nhan input
- Hien thi profile, inventory, chest, shop
- Luu token va config cuc bo

Unity khong duoc:

- Tu quyet dinh nuoc di hop le trong PvP
- Tu cap reward
- Tu tinh ket qua rank

### 5.2 Backend

- Xac thuc
- Quan ly session
- Matchmaking
- Phong choi va dong bo state
- Validate nuoc di
- Tinh ket qua tran
- Cap rank, chest, coin, skin

## 6. Kien truc backend de xuat

Co the bat dau monolith, nhung tach module ro rang:

- `auth-module`
- `profile-module`
- `matchmaking-module`
- `game-module`
- `economy-module`
- `ranking-module`
- `ai-module`

Neu tai tang, co the tach thanh service rieng theo uu tien:

1. Matchmaking
2. Game session
3. AI worker

## 7. Du lieu luu tru

### 7.1 PostgreSQL

Luu du lieu ben vung:

- Users
- Player stats
- Match history
- Inventory
- Chests
- Purchase log
- Rating history

### 7.2 Redis

Luu du lieu tam va can truy xuat nhanh:

- Matchmaking queue
- Room session
- Presence
- Reconnect state
- Rate limit counter

## 8. Ranking

He thong rank khong nen co cong thuc cong tru co dinh.

De xuat:

- Bat dau ELO 1000
- Tinh theo chenh lech rating giua hai ben
- Khoa reward rank neu danh voi bot de tranh farm

Cap rank goi y:

- Bronze
- Silver
- Gold
- Diamond
- Master

## 9. Economy va reward

Nguoi choi nhan coin va co the nhan chest sau tran.

Quy tac:

- Reward PvP va AI nen tach rieng
- Reward bot tran cap thap hon PvP
- Reward chi cap sau khi server xac dinh tran hop le
- Giao dich coin va skin phai chay trong transaction

Loai chest:

- Wood: 1h
- Silver: 3h
- Gold: 8h

## 10. Ads monetization

Ads reward can co co che xac minh:

- Client thong bao da xem ads
- Backend kiem tra callback hoac reward token
- Chi cap mo ruong nhanh khi xac thuc thanh cong

Khong nen de client tu gui len yeu cau "da xem ads" ma khong co xac minh.

## 11. Bao mat va chong gian lan

- Server authoritative
- Token xac thuc cho API va socket handshake
- Rate limit login, shop, chest, matchmaking
- Kiem tra request duplicate bang `requestId`
- Log nuoc di bat thuong
- Khong cho client gui ket qua tran

## 12. Logging va analytics

Nen thu thap:

- So tran PvP va AI moi ngay
- Matchmaking time trung binh
- Ti le disconnect
- Ti le invalid move
- Ty le mo ruong bang ads
- Ty le mua skin

## 13. Kha nang mo rong

Khi tai tang:

- Tach AI worker khoi game gateway
- Dung hang doi cho reward va cap nhat ranking
- Scale theo room thay vi scale API thuan

## 14. Lo trinh thuc hien de xuat

Giai doan 1:

- Engine luat
- PvP 1 phong
- Dang nhap va profile

Giai doan 2:

- Matchmaking
- Rank
- Match history

Giai doan 3:

- AI bot
- Chest
- Shop

Giai doan 4:

- Ads reward
- Analytics
- Spectator/Friends/Tournament

## 15. Tinh nang tuong lai

- Tournament mode
- Friend system
- Clan system
- Spectator mode
